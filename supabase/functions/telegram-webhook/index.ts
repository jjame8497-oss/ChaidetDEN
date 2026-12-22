import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import {
  answerCallbackQuery,
  editTelegramMessage,
  escapeHtml,
  formatMoney,
  sendTelegramMessage,
  timingSafeEqual,
  type TelegramReplyMarkup,
} from "../_shared/telegram.ts";

interface CartItem {
  product_id: string;
  quantity: number;
}

interface ProductRow {
  id: string;
  name: string;
  description: string | null;
  price: number;
  stock_qty: number;
  is_available: boolean;
}

interface ShopSettings {
  shop_name: string;
  owner_telegram_chat_id: number | null;
  currency: string;
  low_stock_threshold: number;
}

async function getSettings(supabase: SupabaseClient): Promise<ShopSettings> {
  const { data } = await supabase
    .from("shop_settings")
    .select("shop_name, owner_telegram_chat_id, currency, low_stock_threshold")
    .eq("id", 1)
    .maybeSingle();
  return {
    shop_name: data?.shop_name || "Le Verre Inachevé",
    owner_telegram_chat_id: data?.owner_telegram_chat_id ?? null,
    currency: data?.currency || "USD",
    low_stock_threshold: data?.low_stock_threshold ?? 5,
  };
}

async function getSession(
  supabase: SupabaseClient,
  chatId: number,
): Promise<{ cart: CartItem[]; state: "idle" | "awaiting_note" }> {
  const { data } = await supabase
    .from("bot_sessions")
    .select("cart, state")
    .eq("telegram_chat_id", chatId)
    .maybeSingle();

  const rawCart = Array.isArray(data?.cart) ? data.cart : [];
  const cart = rawCart
    .filter(
      (i: unknown): i is CartItem =>
        typeof i === "object" &&
        i !== null &&
        typeof (i as CartItem).product_id === "string" &&
        typeof (i as CartItem).quantity === "number" &&
        (i as CartItem).quantity > 0,
    )
    .map((i: CartItem) => ({ product_id: i.product_id, quantity: Math.floor(i.quantity) }));

  return {
    cart,
    state: data?.state === "awaiting_note" ? "awaiting_note" : "idle",
  };
}

async function saveSession(
  supabase: SupabaseClient,
  chatId: number,
  cart: CartItem[],
  state: "idle" | "awaiting_note" = "idle",
) {
  await supabase.from("bot_sessions").upsert({
    telegram_chat_id: chatId,
    cart,
    state,
  });
}

async function getAvailableProducts(supabase: SupabaseClient): Promise<ProductRow[]> {
  const { data } = await supabase
    .from("products")
    .select("id, name, description, price, stock_qty, is_available")
    .eq("is_available", true)
    .gt("stock_qty", 0)
    .order("name", { ascending: true });
  return (data ?? []) as ProductRow[];
}

function buildMenuView(
  products: ProductRow[],
  cart: CartItem[],
  settings: ShopSettings,
): { text: string; replyMarkup: TelegramReplyMarkup } {
  const cartCount = cart.reduce((acc, item) => acc + item.quantity, 0);
  const lines = [
    `<b>${escapeHtml(settings.shop_name)} — Menu</b>`,
    "Tap a drink or pastry below to add it to your order:",
    "",
  ];

  const rows: { text: string; callback_data: string }[][] = [];
  for (const product of products) {
    const qtyInCart = cart.find((c) => c.product_id === product.id)?.quantity ?? 0;
    const priceStr = formatMoney(product.price, settings.currency);
    lines.push(
      `• <b>${escapeHtml(product.name)}</b> — ${priceStr} <i>(${product.stock_qty} left)</i>`,
    );
    const label =
      qtyInCart > 0
        ? `+ ${product.name} (${qtyInCart} in cart)`
        : `+ ${product.name} · ${priceStr}`;
    rows.push([{ text: label.slice(0, 60), callback_data: `add:${product.id}` }]);
  }

  if (products.length === 0) {
    lines.push("All items are currently sold out. Please check back shortly.");
  }

  const footerRow: { text: string; callback_data: string }[] = [
    { text: `View Cart (${cartCount})`, callback_data: "cart:view" },
  ];
  if (cartCount > 0) {
    footerRow.push({ text: "Clear Cart", callback_data: "cart:clear" });
  }
  rows.push(footerRow);

  return { text: lines.join("\n"), replyMarkup: { inline_keyboard: rows } };
}

function buildCartView(
  products: ProductRow[],
  cart: CartItem[],
  settings: ShopSettings,
): { text: string; replyMarkup: TelegramReplyMarkup } {
  if (cart.length === 0) {
    return {
      text: `<b>Your cart is empty</b>\n\nBrowse the menu to start an order at ${escapeHtml(settings.shop_name)}.`,
      replyMarkup: {
        inline_keyboard: [[{ text: "Browse Menu", callback_data: "menu:open" }]],
      },
    };
  }

  const byId = new Map(products.map((p) => [p.id, p]));
  let total = 0;
  const lines = [`<b>Your Order Cart</b>`, ""];
  const rows: { text: string; callback_data: string }[][] = [];

  for (const item of cart) {
    const product = byId.get(item.product_id);
    if (!product) continue;
    const lineTotal = Number(product.price) * item.quantity;
    total += lineTotal;
    lines.push(
      `• ${item.quantity} × <b>${escapeHtml(product.name)}</b> — ${formatMoney(lineTotal, settings.currency)}`,
    );
    rows.push([
      { text: `− ${product.name.slice(0, 22)}`, callback_data: `dec:${product.id}` },
      { text: `${item.quantity}`, callback_data: "noop" },
      { text: `+ ${product.name.slice(0, 22)}`, callback_data: `add:${product.id}` },
    ]);
  }

  lines.push("", `Total: <b>${formatMoney(total, settings.currency)}</b>`);

  rows.push([{ text: "Place Order Now", callback_data: "order:confirm" }]);
  rows.push([
    { text: "Add Note & Place", callback_data: "order:note" },
    { text: "Back to Menu", callback_data: "menu:open" },
  ]);
  rows.push([{ text: "Clear Cart", callback_data: "cart:clear" }]);

  return { text: lines.join("\n"), replyMarkup: { inline_keyboard: rows } };
}

async function finalizeOrder(
  supabase: SupabaseClient,
  botToken: string,
  chatId: number,
  username: string | null,
  fullName: string,
  cart: CartItem[],
  notes: string | null,
  settings: ShopSettings,
) {
  if (cart.length === 0) {
    await sendTelegramMessage(botToken, chatId, "Your cart is empty. Use /menu to add items.");
    return;
  }

  const { data: result, error } = await supabase.rpc("place_telegram_order", {
    p_telegram_chat_id: chatId,
    p_telegram_username: username,
    p_full_name: fullName,
    p_items: cart,
    p_notes: notes,
  });

  if (error) {
    await sendTelegramMessage(
      botToken,
      chatId,
      `<b>Could not place order:</b> ${escapeHtml(error.message)}\n\nPlease review your cart with /cart or reload /menu.`,
    );
    return;
  }

  await saveSession(supabase, chatId, [], "idle");

  const orderData = result as {
    order_code: string;
    total_amount: number;
    notes: string | null;
    items: { product_id: string; product_name: string; quantity: number; line_total: number }[];
  };

  const itemSummary = orderData.items
    .map(
      (i) => `• ${i.quantity} × ${escapeHtml(i.product_name)} — ${formatMoney(i.line_total, settings.currency)}`,
    )
    .join("\n");

  const customerMsg = [
    `<b>Order Confirmed — ${escapeHtml(orderData.order_code)}</b>`,
    "",
    itemSummary,
    orderData.notes ? `\nNote: <i>${escapeHtml(orderData.notes)}</i>` : "",
    `\nTotal: <b>${formatMoney(orderData.total_amount, settings.currency)}</b>`,
    `Status: <b>Pending</b>`,
    "",
    `We will notify you here as soon as your order status updates. Use /orders anytime to check your history.`,
  ]
    .filter(Boolean)
    .join("\n");

  await sendTelegramMessage(botToken, chatId, customerMsg);

  // Notify cafe owner if configured
  if (settings.owner_telegram_chat_id) {
    const handle = username ? ` (@${escapeHtml(username)})` : "";
    const ownerMsg = [
      `<b>New Telegram Order — ${escapeHtml(orderData.order_code)}</b>`,
      `Customer: ${escapeHtml(fullName)}${handle}`,
      "",
      itemSummary,
      orderData.notes ? `\nNote: <i>${escapeHtml(orderData.notes)}</i>` : "",
      `\nTotal: <b>${formatMoney(orderData.total_amount, settings.currency)}</b>`,
    ]
      .filter(Boolean)
      .join("\n");

    await sendTelegramMessage(botToken, settings.owner_telegram_chat_id, ownerMsg);

    // Check low-stock thresholds for ordered products
    const orderedIds = orderData.items.map((i) => i.product_id);
    const { data: remainingProducts } = await supabase
      .from("products")
      .select("name, stock_qty")
      .in("id", orderedIds);

    const lowStock = (
      (remainingProducts ?? []) as { name: string; stock_qty: number }[]
    ).filter((p) => p.stock_qty <= settings.low_stock_threshold);
    if (lowStock.length > 0) {
      const alertLines = lowStock
        .map((p) => `• ${escapeHtml(p.name)}: <b>${p.stock_qty} left</b>`)
        .join("\n");
      await sendTelegramMessage(
        botToken,
        settings.owner_telegram_chat_id,
        `<b>Low Stock Alert</b>\n\n${alertLines}`,
      );
    }
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response("OK", { status: 200 });
  }

  const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const webhookSecret = Deno.env.get("TELEGRAM_WEBHOOK_SECRET");

  if (!botToken || !supabaseUrl || !serviceRoleKey) {
    return new Response(
      JSON.stringify({ error: "Missing required Edge Function secrets" }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
  }

  // Verify Telegram webhook secret token header when configured
  if (webhookSecret) {
    const incomingSecret = req.headers.get("x-telegram-bot-api-secret-token") ?? "";
    if (!timingSafeEqual(incomingSecret, webhookSecret)) {
      return new Response("Unauthorized", { status: 401 });
    }
  }

  const update = await req.json().catch(() => null);
  if (!update) {
    return new Response("OK", { status: 200 });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const settings = await getSettings(supabase);

  try {
    // 1. Handle inline keyboard button callbacks
    if (update.callback_query) {
      const cb = update.callback_query;
      const chatId: number | undefined = cb.message?.chat?.id;
      const messageId: number | undefined = cb.message?.message_id;
      const data: string = cb.data ?? "";
      const from = cb.from ?? {};
      const fullName = [from.first_name, from.last_name].filter(Boolean).join(" ") || "Telegram Guest";
      const username: string | null = from.username || null;

      if (!chatId || !messageId) {
        await answerCallbackQuery(botToken, cb.id);
        return new Response("OK", { status: 200 });
      }

      if (data === "noop") {
        await answerCallbackQuery(botToken, cb.id);
        return new Response("OK", { status: 200 });
      }

      const session = await getSession(supabase, chatId);
      const products = await getAvailableProducts(supabase);

      if (data === "menu:open") {
        await saveSession(supabase, chatId, session.cart, "idle");
        const view = buildMenuView(products, session.cart, settings);
        await editTelegramMessage(botToken, chatId, messageId, view.text, view.replyMarkup);
        await answerCallbackQuery(botToken, cb.id);
        return new Response("OK", { status: 200 });
      }

      if (data === "cart:view") {
        const view = buildCartView(products, session.cart, settings);
        await editTelegramMessage(botToken, chatId, messageId, view.text, view.replyMarkup);
        await answerCallbackQuery(botToken, cb.id);
        return new Response("OK", { status: 200 });
      }

      if (data === "cart:clear") {
        await saveSession(supabase, chatId, [], "idle");
        const view = buildMenuView(products, [], settings);
        await editTelegramMessage(botToken, chatId, messageId, view.text, view.replyMarkup);
        await answerCallbackQuery(botToken, cb.id, "Cart cleared");
        return new Response("OK", { status: 200 });
      }

      if (data.startsWith("add:")) {
        const productId = data.slice(4);
        const product = products.find((p) => p.id === productId);
        if (!product) {
          await answerCallbackQuery(botToken, cb.id, "Item is out of stock", true);
          return new Response("OK", { status: 200 });
        }
        const existing = session.cart.find((c) => c.product_id === productId);
        const nextQty = (existing?.quantity ?? 0) + 1;
        if (nextQty > product.stock_qty) {
          await answerCallbackQuery(
            botToken,
            cb.id,
            `Only ${product.stock_qty} remaining`,
            true,
          );
          return new Response("OK", { status: 200 });
        }
        const nextCart = existing
          ? session.cart.map((c) =>
              c.product_id === productId ? { ...c, quantity: nextQty } : c,
            )
          : [...session.cart, { product_id: productId, quantity: 1 }];
        await saveSession(supabase, chatId, nextCart, "idle");
        const isCartScreen = String(cb.message?.text ?? "").includes("Your Order Cart");
        const view = isCartScreen
          ? buildCartView(products, nextCart, settings)
          : buildMenuView(products, nextCart, settings);
        await editTelegramMessage(botToken, chatId, messageId, view.text, view.replyMarkup);
        await answerCallbackQuery(botToken, cb.id, `Added ${product.name}`);
        return new Response("OK", { status: 200 });
      }

      if (data.startsWith("dec:")) {
        const productId = data.slice(4);
        const nextCart = session.cart
          .map((c) =>
            c.product_id === productId ? { ...c, quantity: c.quantity - 1 } : c,
          )
          .filter((c) => c.quantity > 0);
        await saveSession(supabase, chatId, nextCart, "idle");
        const view = buildCartView(products, nextCart, settings);
        await editTelegramMessage(botToken, chatId, messageId, view.text, view.replyMarkup);
        await answerCallbackQuery(botToken, cb.id, "Updated quantity");
        return new Response("OK", { status: 200 });
      }

      if (data === "order:note") {
        if (session.cart.length === 0) {
          await answerCallbackQuery(botToken, cb.id, "Cart is empty", true);
          return new Response("OK", { status: 200 });
        }
        await saveSession(supabase, chatId, session.cart, "awaiting_note");
        await answerCallbackQuery(botToken, cb.id);
        await sendTelegramMessage(
          botToken,
          chatId,
          "Reply with your order note (e.g. <i>Less ice, oat milk</i>), or send <b>skip</b> to place without a note.",
        );
        return new Response("OK", { status: 200 });
      }

      if (data === "order:confirm") {
        await answerCallbackQuery(botToken, cb.id, "Submitting order...");
        await finalizeOrder(
          supabase,
          botToken,
          chatId,
          username,
          fullName,
          session.cart,
          null,
          settings,
        );
        return new Response("OK", { status: 200 });
      }

      await answerCallbackQuery(botToken, cb.id);
      return new Response("OK", { status: 200 });
    }

    // 2. Handle standard text messages & bot commands
    const message = update.message;
    if (!message || !message.chat?.id) {
      return new Response("OK", { status: 200 });
    }

    const chatId: number = message.chat.id;
    const rawText: string = String(message.text ?? "").trim();
    const command = rawText.split(/\s+/)[0]?.toLowerCase().split("@")[0] ?? "";
    const from = message.from ?? {};
    const fullName = [from.first_name, from.last_name].filter(Boolean).join(" ") || "Telegram Guest";
    const username: string | null = from.username || null;

    const session = await getSession(supabase, chatId);

    // If waiting for an order note and user sends plain text (not a command)
    if (session.state === "awaiting_note" && !rawText.startsWith("/")) {
      const note = rawText.toLowerCase() === "skip" ? null : rawText.slice(0, 300);
      await finalizeOrder(
        supabase,
        botToken,
        chatId,
        username,
        fullName,
        session.cart,
        note,
        settings,
      );
      return new Response("OK", { status: 200 });
    }

    if (command === "/start" || command === "/help") {
      await saveSession(supabase, chatId, session.cart, "idle");
      const welcome = [
        `<b>Welcome to ${escapeHtml(settings.shop_name)}</b>`,
        "",
        "Order specialty coffee and pastries directly here:",
        "• /menu — Browse drinks & add items to your cart",
        "• /cart — Review your cart and place an order",
        "• /orders — Check your recent orders",
        "• /myid — Show your Telegram Chat ID (for shop owner setup)",
        "• /help — Show this guide",
      ].join("\n");
      await sendTelegramMessage(botToken, chatId, welcome, {
        inline_keyboard: [[{ text: "Open Menu", callback_data: "menu:open" }]],
      });
      return new Response("OK", { status: 200 });
    }

    if (command === "/myid") {
      await sendTelegramMessage(
        botToken,
        chatId,
        `Your Telegram Chat ID is: <code>${chatId}</code>\n\nPaste this into <b>Settings → Owner Telegram Chat ID</b> to receive order alerts.`,
      );
      return new Response("OK", { status: 200 });
    }

    if (command === "/menu") {
      await saveSession(supabase, chatId, session.cart, "idle");
      const products = await getAvailableProducts(supabase);
      const view = buildMenuView(products, session.cart, settings);
      await sendTelegramMessage(botToken, chatId, view.text, view.replyMarkup);
      return new Response("OK", { status: 200 });
    }

    if (command === "/cart") {
      const products = await getAvailableProducts(supabase);
      const view = buildCartView(products, session.cart, settings);
      await sendTelegramMessage(botToken, chatId, view.text, view.replyMarkup);
      return new Response("OK", { status: 200 });
    }

    if (command === "/orders") {
      const { data: customer } = await supabase
        .from("customers")
        .select("id")
        .eq("telegram_chat_id", chatId)
        .maybeSingle();

      if (!customer) {
        await sendTelegramMessage(
          botToken,
          chatId,
          "You have not placed any orders yet. Use /menu to browse our offerings.",
        );
        return new Response("OK", { status: 200 });
      }

      const { data: orders } = await supabase
        .from("orders")
        .select("order_code, status, total_amount, created_at")
        .eq("customer_id", customer.id)
        .order("created_at", { ascending: false })
        .limit(5);

      if (!orders || orders.length === 0) {
        await sendTelegramMessage(
          botToken,
          chatId,
          "You have not placed any orders yet. Use /menu to get started.",
        );
        return new Response("OK", { status: 200 });
      }

      const lines = (
        orders as { order_code: string; status: string; total_amount: number }[]
      ).map(
        (o) =>
          `• <b>${escapeHtml(o.order_code)}</b> — ${escapeHtml(o.status)} · ${formatMoney(o.total_amount, settings.currency)}`,
      );
      await sendTelegramMessage(
        botToken,
        chatId,
        `<b>Your Recent Orders</b>\n\n${lines.join("\n")}`,
      );
      return new Response("OK", { status: 200 });
    }

    await sendTelegramMessage(
      botToken,
      chatId,
      "Use /menu to browse drinks, /cart to place your order, or /orders to check your order status.",
    );
  } catch (err) {
    console.error("telegram-webhook error:", err);
  }

  return new Response("OK", { status: 200 });
});
