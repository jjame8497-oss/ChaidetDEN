import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ArrowDownUp, Pencil, Plus, X } from 'lucide-react';
import { getSupabaseClient } from '../lib/supabase';
import {
  MOVEMENT_TYPE_LABEL,
  formatCurrency,
  formatDateTime,
  getErrorMessage,
} from '../lib/format';
import type { Product, Project, StockMovement } from '../types/database';

export function ProductsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [currency, setCurrency] = useState('USD');
  const [threshold, setThreshold] = useState(5);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create / Edit Product form
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);
  const [name, setName] = useState('');
  const [projectId, setProjectId] = useState('');
  const [description, setDescription] = useState('');
  const [price, setPrice] = useState('');
  const [initialStock, setInitialStock] = useState('0');
  const [isAvailable, setIsAvailable] = useState(true);
  const [saving, setSaving] = useState(false);

  // Stock In / Stock Out Modal
  const [stockTarget, setStockTarget] = useState<Product | null>(null);
  const [movementType, setMovementType] = useState<'stock_in' | 'stock_out'>('stock_in');
  const [adjustQty, setAdjustQty] = useState('1');
  const [adjustReason, setAdjustReason] = useState('');
  const [adjusting, setAdjusting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const supabase = getSupabaseClient();
      const [prodRes, projRes, moveRes, settingsRes] = await Promise.all([
        supabase
          .from('products')
          .select('*, projects(name)')
          .order('name', { ascending: true }),
        supabase.from('projects').select('*').order('name', { ascending: true }),
        supabase
          .from('stock_movements')
          .select('*, products(name)')
          .order('created_at', { ascending: false })
          .limit(20),
        supabase
          .from('shop_settings')
          .select('currency, low_stock_threshold')
          .eq('id', 1)
          .maybeSingle(),
      ]);

      if (prodRes.error) throw prodRes.error;
      if (projRes.error) throw projRes.error;
      if (moveRes.error) throw moveRes.error;

      setProducts((prodRes.data ?? []) as unknown as Product[]);
      setProjects((projRes.data ?? []) as Project[]);
      setMovements((moveRes.data ?? []) as unknown as StockMovement[]);
      if (settingsRes.data) {
        setCurrency(settingsRes.data.currency || 'USD');
        setThreshold(settingsRes.data.low_stock_threshold ?? 5);
      }
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setProjectId(projects[0]?.id ?? '');
    setDescription('');
    setPrice('');
    setInitialStock('0');
    setIsAvailable(true);
    setFormOpen(true);
    setNotice(null);
  };

  const openEdit = (product: Product) => {
    setEditing(product);
    setName(product.name);
    setProjectId(product.project_id ?? '');
    setDescription(product.description ?? '');
    setPrice(String(product.price));
    setInitialStock(String(product.stock_qty));
    setIsAvailable(product.is_available);
    setFormOpen(true);
    setNotice(null);
  };

  const handleSaveProduct = async (e: FormEvent) => {
    e.preventDefault();
    const numericPrice = Number(price);
    const numericStock = Number.parseInt(initialStock, 10);

    if (!name.trim()) {
      setError('Product name is required.');
      return;
    }
    if (Number.isNaN(numericPrice) || numericPrice < 0) {
      setError('Enter a valid non-negative price.');
      return;
    }
    if (!editing && (Number.isNaN(numericStock) || numericStock < 0)) {
      setError('Initial stock must be 0 or greater.');
      return;
    }

    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const supabase = getSupabaseClient();
      if (editing) {
        const { error: updateErr } = await supabase
          .from('products')
          .update({
            name: name.trim(),
            project_id: projectId || null,
            description: description.trim() || null,
            price: numericPrice,
            is_available: isAvailable,
          })
          .eq('id', editing.id);
        if (updateErr) throw updateErr;
        setNotice(`Updated "${name.trim()}".`);
      } else {
        const { data: inserted, error: insertErr } = await supabase
          .from('products')
          .insert({
            name: name.trim(),
            project_id: projectId || null,
            description: description.trim() || null,
            price: numericPrice,
            stock_qty: 0,
            is_available: isAvailable,
          })
          .select('id')
          .single();
        if (insertErr) throw insertErr;

        if (numericStock > 0 && inserted?.id) {
          const { error: rpcErr } = await supabase.rpc('adjust_product_stock', {
            p_product_id: inserted.id,
            p_movement_type: 'stock_in',
            p_quantity_delta: numericStock,
            p_reason: 'Initial product stock',
          });
          if (rpcErr) throw rpcErr;
        }
        setNotice(`Created "${name.trim()}".`);
      }

      setFormOpen(false);
      await loadData();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const toggleAvailability = async (product: Product) => {
    setError(null);
    try {
      const supabase = getSupabaseClient();
      const { error: updateErr } = await supabase
        .from('products')
        .update({ is_available: !product.is_available })
        .eq('id', product.id);
      if (updateErr) throw updateErr;
      await loadData();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  };

  const openStockModal = (product: Product) => {
    setStockTarget(product);
    setMovementType('stock_in');
    setAdjustQty('5');
    setAdjustReason('');
    setNotice(null);
    setError(null);
  };

  const handleAdjustStock = async (e: FormEvent) => {
    e.preventDefault();
    if (!stockTarget) return;
    const qty = Number.parseInt(adjustQty, 10);
    if (Number.isNaN(qty) || qty <= 0) {
      setError('Quantity must be a positive whole number.');
      return;
    }

    setAdjusting(true);
    setError(null);
    try {
      const supabase = getSupabaseClient();
      const { error: rpcErr } = await supabase.rpc('adjust_product_stock', {
        p_product_id: stockTarget.id,
        p_movement_type: movementType,
        p_quantity_delta: qty,
        p_reason: adjustReason.trim() || (movementType === 'stock_in' ? 'Manual restock' : 'Manual removal'),
      });
      if (rpcErr) throw rpcErr;

      setNotice(
        `Recorded ${movementType === 'stock_in' ? `+${qty}` : `-${qty}`} for "${stockTarget.name}".`,
      );
      setStockTarget(null);
      await loadData();
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setAdjusting(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-medium tracking-tight text-[#14171A]">
            Products &amp; Stock
          </h1>
          <p className="text-sm text-[#5C646E] mt-1">
            Manage cafe menu items, availability, and audited stock movements.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#1B4D3E] hover:bg-[#143C30] transition-colors cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>Add Product</span>
        </button>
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

      {formOpen && (
        <section className="bg-white border border-[#E2E5E9] p-6">
          <div className="flex items-center justify-between mb-5">
            <h2 className="text-base font-semibold text-[#14171A]">
              {editing ? 'Edit Product' : 'New Menu Product'}
            </h2>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="p-1 text-[#5C646E] hover:text-[#14171A] cursor-pointer"
              aria-label="Close form"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={(e) => void handleSaveProduct(e)} className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="prod-name" className="block text-xs font-medium text-[#14171A] mb-1.5">
                Product Name
              </label>
              <input
                id="prod-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Iced Pour-Over Reserve"
                className="w-full h-10 px-3 text-sm border border-[#CFD5DC] focus:border-[#1B4D3E] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="prod-project" className="block text-xs font-medium text-[#14171A] mb-1.5">
                Project
              </label>
              <select
                id="prod-project"
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
                className="w-full h-10 px-3 text-sm border border-[#CFD5DC] bg-white focus:border-[#1B4D3E] focus:outline-none"
              >
                <option value="">Unassigned</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="prod-price" className="block text-xs font-medium text-[#14171A] mb-1.5">
                Unit Price ({currency})
              </label>
              <input
                id="prod-price"
                type="number"
                step="0.01"
                min="0"
                required
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="5.50"
                className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-[#CFD5DC] focus:border-[#1B4D3E] focus:outline-none"
              />
            </div>

            {!editing ? (
              <div>
                <label htmlFor="prod-stock" className="block text-xs font-medium text-[#14171A] mb-1.5">
                  Opening Stock Quantity
                </label>
                <input
                  id="prod-stock"
                  type="number"
                  min="0"
                  step="1"
                  required
                  value={initialStock}
                  onChange={(e) => setInitialStock(e.target.value)}
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-[#CFD5DC] focus:border-[#1B4D3E] focus:outline-none"
                />
              </div>
            ) : (
              <div className="flex items-end pb-2">
                <p className="text-xs text-[#5C646E]">
                  Current stock:{' '}
                  <span className="font-mono font-medium text-[#14171A] tabular-nums">
                    {editing.stock_qty}
                  </span>{' '}
                  (use Stock In / Out to adjust)
                </p>
              </div>
            )}

            <div className="md:col-span-2">
              <label htmlFor="prod-desc" className="block text-xs font-medium text-[#14171A] mb-1.5">
                Description
              </label>
              <textarea
                id="prod-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Tasting notes or preparation details shown in your catalog."
                className="w-full px-3 py-2 text-sm border border-[#CFD5DC] focus:border-[#1B4D3E] focus:outline-none"
              />
            </div>

            <div className="md:col-span-2 flex items-center justify-between gap-4 pt-2">
              <label className="inline-flex items-center gap-2 text-sm text-[#14171A] cursor-pointer">
                <input
                  type="checkbox"
                  checked={isAvailable}
                  onChange={(e) => setIsAvailable(e.target.checked)}
                  className="w-4 h-4 accent-[#1B4D3E]"
                />
                <span>Available on Telegram bot menu</span>
              </label>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setFormOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-[#14171A] border border-[#E2E5E9] hover:bg-[#F0F2F4] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-medium text-white bg-[#1B4D3E] hover:bg-[#143C30] cursor-pointer disabled:opacity-60"
                >
                  {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Product'}
                </button>
              </div>
            </div>
          </form>
        </section>
      )}

      {/* Products Catalog Table */}
      <section className="bg-white border border-[#E2E5E9]">
        <div className="px-5 py-4 border-b border-[#E2E5E9] flex items-center justify-between gap-4">
          <h2 className="text-sm font-semibold text-[#14171A]">
            Catalog ({products.length})
          </h2>
          <span className="text-xs text-[#5C646E] tabular-nums">
            Low-stock alert at &le; {threshold}
          </span>
        </div>

        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-11 bg-[#F0F2F4] animate-pulse" />
            ))}
          </div>
        ) : products.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-[#14171A] mb-1">
              No products in catalog
            </p>
            <p className="text-xs text-[#5C646E] mb-4">
              Add drinks and pastries to publish your Telegram ordering menu.
            </p>
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#1B4D3E] hover:bg-[#143C30] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Product</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E5E9] text-xs font-medium text-[#5C646E]">
                  <th className="py-3 px-5 whitespace-nowrap">Product</th>
                  <th className="py-3 px-5 whitespace-nowrap text-right">Price</th>
                  <th className="py-3 px-5 whitespace-nowrap text-right">Stock</th>
                  <th className="py-3 px-5 whitespace-nowrap">Menu Status</th>
                  <th className="py-3 px-5 whitespace-nowrap text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E5E9] text-sm">
                {products.map((product) => {
                  const isLow = product.stock_qty <= threshold;
                  return (
                    <tr key={product.id} className="hover:bg-[#F6F7F8] transition-colors">
                      <td className="py-3.5 px-5">
                        <p className="font-medium text-[#14171A]">{product.name}</p>
                        <p className="text-xs text-[#5C646E] mt-0.5 truncate max-w-md">
                          {product.projects?.name ? `${product.projects.name} · ` : ''}
                          {product.description || 'No description'}
                        </p>
                      </td>
                      <td className="py-3.5 px-5 text-right font-mono text-xs tabular-nums text-[#14171A] whitespace-nowrap">
                        {formatCurrency(product.price, currency)}
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <span
                          className={`font-mono text-xs font-medium tabular-nums ${
                            product.stock_qty === 0
                              ? 'text-red-800'
                              : isLow
                                ? 'text-amber-800'
                                : 'text-[#14171A]'
                          }`}
                        >
                          {product.stock_qty}
                        </span>
                        {isLow && (
                          <span className="ml-2 text-xs text-amber-800">
                            {product.stock_qty === 0 ? 'Out' : 'Low'}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => void toggleAvailability(product)}
                          className={`text-xs font-medium cursor-pointer hover:underline ${
                            product.is_available ? 'text-emerald-800' : 'text-[#5C646E]'
                          }`}
                        >
                          {product.is_available ? 'Available' : 'Hidden'}
                        </button>
                      </td>
                      <td className="py-3.5 px-5 whitespace-nowrap text-right">
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => openStockModal(product)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#1B4D3E] hover:underline cursor-pointer"
                          >
                            <ArrowDownUp className="w-3.5 h-3.5" />
                            <span>Adjust Stock</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEdit(product)}
                            className="p-1 text-[#5C646E] hover:text-[#14171A] cursor-pointer"
                            aria-label={`Edit ${product.name}`}
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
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

      {/* Recent Stock Movements Table */}
      <section className="bg-white border border-[#E2E5E9]">
        <div className="px-5 py-4 border-b border-[#E2E5E9]">
          <h2 className="text-sm font-semibold text-[#14171A]">
            Recent Stock Movements
          </h2>
        </div>

        {loading ? (
          <div className="p-6 space-y-2.5">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-9 bg-[#F0F2F4] animate-pulse" />
            ))}
          </div>
        ) : movements.length === 0 ? (
          <div className="px-5 py-10 text-center text-xs text-[#5C646E]">
            Stock adjustments and order deductions will be logged here.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E2E5E9] text-xs font-medium text-[#5C646E]">
                  <th className="py-3 px-5 whitespace-nowrap">Product</th>
                  <th className="py-3 px-5 whitespace-nowrap">Type</th>
                  <th className="py-3 px-5 whitespace-nowrap text-right">Change</th>
                  <th className="py-3 px-5 whitespace-nowrap">Reason</th>
                  <th className="py-3 px-5 whitespace-nowrap text-right">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E5E9] text-sm">
                {movements.map((move) => (
                  <tr key={move.id} className="hover:bg-[#F6F7F8] transition-colors">
                    <td className="py-3 px-5 text-[#14171A] whitespace-nowrap">
                      {move.products?.name ?? 'Removed product'}
                    </td>
                    <td className="py-3 px-5 text-xs text-[#5C646E] whitespace-nowrap">
                      {MOVEMENT_TYPE_LABEL[move.movement_type]}
                    </td>
                    <td
                      className={`py-3 px-5 text-right font-mono text-xs font-medium tabular-nums whitespace-nowrap ${
                        move.quantity_delta > 0 ? 'text-emerald-800' : 'text-red-800'
                      }`}
                    >
                      {move.quantity_delta > 0
                        ? `+${move.quantity_delta}`
                        : move.quantity_delta}
                    </td>
                    <td className="py-3 px-5 text-xs text-[#5C646E] max-w-xs truncate">
                      {move.reason || '—'}
                    </td>
                    <td className="py-3 px-5 text-right text-xs text-[#5C646E] tabular-nums whitespace-nowrap">
                      {formatDateTime(move.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Stock Adjustment Modal */}
      {stockTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="stock-modal-title"
        >
          <div className="w-full max-w-md bg-white border border-[#E2E5E9] p-6">
            <div className="flex items-start justify-between gap-4 mb-4">
              <div>
                <h2 id="stock-modal-title" className="text-base font-semibold text-[#14171A]">
                  Adjust Stock — {stockTarget.name}
                </h2>
                <p className="text-xs text-[#5C646E] mt-1">
                  Current stock:{' '}
                  <span className="font-mono font-medium text-[#14171A] tabular-nums">
                    {stockTarget.stock_qty}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStockTarget(null)}
                className="p-1 text-[#5C646E] hover:text-[#14171A] cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleAdjustStock(e)} className="space-y-4">
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#F0F2F4]">
                <button
                  type="button"
                  onClick={() => setMovementType('stock_in')}
                  className={`py-2 text-xs font-medium transition-colors cursor-pointer ${
                    movementType === 'stock_in'
                      ? 'bg-white text-[#14171A]'
                      : 'text-[#5C646E] hover:text-[#14171A]'
                  }`}
                >
                  Stock In (+)
                </button>
                <button
                  type="button"
                  onClick={() => setMovementType('stock_out')}
                  className={`py-2 text-xs font-medium transition-colors cursor-pointer ${
                    movementType === 'stock_out'
                      ? 'bg-white text-[#14171A]'
                      : 'text-[#5C646E] hover:text-[#14171A]'
                  }`}
                >
                  Stock Out (−)
                </button>
              </div>

              <div>
                <label htmlFor="adj-qty" className="block text-xs font-medium text-[#14171A] mb-1.5">
                  Quantity
                </label>
                <input
                  id="adj-qty"
                  type="number"
                  min="1"
                  step="1"
                  required
                  value={adjustQty}
                  onChange={(e) => setAdjustQty(e.target.value)}
                  className="w-full h-10 px-3 text-sm font-mono tabular-nums border border-[#CFD5DC] focus:border-[#1B4D3E] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="adj-reason" className="block text-xs font-medium text-[#14171A] mb-1.5">
                  Reason
                </label>
                <input
                  id="adj-reason"
                  type="text"
                  value={adjustReason}
                  onChange={(e) => setAdjustReason(e.target.value)}
                  placeholder={
                    movementType === 'stock_in'
                      ? 'Morning delivery / restock'
                      : 'Damaged / spoiled batch'
                  }
                  className="w-full h-10 px-3 text-sm border border-[#CFD5DC] focus:border-[#1B4D3E] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setStockTarget(null)}
                  className="px-4 py-2 text-sm font-medium text-[#14171A] border border-[#E2E5E9] hover:bg-[#F0F2F4] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={adjusting}
                  className="px-4 py-2 text-sm font-medium text-white bg-[#1B4D3E] hover:bg-[#143C30] cursor-pointer disabled:opacity-60"
                >
                  {adjusting ? 'Recording...' : 'Record Movement'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
