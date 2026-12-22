export type OrderStatus = 'Pending' | 'Preparing' | 'Completed' | 'Cancelled';

export type StockMovementType =
  | 'stock_in'
  | 'stock_out'
  | 'order_deduct'
  | 'order_restore'
  | 'adjustment';

export interface AdminRecord {
  user_id: string;
  email: string;
  created_at: string;
}

export interface Project {
  id: string;
  name: string;
  business_type: string;
  description: string | null;
  is_active: boolean;
  created_at: string;
}

export interface Product {
  id: string;
  project_id: string | null;
  name: string;
  description: string | null;
  price: number;
  stock_qty: number;
  is_available: boolean;
  updated_at: string;
  projects?: { name: string } | null;
}

export interface StockMovement {
  id: string;
  product_id: string;
  movement_type: StockMovementType;
  quantity_delta: number;
  reason: string | null;
  order_id: string | null;
  created_at: string;
  products?: { name: string } | null;
}

export interface Customer {
  id: string;
  telegram_chat_id: number;
  telegram_username: string | null;
  full_name: string;
  created_at: string;
}

export interface OrderItem {
  id: string;
  order_id: string;
  product_id: string;
  product_name: string;
  unit_price: number;
  quantity: number;
  line_total: number;
  created_at: string;
}

export interface Order {
  id: string;
  order_code: string;
  customer_id: string;
  status: OrderStatus;
  total_amount: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
  customers?: {
    id: string;
    full_name: string;
    telegram_username: string | null;
    telegram_chat_id: number;
  } | null;
  order_items?: OrderItem[];
}

export interface ShopSettings {
  id: number;
  shop_name: string;
  owner_telegram_chat_id: number | null;
  currency: string;
  low_stock_threshold: number;
  telegram_bot_username: string | null;
  updated_at: string;
}
