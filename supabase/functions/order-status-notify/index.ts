import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { getCorsHeaders, jsonResponse } from "../_shared/cors.ts";
import {
  escapeHtml,
  formatMoney,
  sendTelegramMessage,
} from "../_shared/telegram.ts";

const STATUS_MESSAGES: Record<string, string> = {
  Pending: "Your order has been received and is waiting to be prepared.",
  Preparing: "Our baristas are preparing your order now.",
  Completed: "Your order is ready / completed. Thank you for visiting!",
  Cancelled: "Your order has been cancelled and any reserved items have been returned to stock.",
};

Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405, corsHeaders);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");

  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ error: "Supabase environment variables are missing" }, 500, corsHeaders);
  }
  if (!botToken) {
    return jsonResponse(
      { error: "TELEGRAM_BOT_TOKEN secret is not configured in Supabase Edge Functions" },
      500,
      corsHeaders,
    );
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return jsonResponse({ error: "Missing Authorization header" }, 401, corsHeaders);
  }

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const jwt = authHeader.replace("Bearer ", "").trim();
  const { data: userData, error: userError } = await adminClient.auth.getUser(jwt);
  if (userError || !userData?.user) {
    return jsonResponse({ error: "Invalid or expired session" }, 401, corsHeaders);
  }

  const { data: adminRow } = await adminClient
    .from("admins")
    .select("user_id")
    .eq("user_id", userData.user.id)
    .maybeSingle();

  if (!adminRow) {
    return jsonResponse({ error: "Access denied: admin account required" }, 403, corsHeaders);
  }

  const body = await req.json().catch(() => ({})) as { order_id?: string };
  if (!body.order_id || typeof body.order_id !== "string") {
    return jsonResponse({ error: "order_id is required" }, 400, corsHeaders);
  }

  const { data: settings } = await adminClient
    .from("shop_settings")
    .select("shop_name, currency")
    .eq("id", 1)
    .maybeSingle();

  const { data: order, error: orderError } = await adminClient
    .from("orders")
    .select(`
      id,
      order_code,
      status,
      total_amount,
      customers (
        telegram_chat_id,
        full_name
      ),
      order_items (
        product_name,
        quantity,
        line_total
      )
    `)
    .eq("id", body.order_id)
    .maybeSingle();

  if (orderError || !order) {
    return jsonResponse({ error: "Order not found" }, 404, corsHeaders);
  }

  const customer = Array.isArray(order.customers) ? order.customers[0] : order.customers;
  if (!customer?.telegram_chat_id) {
    return jsonResponse({ error: "Customer has no Telegram chat ID on record" }, 400, corsHeaders);
  }

  const currency = settings?.currency || "USD";
  const shopName = escapeHtml(settings?.shop_name || "Le Verre Inachevé");
  const statusLine = STATUS_MESSAGES[order.status] || `Status updated to ${order.status}.`;
  const items = Array.isArray(order.order_items) ? order.order_items : [];
  const itemLines = items
    .map(
      (item: { product_name: string; quantity: number; line_total: number }) =>
        `• ${item.quantity} × ${escapeHtml(item.product_name)} — ${formatMoney(item.line_total, currency)}`,
    )
    .join("\n");

  const text = [
    `<b>${shopName} — Order ${escapeHtml(order.order_code)}</b>`,
    `Status: <b>${escapeHtml(order.status)}</b>`,
    "",
    statusLine,
    itemLines ? `\n${itemLines}` : "",
    `\nTotal: <b>${formatMoney(order.total_amount, currency)}</b>`,
  ]
    .filter(Boolean)
    .join("\n");

  const tgRes = await sendTelegramMessage(botToken, customer.telegram_chat_id, text);
  if (!tgRes.ok) {
    return jsonResponse(
      { error: `Telegram notification failed: ${tgRes.description || "Unknown error"}` },
      502,
      corsHeaders,
    );
  }

  return jsonResponse({ ok: true, order_code: order.order_code, status: order.status }, 200, corsHeaders);
});
