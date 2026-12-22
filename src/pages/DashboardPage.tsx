import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, RefreshCw } from 'lucide-react';
import { getSupabaseClient } from '../lib/supabase';
import {
  ORDER_STATUS_TEXT_COLOR,
  formatCurrency,
  formatDateTime,
  getErrorMessage,
} from '../lib/format';
import type { Order, Product, ShopSettings } from '../types/database';

interface DashboardData {
  projectsCount: number;
  productsCount: number;
  customersCount: number;
  ordersCount: number;
  revenue: number;
  lowStockProducts: Product[];
  recentOrders: Order[];
  currency: string;
  lowStockThreshold: number;
}

export function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const supabase = getSupabaseClient();

      const [
        projectsRes,
        productsRes,
        customersRes,
        allOrdersRes,
        recentOrdersRes,
        settingsRes,
      ] = await Promise.all([
        supabase.from('projects').select('id', { count: 'exact', head: true }),
        supabase
          .from('products')
          .select('id, project_id, name, description, price, stock_qty, is_available, updated_at')
          .order('stock_qty', { ascending: true }),
        supabase.from('customers').select('id', { count: 'exact', head: true }),
        supabase.from('orders').select('total_amount, status'),
        supabase
          .from('orders')
          .select(
            'id, order_code, customer_id, status, total_amount, notes, created_at, updated_at, customers(id, full_name, telegram_username, telegram_chat_id)',
          )
          .order('created_at', { ascending: false })
          .limit(6),
        supabase
          .from('shop_settings')
          .select('currency, low_stock_threshold')
          .eq('id', 1)
          .maybeSingle(),
      ]);

      if (projectsRes.error) throw projectsRes.error;
      if (productsRes.error) throw productsRes.error;
      if (customersRes.error) throw customersRes.error;
      if (allOrdersRes.error) throw allOrdersRes.error;
      if (recentOrdersRes.error) throw recentOrdersRes.error;

      const settings = settingsRes.data as Pick<
        ShopSettings,
        'currency' | 'low_stock_threshold'
      > | null;
      const currency = settings?.currency || 'USD';
      const threshold = settings?.low_stock_threshold ?? 5;

      const products = (productsRes.data ?? []) as Product[];
      const lowStockProducts = products.filter((p) => p.stock_qty <= threshold);

      const orders = allOrdersRes.data ?? [];
      const revenue = orders
        .filter((o) => o.status !== 'Cancelled')
        .reduce((sum, o) => sum + Number(o.total_amount || 0), 0);

      setData({
        projectsCount: projectsRes.count ?? 0,
        productsCount: products.length,
        customersCount: customersRes.count ?? 0,
        ordersCount: orders.length,
        revenue,
        lowStockProducts,
        recentOrders: (recentOrdersRes.data ?? []) as unknown as Order[],
        currency,
        lowStockThreshold: threshold,
      });
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-medium tracking-tight text-[#14171A]">
            Overview
          </h1>
          <p className="text-sm text-[#5C646E] mt-1">
            Live cafe metrics, Telegram orders, and inventory levels.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadDashboard()}
          disabled={loading}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium text-[#14171A] bg-white border border-[#E2E5E9] hover:bg-[#F0F2F4] transition-colors cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {/* KPI Grid (single hairline-divided band, zero nested card clutter) */}
      <section
        aria-label="Key metrics"
        className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 bg-white border border-[#E2E5E9] divide-y divide-[#E2E5E9] md:divide-y-0 md:divide-x"
      >
        <KpiCell label="Projects" value={loading ? '—' : String(data?.projectsCount ?? 0)} />
        <KpiCell label="Products" value={loading ? '—' : String(data?.productsCount ?? 0)} />
        <KpiCell label="Customers" value={loading ? '—' : String(data?.customersCount ?? 0)} />
        <KpiCell label="Orders" value={loading ? '—' : String(data?.ordersCount ?? 0)} />
        <KpiCell
          label="Low Stock"
          value={loading ? '—' : String(data?.lowStockProducts.length ?? 0)}
          tone={(data?.lowStockProducts.length ?? 0) > 0 ? 'warning' : 'default'}
        />
        <KpiCell
          label="Revenue"
          value={
            loading ? '—' : formatCurrency(data?.revenue ?? 0, data?.currency || 'USD')
          }
          tone="accent"
        />
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Recent Orders Table */}
        <section className="lg:col-span-2 bg-white border border-[#E2E5E9]">
          <div className="px-5 py-4 border-b border-[#E2E5E9] flex items-center justify-between gap-4">
            <h2 className="text-sm font-semibold text-[#14171A]">Recent Orders</h2>
            <Link
              to="/orders"
              className="inline-flex items-center gap-1 text-xs font-medium text-[#1B4D3E] hover:underline whitespace-nowrap shrink-0"
            >
              <span>View all</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {loading ? (
            <div className="p-6 space-y-3">
              {[1, 2, 3].map((row) => (
                <div key={row} className="h-9 bg-[#F0F2F4] animate-pulse" />
              ))}
            </div>
          ) : (data?.recentOrders.length ?? 0) === 0 ? (
            <div className="px-5 py-12 text-center">
              <p className="text-sm font-medium text-[#14171A] mb-1">
                No orders yet
              </p>
              <p className="text-xs text-[#5C646E] max-w-sm mx-auto">
                Orders placed through your Telegram bot will appear here
                automatically once the webhook is connected.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#E2E5E9] text-xs font-medium text-[#5C646E]">
                    <th className="py-3 px-5 whitespace-nowrap">Order</th>
                    <th className="py-3 px-5 whitespace-nowrap">Customer</th>
                    <th className="py-3 px-5 whitespace-nowrap">Status</th>
                    <th className="py-3 px-5 whitespace-nowrap text-right">Total</th>
                    <th className="py-3 px-5 whitespace-nowrap text-right">Placed</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E5E9] text-sm">
                  {data?.recentOrders.map((order) => (
                    <tr
                      key={order.id}
                      className="hover:bg-[#F6F7F8] transition-colors"
                    >
                      <td className="py-3 px-5 font-mono text-xs font-medium text-[#14171A] whitespace-nowrap">
                        <Link to="/orders" className="hover:underline">
                          {order.order_code}
                        </Link>
                      </td>
                      <td className="py-3 px-5 text-[#14171A] whitespace-nowrap">
                        {order.customers?.full_name ?? 'Telegram Guest'}
                      </td>
                      <td
                        className={`py-3 px-5 text-xs font-medium whitespace-nowrap ${
                          ORDER_STATUS_TEXT_COLOR[order.status]
                        }`}
                      >
                        {order.status}
                      </td>
                      <td className="py-3 px-5 text-right font-mono text-xs tabular-nums text-[#14171A] whitespace-nowrap">
                        {formatCurrency(order.total_amount, data.currency)}
                      </td>
                      <td className="py-3 px-5 text-right text-xs text-[#5C646E] tabular-nums whitespace-nowrap">
                        {formatDateTime(order.created_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Right column: Low stock + Quick links */}
        <div className="space-y-6">
          <section className="bg-white border border-[#E2E5E9]">
            <div className="px-5 py-4 border-b border-[#E2E5E9] flex items-center justify-between gap-4">
              <h2 className="text-sm font-semibold text-[#14171A]">
                Low-Stock Alerts
              </h2>
              <span className="text-xs text-[#5C646E] tabular-nums">
                &le; {data?.lowStockThreshold ?? 5} units
              </span>
            </div>

            {loading ? (
              <div className="p-5 space-y-2.5">
                {[1, 2].map((r) => (
                  <div key={r} className="h-7 bg-[#F0F2F4] animate-pulse" />
                ))}
              </div>
            ) : (data?.lowStockProducts.length ?? 0) === 0 ? (
              <div className="px-5 py-8 text-center">
                <p className="text-xs text-[#5C646E]">
                  All products are stocked above the threshold.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[#E2E5E9]">
                {data?.lowStockProducts.map((product) => (
                  <li
                    key={product.id}
                    className="px-5 py-3 flex items-center justify-between gap-3 text-sm"
                  >
                    <span className="text-[#14171A] truncate">{product.name}</span>
                    <span
                      className={`font-mono text-xs font-medium tabular-nums shrink-0 ${
                        product.stock_qty === 0 ? 'text-red-800' : 'text-amber-800'
                      }`}
                    >
                      {product.stock_qty} left
                    </span>
                  </li>
                ))}
              </ul>
            )}

            <div className="px-5 py-3 border-t border-[#E2E5E9] bg-[#FAFBFB]">
              <Link
                to="/products"
                className="inline-flex items-center gap-1 text-xs font-medium text-[#1B4D3E] hover:underline"
              >
                <span>Restock inventory</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </section>

          <section className="bg-white border border-[#E2E5E9]">
            <div className="px-5 py-4 border-b border-[#E2E5E9]">
              <h2 className="text-sm font-semibold text-[#14171A]">Quick Links</h2>
            </div>
            <div className="divide-y divide-[#E2E5E9]">
              {[
                { to: '/orders', label: 'Manage & fulfill orders' },
                { to: '/products', label: 'Add products or log stock' },
                { to: '/customers', label: 'Review Telegram customers' },
                { to: '/projects', label: 'Configure business projects' },
                { to: '/settings', label: 'Telegram bot & shop settings' },
              ].map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  className="px-5 py-3 flex items-center justify-between text-sm text-[#14171A] hover:bg-[#F6F7F8] transition-colors"
                >
                  <span>{item.label}</span>
                  <ArrowRight className="w-4 h-4 text-[#868E96]" />
                </Link>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function KpiCell({
  label,
  value,
  tone = 'default',
}: {
  label: string;
  value: string;
  tone?: 'default' | 'warning' | 'accent';
}) {
  const valueClass =
    tone === 'warning'
      ? 'text-amber-800'
      : tone === 'accent'
        ? 'text-[#1B4D3E]'
        : 'text-[#14171A]';

  return (
    <div className="p-5 min-w-0">
      <p className="text-xs font-medium text-[#5C646E] mb-2 truncate">{label}</p>
      <p className={`font-mono text-2xl font-medium tabular-nums truncate ${valueClass}`}>
        {value}
      </p>
    </div>
  );
}
