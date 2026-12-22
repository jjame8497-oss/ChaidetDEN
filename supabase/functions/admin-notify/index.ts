import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";
import { getCorsHeaders, jsonResponse } from "../_shared/cors.ts";
import { escapeHtml, sendTelegramMessage } from "../_shared/telegram.ts";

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

  const { data: adminRow, error: adminCheckError } = await adminClient
    .from("admins")
    .select("user_id")
    .eq("user_id", userData.user.id)
    .maybeSingle();

  if (adminCheckError || !adminRow) {
    return jsonResponse({ error: "Access denied: admin account required" }, 403, corsHeaders);
  }

  const body = await req.json().catch(() => ({})) as {
    message?: string;
    test?: boolean;
  };

  const { data: settings, error: settingsError } = await adminClient
    .from("shop_settings")
    .select("shop_name, owner_telegram_chat_id")
    .eq("id", 1)
    .maybeSingle();

  if (settingsError) {
    return jsonResponse({ error: settingsError.message }, 500, corsHeaders);
  }

  const ownerChatId = settings?.owner_telegram_chat_id;
  if (!ownerChatId) {
    return jsonResponse(
      { error: "Owner Telegram Chat ID is not saved in Shop Settings yet." },
      400,
      corsHeaders,
    );
  }

  const shopName = escapeHtml(settings?.shop_name || "Le Verre Inachevé");
  const isTest = body.test !== false && !body.message;
  const text = isTest
    ? `<b>${shopName} — Test Notification</b>\n\nOwner Telegram alerts are connected and ready. New orders and low-stock warnings will appear here.`
    : `<b>${shopName} — Admin Notice</b>\n\n${escapeHtml(String(body.message || "").slice(0, 1500))}`;

  const tgRes = await sendTelegramMessage(botToken, ownerChatId, text);
  if (!tgRes.ok) {
    return jsonResponse(
      { error: `Telegram rejected the message: ${tgRes.description || "Unknown error"}` },
      502,
      corsHeaders,
    );
  }

  return jsonResponse({ ok: true, chat_id: ownerChatId }, 200, corsHeaders);
});
