import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Check, Copy, Send } from 'lucide-react';
import { getSupabaseClient, supabaseUrl } from '../lib/supabase';
import { getErrorMessage } from '../lib/format';
import type { ShopSettings } from '../types/database';

export function SettingsPage() {
  const [shopName, setShopName] = useState('Le Verre Inachevé');
  const [ownerChatId, setOwnerChatId] = useState('');
  const [currency, setCurrency] = useState('USD');
  const [lowStockThreshold, setLowStockThreshold] = useState('5');
  const [botUsername, setBotUsername] = useState('');

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const webhookUrl = supabaseUrl
    ? `${supabaseUrl.replace(/\/+$/, '')}/functions/v1/telegram-webhook`
    : 'https://<your-project-ref>.supabase.co/functions/v1/telegram-webhook';

  const setWebhookCommand = `curl -X POST "https://api.telegram.org/bot<YOUR_BOT_TOKEN>/setWebhook" \\
  -H "Content-Type: application/json" \\
  -d '{"url": "${webhookUrl}", "secret_token": "<YOUR_TELEGRAM_WEBHOOK_SECRET>"}'`;

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const supabase = getSupabaseClient();
      const { data, error: fetchErr } = await supabase
        .from('shop_settings')
        .select('*')
        .eq('id', 1)
        .maybeSingle();
      if (fetchErr) throw fetchErr;

      if (data) {
        const s = data as ShopSettings;
        setShopName(s.shop_name || 'Le Verre Inachevé');
        setOwnerChatId(s.owner_telegram_chat_id ? String(s.owner_telegram_chat_id) : '');
        setCurrency(s.currency || 'USD');
        setLowStockThreshold(String(s.low_stock_threshold ?? 5));
        setBotUsername(s.telegram_bot_username ?? '');
      }
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSettings();
  }, [loadSettings]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    const thresholdNum = Number.parseInt(lowStockThreshold, 10);
    if (Number.isNaN(thresholdNum) || thresholdNum < 0) {
      setError('Low-stock threshold must be 0 or greater.');
      return;
    }

    let parsedChatId: number | null = null;
    if (ownerChatId.trim()) {
      if (!/^-?\d+$/.test(ownerChatId.trim())) {
        setError('Owner Telegram Chat ID must be a valid integer (send /myid to your bot).');
        return;
      }
      parsedChatId = Number(ownerChatId.trim());
    }

    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const supabase = getSupabaseClient();
      const { error: upsertErr } = await supabase
        .from('shop_settings')
        .upsert({
          id: 1,
          shop_name: shopName.trim() || 'Le Verre Inachevé',
          owner_telegram_chat_id: parsedChatId,
          currency: currency.trim().toUpperCase() || 'USD',
          low_stock_threshold: thresholdNum,
          telegram_bot_username: botUsername.trim().replace(/^@/, '') || null,
        });
      if (upsertErr) throw upsertErr;
      setNotice('Shop settings saved.');
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const handleTestNotify = async () => {
    setTesting(true);
    setError(null);
    setNotice(null);
    try {
      const supabase = getSupabaseClient();
      const { data, error: fnErr } = await supabase.functions.invoke('admin-notify', {
        body: { test: true },
      });
      if (fnErr) {
        throw new Error(fnErr.message);
      }
      if (data && typeof data === 'object' && 'error' in data && data.error) {
        throw new Error(String((data as { error: unknown }).error));
      }
      setNotice('Test notification sent to your owner Telegram chat.');
    } catch (err) {
      setError(
        `Could not send test notification: ${getErrorMessage(err)}. Ensure TELEGRAM_BOT_TOKEN is set in Supabase Edge Function secrets and your Owner Telegram Chat ID is saved.`,
      );
    } finally {
      setTesting(false);
    }
  };

  const handleCopyCommand = async () => {
    try {
      await navigator.clipboard.writeText(setWebhookCommand);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Could not copy automatically. Select and copy the command manually.');
    }
  };

  return (
    <div className="space-y-8 max-w-3xl">
      <div>
        <h1 className="font-display text-3xl font-medium tracking-tight text-[#14171A]">
          Settings
        </h1>
        <p className="text-sm text-[#5C646E] mt-1">
          Configure shop defaults, owner Telegram alerts, and webhook setup details.
        </p>
      </div>

      {error && (
        <div role="alert" className="bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="bg-[#E8F0ED] border border-[#BFD3CB] px-4 py-3 text-sm text-[#143C30]">
          {notice}
        </div>
      )}

      <section className="bg-white border border-[#E2E5E9] p-6">
        <h2 className="text-base font-semibold text-[#14171A] mb-5">
          Shop &amp; Alert Configuration
        </h2>

        {loading ? (
          <div className="space-y-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-10 bg-[#F0F2F4] animate-pulse" />
            ))}
          </div>
        ) : (
          <form onSubmit={(e) => void handleSave(e)} className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="shop-name" className="block text-xs font-medium text-[#14171A] mb-1.5">
                  Shop Name
                </label>
                <input
                  id="shop-name"
                  type="text"
                  required
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  className="w-full h-10 px-3 text-sm border border-[#CFD5DC] focus:border-[#1B4D3E] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="bot-username" className="block text-xs font-medium text-[#14171A] mb-1.5">
                  Telegram Bot Username (optional)
                </label>
                <input
                  id="bot-username"
                  type="text"
                  value={botUsername}
                  onChange={(e) => setBotUsername(e.target.value)}
                  placeholder="leverreinacheve_bot"
                  className="w-full h-10 px-3 text-sm font-mono border border-[#CFD5DC] focus:border-[#1B4D3E] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-1">
                <label htmlFor="owner-chat-id" className="block text-xs font-medium text-[#14171A] mb-1.5">
                  Owner Telegram Chat ID
                </label>
                <input
                  id="owner-chat-id"
                  type="text"
                  value={ownerChatId}
                  onChange={(e) => setOwnerChatId(e.target.value)}
                  placeholder="123456789"
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-[#CFD5DC] focus:border-[#1B4D3E] focus:outline-none"
                />
                <p className="text-[11px] text-[#5C646E] mt-1">
                  Send <code className="font-mono">/myid</code> to your bot to find this number.
                </p>
              </div>

              <div>
                <label htmlFor="default-currency" className="block text-xs font-medium text-[#14171A] mb-1.5">
                  Default Currency
                </label>
                <select
                  id="default-currency"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="w-full h-10 px-3 text-sm font-mono bg-white border border-[#CFD5DC] focus:border-[#1B4D3E] focus:outline-none"
                >
                  <option value="USD">USD</option>
                  <option value="EUR">EUR</option>
                  <option value="GBP">GBP</option>
                  <option value="CAD">CAD</option>
                  <option value="AUD">AUD</option>
                </select>
              </div>

              <div>
                <label htmlFor="low-stock-threshold" className="block text-xs font-medium text-[#14171A] mb-1.5">
                  Low-Stock Threshold
                </label>
                <input
                  id="low-stock-threshold"
                  type="number"
                  min="0"
                  step="1"
                  required
                  value={lowStockThreshold}
                  onChange={(e) => setLowStockThreshold(e.target.value)}
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-[#CFD5DC] focus:border-[#1B4D3E] focus:outline-none"
                />
              </div>
            </div>

            <div className="pt-2 flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 text-sm font-medium text-white bg-[#1B4D3E] hover:bg-[#143C30] transition-colors cursor-pointer disabled:opacity-60"
              >
                {saving ? 'Saving...' : 'Save Settings'}
              </button>

              <button
                type="button"
                onClick={() => void handleTestNotify()}
                disabled={testing}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-[#14171A] bg-white border border-[#E2E5E9] hover:bg-[#F0F2F4] transition-colors cursor-pointer disabled:opacity-60"
              >
                <Send className="w-4 h-4" />
                <span>{testing ? 'Sending...' : 'Test Owner Notification'}</span>
              </button>
            </div>
          </form>
        )}
      </section>

      <section className="bg-white border border-[#E2E5E9] p-6 space-y-4">
        <h2 className="text-base font-semibold text-[#14171A]">
          Telegram Webhook Setup
        </h2>
        <p className="text-sm text-[#5C646E] leading-relaxed">
          Deploy the <code className="font-mono text-xs bg-[#F0F2F4] px-1 py-0.5">telegram-webhook</code>,{' '}
          <code className="font-mono text-xs bg-[#F0F2F4] px-1 py-0.5">admin-notify</code>, and{' '}
          <code className="font-mono text-xs bg-[#F0F2F4] px-1 py-0.5">order-status-notify</code>{' '}
          Edge Functions, set your <code className="font-mono text-xs bg-[#F0F2F4] px-1 py-0.5">TELEGRAM_BOT_TOKEN</code>{' '}
          and <code className="font-mono text-xs bg-[#F0F2F4] px-1 py-0.5">TELEGRAM_WEBHOOK_SECRET</code>{' '}
          secrets in Supabase, then register your webhook using the command below.
        </p>

        <div>
          <p className="text-xs font-medium text-[#14171A] mb-1.5">Webhook Endpoint</p>
          <code className="block w-full px-3 py-2.5 text-xs font-mono bg-[#F6F7F8] border border-[#E2E5E9] text-[#14171A] overflow-x-auto">
            {webhookUrl}
          </code>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <p className="text-xs font-medium text-[#14171A]">
              Register Webhook Command
            </p>
            <button
              type="button"
              onClick={() => void handleCopyCommand()}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1B4D3E] hover:underline cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
          <pre className="p-3.5 text-xs font-mono bg-[#14171A] text-[#E5E7EB] overflow-x-auto leading-relaxed">
            {setWebhookCommand}
          </pre>
        </div>

        <p className="text-xs text-[#5C646E] leading-relaxed">
          See <code className="font-mono">SETUP.md</code> in the repository root for complete
          beginner instructions covering BotFather, Supabase SQL migration, creating your first
          admin user, deploying functions, and testing end-to-end.
        </p>
      </section>
    </div>
  );
}
