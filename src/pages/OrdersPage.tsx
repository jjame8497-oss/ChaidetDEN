import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search, X } from 'lucide-react';
import { getSupabaseClient } from '../lib/supabase';
import {
  ORDER_STATUS_TEXT_COLOR,
  formatCurrency,
  formatDateTime,
  getErrorMessage,
} from '../lib/format';
import { ConfirmModal } from '../components/ConfirmModal';
import type { Order, OrderStatus } from '../types/database';

type FilterTab = 'All' | OrderStatus;
const FILTER_TABS: FilterTab[] = ['All', 'Pending', 'Preparing', 'Completed', 'Cancelled'];
const UPDATABLE_STATUSES: OrderStatus[] = ['Pending', 'Preparing', 'Completed'];

export function OrdersPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [currency, setCurrency] = useState('USD');
  const [filter, setFilter] = useState<FilterTab>('All');
  const [search, setSearch] = useState('');
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const supabase = getSupabaseClient();
      const [ordRes, settingsRes] = await Promise.all([
        supabase
          .from('orders')
          .select(
            '*, customers(id, full_name, telegram_username, telegram_chat_id), order_items(*)',
          )
          .order('created_at', { ascending: false }),
        supabase
          .from('shop_settings')
          .select('currency')
          .eq('id', 1)
          .maybeSingle(),
      ]);

      if (ordRes.error) throw ordRes.error;
      const loaded = (ordRes.data ?? []) as unknown as Order[];
      setOrders(loaded);
      if (settingsRes.data?.currency) {
        setCurrency(settingsRes.data.currency);
      }

      setSelectedOrder((prev) =>
        prev ? loaded.find((o) => o.id === prev.id) ?? null : null,
      );
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((order) => {
      if (filter !== 'All' && order.status !== filter) return false;
      if (!q) return true;
      return (
        order.order_code.toLowerCase().includes(q) ||
        (order.customers?.full_name ?? '').toLowerCase().includes(q) ||
        (order.customers?.telegram_username ?? '').toLowerCase().includes(q)
      );
    });
  }, [orders, filter, search]);

  const notifyCustomer = async (orderId: string): Promise<string | null> => {
    try {
      const supabase = getSupabaseClient();
      const { error: fnErr } = await supabase.functions.invoke('order-status-notify', {
        body: { order_id: orderId },
      });
      if (fnErr) return fnErr.message;
      return null;
    } catch (err) {
      return getErrorMessage(err);
    }
  };

  const handleStatusChange = async (order: Order, nextStatus: OrderStatus) => {
    if (order.status === nextStatus || order.status === 'Cancelled') return;
    setBusyId(order.id);
    setError(null);
    setNotice(null);
    try {
      const supabase = getSupabaseClient();
      const { error: updateErr } = await supabase
        .from('orders')
        .update({ status: nextStatus })
        .eq('id', order.id);
      if (updateErr) throw updateErr;

      const notifyErr = await notifyCustomer(order.id);
      if (notifyErr) {
        setNotice(
          `${order.order_code} updated to ${nextStatus}. Customer Telegram notification could not be sent: ${notifyErr}`,
        );
      } else {
        setNotice(
          `${order.order_code} updated to ${nextStatus} and customer notified via Telegram.`,
        );
      }

      await loadOrders();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmCancel = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    setError(null);
    setNotice(null);
    try {
      const supabase = getSupabaseClient();
      const { error: rpcErr } = await supabase.rpc('cancel_order_and_restore_stock', {
        p_order_id: cancelTarget.id,
        p_reason: 'Cancelled by cafe admin',
      });
      if (rpcErr) throw rpcErr;

      const notifyErr = await notifyCustomer(cancelTarget.id);
      if (notifyErr) {
        setNotice(
          `${cancelTarget.order_code} cancelled and stock restored. Telegram notification skipped: ${notifyErr}`,
        );
      } else {
        setNotice(
          `${cancelTarget.order_code} cancelled, stock restored, and customer notified via Telegram.`,
        );
      }

      setCancelTarget(null);
      await loadOrders();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-medium tracking-tight text-[#14171A]">
            Orders
          </h1>
          <p className="text-sm text-[#5C646E] mt-1">
            Inspect Telegram orders, update fulfillment status, or cancel to restore stock.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadOrders()}
          disabled={loading}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-[#14171A] bg-white border border-[#E2E5E9] hover:bg-[#F0F2F4] transition-colors cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div
          className="flex items-center gap-1 p-1 bg-[#E9ECEF] overflow-x-auto"
          role="tablist"
          aria-label="Filter orders by status"
        >
          {FILTER_TABS.map((tab) => {
            const count =
              tab === 'All'
                ? orders.length
                : orders.filter((o) => o.status === tab).length;
            const active = filter === tab;
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(tab)}
                className={`px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-white text-[#14171A]'
                    : 'text-[#5C646E] hover:text-[#14171A]'
                }`}
              >
                {tab}{' '}
                <span className="font-mono tabular-nums text-[#868E96] ml-1">
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-[#868E96] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order code or guest..."
            aria-label="Search orders"
            className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-[#CFD5DC] focus:border-[#1B4D3E] focus:outline-none"
          />
        </div>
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

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        <section
          className={`bg-white border border-[#E2E5E9] ${
            selectedOrder ? 'xl:col-span-2' : 'xl:col-span-3'
          }`}
        >
          {loading ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="h-12 bg-[#F0F2F4] animate-pulse" />
              ))}
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <p className="text-sm font-medium text-[#14171A] mb-1">
                No {filter === 'All' ? '' : `${filter.toLowerCase()} `}orders found
              </p>
              <p className="text-xs text-[#5C646E] max-w-sm mx-auto">
                {orders.length === 0
                  ? 'New orders submitted from your Telegram bot will appear here with automatic stock deduction.'
                  : 'Try clearing your search or choosing a different status filter.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E2E5E9] text-xs font-medium text-[#5C646E]">
                    <th className="py-3 px-5 whitespace-nowrap">Order</th>
                    <th className="py-3 px-5 whitespace-nowrap">Customer</th>
                    <th className="py-3 px-5 whitespace-nowrap">Items</th>
                    <th className="py-3 px-5 whitespace-nowrap">Status</th>
                    <th className="py-3 px-5 whitespace-nowrap text-right">Total</th>
                    <th className="py-3 px-5 whitespace-nowrap text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E5E9] text-sm">
                  {filteredOrders.map((order) => {
                    const isSelected = selectedOrder?.id === order.id;
                    const itemCount = (order.order_items ?? []).reduce(
                      (sum, i) => sum + i.quantity,
                      0,
                    );
                    return (
                      <tr
                        key={order.id}
                        className={`transition-colors ${
                          isSelected ? 'bg-[#F0F5F3]' : 'hover:bg-[#F6F7F8]'
                        }`}
                      >
                        <td className="py-3.5 px-5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setSelectedOrder(order)}
                            className="font-mono text-xs font-medium text-[#14171A] hover:text-[#1B4D3E] hover:underline cursor-pointer"
                          >
                            {order.order_code}
                          </button>
                          <p className="text-[11px] text-[#5C646E] tabular-nums mt-0.5">
                            {formatDateTime(order.created_at)}
                          </p>
                        </td>
                        <td className="py-3.5 px-5 whitespace-nowrap">
                          <p className="text-sm text-[#14171A]">
                            {order.customers?.full_name ?? 'Telegram Guest'}
                          </p>
                          {order.customers?.telegram_username && (
                            <p className="text-xs text-[#5C646E]">
                              @{order.customers.telegram_username}
                            </p>
                          )}
                        </td>
                        <td className="py-3.5 px-5 text-xs text-[#5C646E] tabular-nums whitespace-nowrap">
                          {itemCount} {itemCount === 1 ? 'item' : 'items'}
                        </td>
                        <td className="py-3.5 px-5 whitespace-nowrap">
                          {order.status === 'Cancelled' ? (
                            <span
                              className={`text-xs font-medium ${ORDER_STATUS_TEXT_COLOR.Cancelled}`}
                            >
                              Cancelled
                            </span>
                          ) : (
                            <select
                              aria-label={`Update status for ${order.order_code}`}
                              value={order.status}
                              disabled={busyId === order.id}
                              onChange={(e) =>
                                void handleStatusChange(order, e.target.value as OrderStatus)
                              }
                              className={`h-8 px-2 text-xs font-medium bg-white border border-[#CFD5DC] focus:border-[#1B4D3E] focus:outline-none cursor-pointer disabled:opacity-50 ${
                                ORDER_STATUS_TEXT_COLOR[order.status]
                              }`}
                            >
                              {UPDATABLE_STATUSES.map((status) => (
                                <option key={status} value={status} className="text-[#14171A]">
                                  {status}
                                </option>
                              ))}
                            </select>
                          )}
                        </td>
                        <td className="py-3.5 px-5 text-right font-mono text-xs font-medium tabular-nums text-[#14171A] whitespace-nowrap">
                          {formatCurrency(order.total_amount, currency)}
                        </td>
                        <td className="py-3.5 px-5 whitespace-nowrap text-right">
                          <div className="inline-flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => setSelectedOrder(order)}
                              className="text-xs font-medium text-[#1B4D3E] hover:underline cursor-pointer"
                            >
                              Inspect
                            </button>
                            {order.status !== 'Cancelled' && (
                              <button
                                type="button"
                                onClick={() => setCancelTarget(order)}
                                className="text-xs font-medium text-red-800 hover:underline cursor-pointer"
                              >
                                Cancel
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Order Line-Item Inspector */}
        {selectedOrder && (
          <aside className="bg-white border border-[#E2E5E9] p-5 space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-[#E2E5E9] pb-4">
              <div>
                <p className="font-mono text-sm font-medium text-[#14171A]">
                  {selectedOrder.order_code}
                </p>
                <p className="text-xs text-[#5C646E] mt-1 tabular-nums">
                  {formatDateTime(selectedOrder.created_at)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="p-1 text-[#5C646E] hover:text-[#14171A] cursor-pointer"
                aria-label="Close order details"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1 text-sm">
              <p className="text-xs font-medium text-[#5C646E]">Customer</p>
              <p className="font-medium text-[#14171A]">
                {selectedOrder.customers?.full_name ?? 'Telegram Guest'}
              </p>
              <p className="text-xs text-[#5C646E] font-mono tabular-nums">
                {selectedOrder.customers?.telegram_username
                  ? `@${selectedOrder.customers.telegram_username} · `
                  : ''}
                Chat ID {selectedOrder.customers?.telegram_chat_id ?? '—'}
              </p>
            </div>

            <div>
              <p className="text-xs font-medium text-[#5C646E] mb-2">Line Items</p>
              <ul className="divide-y divide-[#E2E5E9] border-t border-b border-[#E2E5E9]">
                {(selectedOrder.order_items ?? []).map((item) => (
                  <li
                    key={item.id}
                    className="py-2.5 flex items-start justify-between gap-3 text-sm"
                  >
                    <div>
                      <p className="text-[#14171A]">{item.product_name}</p>
                      <p className="text-xs text-[#5C646E] font-mono tabular-nums">
                        {item.quantity} × {formatCurrency(item.unit_price, currency)}
                      </p>
                    </div>
                    <span className="font-mono text-xs tabular-nums text-[#14171A] shrink-0">
                      {formatCurrency(item.line_total, currency)}
                    </span>
                  </li>
                ))}
              </ul>
              <div className="flex items-center justify-between pt-3 text-sm font-semibold text-[#14171A]">
                <span>Total</span>
                <span className="font-mono tabular-nums">
                  {formatCurrency(selectedOrder.total_amount, currency)}
                </span>
              </div>
            </div>

            {selectedOrder.notes && (
              <div>
                <p className="text-xs font-medium text-[#5C646E] mb-1">Order Note</p>
                <p className="text-sm text-[#14171A] bg-[#F6F7F8] border border-[#E2E5E9] p-3">
                  {selectedOrder.notes}
                </p>
              </div>
            )}

            <div className="pt-2 flex flex-col gap-2">
              {selectedOrder.status !== 'Cancelled' ? (
                <button
                  type="button"
                  onClick={() => setCancelTarget(selectedOrder)}
                  className="w-full py-2 px-4 text-xs font-medium text-red-800 border border-red-300 hover:bg-red-50 transition-colors cursor-pointer"
                >
                  Cancel Order &amp; Restore Stock
                </button>
              ) : (
                <p className="text-xs text-red-800">
                  This order is cancelled and its stock has been restored.
                </p>
              )}
            </div>
          </aside>
        )}
      </div>

      <ConfirmModal
        open={Boolean(cancelTarget)}
        title={`Cancel ${cancelTarget?.order_code ?? 'order'}?`}
        description="Cancelling this order will atomically return every item quantity back to product stock and log an order restore movement. If Telegram notifications are configured, the customer will be informed."
        confirmLabel="Cancel Order & Restore Stock"
        destructive
        busy={cancelling}
        onConfirm={() => void handleConfirmCancel()}
        onCancel={() => setCancelTarget(null)}
      />
    </div>
  );
}
