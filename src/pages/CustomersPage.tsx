import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Search } from 'lucide-react';
import { getSupabaseClient } from '../lib/supabase';
import {
  ORDER_STATUS_TEXT_COLOR,
  formatCurrency,
  formatDateTime,
  formatShortDate,
  getErrorMessage,
} from '../lib/format';
import type { Customer, Order } from '../types/database';

interface CustomerWithOrders extends Customer {
  orders: Order[];
  totalOrders: number;
  totalSpent: number;
}

export function CustomersPage() {
  const [customers, setCustomers] = useState<CustomerWithOrders[]>([]);
  const [currency, setCurrency] = useState('USD');
  const [search, setSearch] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const supabase = getSupabaseClient();
      const [custRes, ordRes, settingsRes] = await Promise.all([
        supabase
          .from('customers')
          .select('*')
          .order('created_at', { ascending: false }),
        supabase
          .from('orders')
          .select('*, order_items(*)')
          .order('created_at', { ascending: false }),
        supabase
          .from('shop_settings')
          .select('currency')
          .eq('id', 1)
          .maybeSingle(),
      ]);

      if (custRes.error) throw custRes.error;
      if (ordRes.error) throw ordRes.error;

      const allOrders = (ordRes.data ?? []) as unknown as Order[];
      const ordersByCustomer = new Map<string, Order[]>();
      for (const order of allOrders) {
        const list = ordersByCustomer.get(order.customer_id) ?? [];
        list.push(order);
        ordersByCustomer.set(order.customer_id, list);
      }

      const combined: CustomerWithOrders[] = ((custRes.data ?? []) as Customer[]).map(
        (c) => {
          const customerOrders = ordersByCustomer.get(c.id) ?? [];
          const totalSpent = customerOrders
            .filter((o) => o.status !== 'Cancelled')
            .reduce((sum, o) => sum + Number(o.total_amount || 0), 0);
          return {
            ...c,
            orders: customerOrders,
            totalOrders: customerOrders.length,
            totalSpent,
          };
        },
      );

      setCustomers(combined);
      if (settingsRes.data?.currency) {
        setCurrency(settingsRes.data.currency);
      }
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.full_name.toLowerCase().includes(q) ||
        (c.telegram_username ?? '').toLowerCase().includes(q) ||
        String(c.telegram_chat_id).includes(q),
    );
  }, [customers, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-medium tracking-tight text-[#14171A]">
            Customers
          </h1>
          <p className="text-sm text-[#5C646E] mt-1">
            Telegram guests, chat identifiers, total spend, and order history.
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-4 h-4 text-[#868E96] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, username, or ID..."
            aria-label="Search customers"
            className="w-full h-10 pl-9 pr-3 text-sm bg-white border border-[#CFD5DC] focus:border-[#1B4D3E] focus:outline-none"
          />
        </div>
      </div>

      {error && (
        <div role="alert" className="bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      )}

      <section className="bg-white border border-[#E2E5E9]">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 bg-[#F0F2F4] animate-pulse" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-[#14171A] mb-1">
              {search ? 'No matching customers' : 'No Telegram customers yet'}
            </p>
            <p className="text-xs text-[#5C646E] max-w-sm mx-auto">
              {search
                ? 'Try a different name, username, or chat ID.'
                : 'Customers are created automatically when someone places an order through your Telegram bot.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#E2E5E9]">
            <div className="hidden md:grid grid-cols-12 gap-4 px-5 py-3 text-xs font-medium text-[#5C646E] border-b border-[#E2E5E9]">
              <div className="col-span-4">Customer</div>
              <div className="col-span-2">Telegram Chat ID</div>
              <div className="col-span-2 text-right">Orders</div>
              <div className="col-span-2 text-right">Total Spent</div>
              <div className="col-span-2 text-right">Joined</div>
            </div>

            {filtered.map((customer) => {
              const isOpen = expandedId === customer.id;
              return (
                <div key={customer.id}>
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : customer.id)}
                    aria-expanded={isOpen}
                    className="w-full text-left px-5 py-3.5 hover:bg-[#F6F7F8] transition-colors cursor-pointer grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-4 items-center"
                  >
                    <div className="md:col-span-4 flex items-center gap-2.5 min-w-0">
                      {isOpen ? (
                        <ChevronDown className="w-4 h-4 text-[#5C646E] shrink-0" />
                      ) : (
                        <ChevronRight className="w-4 h-4 text-[#5C646E] shrink-0" />
                      )}
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#14171A] truncate">
                          {customer.full_name}
                        </p>
                        <p className="text-xs text-[#5C646E] truncate">
                          {customer.telegram_username
                            ? `@${customer.telegram_username}`
                            : 'No username'}
                        </p>
                      </div>
                    </div>

                    <div className="md:col-span-2 font-mono text-xs text-[#5C646E] tabular-nums pl-6 md:pl-0">
                      {customer.telegram_chat_id}
                    </div>

                    <div className="md:col-span-2 md:text-right font-mono text-xs text-[#14171A] tabular-nums pl-6 md:pl-0">
                      <span className="md:hidden text-[#5C646E] font-sans mr-1">
                        Orders:
                      </span>
                      {customer.totalOrders}
                    </div>

                    <div className="md:col-span-2 md:text-right font-mono text-xs font-medium text-[#14171A] tabular-nums pl-6 md:pl-0">
                      <span className="md:hidden text-[#5C646E] font-sans font-normal mr-1">
                        Spent:
                      </span>
                      {formatCurrency(customer.totalSpent, currency)}
                    </div>

                    <div className="md:col-span-2 md:text-right text-xs text-[#5C646E] tabular-nums pl-6 md:pl-0">
                      {formatShortDate(customer.created_at)}
                    </div>
                  </button>

                  {isOpen && (
                    <div className="bg-[#FAFBFB] border-t border-[#E2E5E9] px-6 py-4">
                      <p className="text-xs font-semibold text-[#14171A] mb-3">
                        Order History ({customer.orders.length})
                      </p>
                      {customer.orders.length === 0 ? (
                        <p className="text-xs text-[#5C646E]">
                          No orders recorded for this customer.
                        </p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="border-b border-[#E2E5E9] text-[#5C646E]">
                                <th className="py-2 pr-4">Order Code</th>
                                <th className="py-2 pr-4">Items</th>
                                <th className="py-2 pr-4">Status</th>
                                <th className="py-2 pr-4 text-right">Total</th>
                                <th className="py-2 text-right">Date</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#E2E5E9]">
                              {customer.orders.map((order) => (
                                <tr key={order.id}>
                                  <td className="py-2.5 pr-4 font-mono font-medium text-[#14171A] whitespace-nowrap">
                                    {order.order_code}
                                  </td>
                                  <td className="py-2.5 pr-4 text-[#5C646E]">
                                    {(order.order_items ?? [])
                                      .map((item) => `${item.quantity}× ${item.product_name}`)
                                      .join(', ') || '—'}
                                  </td>
                                  <td
                                    className={`py-2.5 pr-4 font-medium whitespace-nowrap ${
                                      ORDER_STATUS_TEXT_COLOR[order.status]
                                    }`}
                                  >
                                    {order.status}
                                  </td>
                                  <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-[#14171A] whitespace-nowrap">
                                    {formatCurrency(order.total_amount, currency)}
                                  </td>
                                  <td className="py-2.5 text-right text-[#5C646E] tabular-nums whitespace-nowrap">
                                    {formatDateTime(order.created_at)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
