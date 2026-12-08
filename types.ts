export type UserRole = 'admin' | 'petugas';

export interface UserProfile {
  id: number;
  username: string;
  full_name: string;
  role: UserRole;
  email: string | null;
  is_active?: number;
  created_at?: string;
}

export interface Category {
  id: number;
  name: string;
  description: string | null;
  product_count?: number;
  created_at?: string;
}

export interface Supplier {
  id: number;
  name: string;
  company_name: string;
  phone: string;
  address: string;
  email: string | null;
  batch_count?: number;
  created_at?: string;
}

export type ExpiryStatus = 'aman' | 'mendekati' | 'kedaluwarsa';

export interface Product {
  id: number;
  code: string;
  name: string;
  category_id: number;
  category_name?: string;
  brand: string;
  dosage_form: string;
  unit: string;
  purchase_price: number;
  selling_price: number;
  min_stock: number;
  description: string | null;
  image_url: string | null;
  total_stock: number;
  batch_count?: number;
  created_at?: string;
}

export interface ProductBatch {
  id: number;
  product_id: number;
  product_code?: string;
  product_name?: string;
  product_unit?: string;
  product_image_url?: string | null;
  supplier_id: number | null;
  supplier_name?: string | null;
  supplier_company?: string | null;
  batch_number: string;
  received_date: string;
  expiry_date: string;
  quantity: number;
  days_remaining: number;
  expiry_status: ExpiryStatus;
  created_at?: string;
}

export interface StockTransaction {
  id: number;
  product_id: number;
  product_code?: string;
  product_name?: string;
  product_unit?: string;
  product_image_url?: string | null;
  batch_id: number;
  batch_number?: string;
  expiry_date?: string;
  supplier_id: number | null;
  supplier_company?: string | null;
  user_id: number;
  username?: string;
  user_full_name?: string;
  type: 'IN' | 'OUT';
  quantity: number;
  transaction_date: string;
  notes: string | null;
  created_at?: string;
}

export interface AiCatalogOutput {
  catalogTitle: string;
  description: string;
  captions: string[];
  keywords: string[];
  hashtags: string[];
  photoSuggestions: string;
  colorPalette: Array<{ name: string; hex: string; usage: string }>;
}

export interface AiGenerationRecord {
  id: number;
  user_id: number;
  username?: string;
  product_name: string;
  category_name: string;
  brand: string;
  official_info: string;
  image_url: string | null;
  original_size_bytes: number | null;
  optimized_size_bytes: number | null;
  result: AiCatalogOutput;
  created_at: string;
}

export interface ActivityLog {
  id: number;
  user_id: number | null;
  username: string;
  action: string;
  entity_type: string;
  entity_id: number | null;
  details: string;
  created_at: string;
}

export interface HealthResponse {
  status: 'ok' | 'degraded';
  timestamp: string;
  runtime: {
    platform: string;
    port: number;
    nodeEnv: string;
  };
  services: {
    backend: {
      connected: boolean;
      statusLabel: string;
      detailMessage: string;
    };
    database: {
      engine: string;
      configured: boolean;
      connected: boolean;
      statusLabel: string;
      detailMessage: string;
    };
    storage: {
      configured: boolean;
      connected: boolean;
      statusLabel: string;
      detailMessage: string;
    };
    gemini: {
      configured: boolean;
      statusLabel: string;
      detailMessage: string;
    };
  };
}

export function classifyExpiry(expiryDateStr: string): {
  daysRemaining: number;
  status: ExpiryStatus;
} {
  const now = new Date();
  const todayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const datePart = String(expiryDateStr).slice(0, 10);
  const [y, m, d] = datePart.split('-').map(Number);
  if (!y || !m || !d) {
    return { daysRemaining: 0, status: 'kedaluwarsa' };
  }
  const expiryUtc = Date.UTC(y, m - 1, d);
  const daysRemaining = Math.floor((expiryUtc - todayUtc) / (1000 * 60 * 60 * 24));

  if (daysRemaining <= 0) {
    return { daysRemaining, status: 'kedaluwarsa' };
  }
  if (daysRemaining <= 30) {
    return { daysRemaining, status: 'mendekati' };
  }
  return { daysRemaining, status: 'aman' };
}
