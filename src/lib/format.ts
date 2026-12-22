import type { OrderStatus, StockMovementType } from '../types/database';

export function formatCurrency(amount: number | string, currency = 'USD'): string {
  const num = Number(amount || 0);
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency || 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(num);
  } catch {
    return `$${num.toFixed(2)}`;
  }
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatShortDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

export const ORDER_STATUS_TEXT_COLOR: Record<OrderStatus, string> = {
  Pending: 'text-amber-800',
  Preparing: 'text-blue-800',
  Completed: 'text-emerald-800',
  Cancelled: 'text-red-800',
};

export const MOVEMENT_TYPE_LABEL: Record<StockMovementType, string> = {
  stock_in: 'Stock In',
  stock_out: 'Stock Out',
  order_deduct: 'Order Deduction',
  order_restore: 'Order Restored',
  adjustment: 'Adjustment',
};

export function getErrorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err) {
    return String((err as { message: unknown }).message);
  }
  return 'An unexpected error occurred.';
}
