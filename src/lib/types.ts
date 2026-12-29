export type UserRole = "owner" | "staff";

export interface SessionUser {
  role: UserRole;
  label: "Owner" | "Cafe Associate" | string;
}

export interface LedgerAccount {
  id: number;
  name: string;
  created_at: string;
}

export interface LedgerEntry {
  id: number;
  entry_date: string;
  direction: "personal_to_cafe" | "cafe_to_personal";
  account_id: number;
  account_name: string;
  amount: number;
  note: string | null;
  created_at: string;
}

export interface PettyCashEntry {
  id: number;
  entry_date: string;
  item_name: string;
  amount: number;
  entered_by_role: string;
  created_at: string;
}

export interface PettyCashSuggestion {
  item_name: string;
  last_amount: number;
  last_date: string;
  count: number;
}

export interface InventoryCategory {
  id: number;
  name: string;
}

export interface InventoryItem {
  id: number;
  name: string;
  unit: string;
  category: string | null;
  current_stock: number;
  reorder_level: number;
  updated_at: string;
}

export interface InventorySuggestion {
  id: number | null;
  name: string;
  unit: string;
  category: string | null;
  current_stock: number;
  last_price: number | null;
  source_kind: "inventory" | "recipe_untracked";
  used_in_recipes?: string[];
}

export interface StockMovement {
  id: number;
  ingredient_id: number;
  ingredient_name: string;
  category: string | null;
  unit: string;
  movement_date: string;
  change_qty: number;
  price: number | null;
  reason: string;
  actor: string;
  upload_id: number | null;
  note: string | null;
  created_at: string;
}

export interface RecipeRow {
  id: number;
  source: "pos" | "zomato";
  external_item_name: string;
  ingredient_id: number | null;
  ingredient_name: string;
  unit: string;
  qty_per_unit: number;
  in_inventory: boolean;
}

export interface SalesUploadRecord {
  id: number;
  source: "pos" | "zomato";
  filename: string;
  file_hash: string | null;
  date_range_label: string | null;
  allow_negative: boolean;
  uploaded_at: string;
  processed_dates: string[];
  movement_count: number;
}

export interface UploadPreviewResponse {
  source: "pos" | "zomato";
  filename: string;
  fileHash: string;
  detectedDates: string[];
  duplicateDates: string[];
  datesToProcess: string[];
  duplicateUpload: {
    id: number;
    filename: string;
    date_range_label: string | null;
    uploaded_at: string;
  } | null;
  warnings: string[];
  itemTotals: Array<{ itemName: string; qty: number; sku?: string; category?: string }>;
  deductions: Array<{
    ingredientId: number;
    ingredientName: string;
    unit: string;
    currentStock: number;
    deductionQty: number;
    projectedStock: number;
    willGoNegative: boolean;
  }>;
  negativeStockItems: Array<{
    ingredientId: number;
    ingredientName: string;
    unit: string;
    currentStock: number;
    deductionQty: number;
    projectedStock: number;
  }>;
  skippedUntrackedIngredients: Array<{
    ingredientName: string;
    unit: string;
    neededQty: number;
    usedInItems: string[];
  }>;
  unmappedItems: Array<{ itemName: string; qty: number }>;
  mappedItemsCount: number;
  totalUnitsProcessed: number;
}
