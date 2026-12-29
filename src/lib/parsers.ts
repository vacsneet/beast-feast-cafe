import crypto from "node:crypto";
import path from "node:path";
import Papa from "papaparse";
import * as XLSX from "xlsx";

export type SalesSource = "pos" | "zomato";

export interface PosItemRow {
  itemName: string;
  sku: string;
  category: string;
  itemsSold: number;
  itemsReturned: number;
  netQty: number;
}

export interface ZomatoDateItem {
  saleDate: string; // YYYY-MM-DD
  itemName: string;
  qty: number;
}

export interface ParsedSalesFile {
  source: SalesSource;
  filename: string;
  fileHash: string;
  posItems: PosItemRow[];
  zomatoDates: string[];
  zomatoEntries: ZomatoDateItem[];
  itemTotals: Array<{ itemName: string; qty: number; sku?: string; category?: string }>;
  warnings: string[];
}

export function computeFileHash(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

export function detectSalesSource(filename: string): SalesSource | null {
  const base = path.basename(filename).trim().toLowerCase();
  if (base.startsWith("item-report")) return "pos";
  if (base.startsWith("item sales")) return "zomato";
  return null;
}

function normalizeHeader(h: unknown): string {
  return String(h ?? "")
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function parseNumeric(val: unknown): number {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  const s = String(val ?? "").trim();
  if (!s || s === "-" || s === "—" || s.toLowerCase() === "n/a" || s.toLowerCase() === "null") {
    return 0;
  }
  const cleaned = s.replace(/,/g, "").replace(/[₹$]/g, "").trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

const MONTHS: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

function toIsoDate(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  if (y < 100) y += 2000;
  if (y < 2000 || y > 2100) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return null;
  }
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** Parses common Zomato/spreadsheet date column headers into YYYY-MM-DD */
export function parseDateHeader(header: string): string | null {
  const s = header.replace(/^\uFEFF/, "").trim();
  if (!s) return null;

  // 2026-12-25 or 2026/12/25
  let m = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(s);
  if (m) return toIsoDate(Number(m[1]), Number(m[2]), Number(m[3]));

  // 25-12-2026 or 25/12/2026 or 25-12-26 (day-first for India)
  m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})$/.exec(s);
  if (m) return toIsoDate(Number(m[3]), Number(m[2]), Number(m[1]));

  // 25 Dec 2026, 25-Dec-26, 25 Dec '26, 1st Dec 2026
  m = /^(\d{1,2})(?:st|nd|rd|th)?[\s\-/]+([A-Za-z]+)[\s\-,/']+?(\d{2,4})$/.exec(s);
  if (m) {
    const month = MONTHS[m[2].toLowerCase()];
    if (month) return toIsoDate(Number(m[3]), month, Number(m[1]));
  }

  // Dec 25, 2026 or Dec 25 2026
  m = /^([A-Za-z]+)[\s\-]+(\d{1,2})(?:st|nd|rd|th)?[\s,\-/']+?(\d{2,4})$/.exec(s);
  if (m) {
    const month = MONTHS[m[1].toLowerCase()];
    if (month) return toIsoDate(Number(m[3]), month, Number(m[2]));
  }

  return null;
}

function readMatrixFromBuffer(filename: string, buffer: Buffer): string[][] {
  const ext = path.extname(filename).toLowerCase();
  if (ext === ".xlsx" || ext === ".xls") {
    const workbook = XLSX.read(buffer, { type: "buffer", cellDates: false });
    const sheetName = workbook.SheetNames[0];
    if (!sheetName) throw new Error("The uploaded Excel file has no sheets.");
    const sheet = workbook.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: "",
      raw: false,
    });
    return rows.map((row) => (Array.isArray(row) ? row.map((c) => String(c ?? "")) : []));
  }

  // CSV via PapaParse
  const text = buffer.toString("utf8").replace(/^\uFEFF/, "");
  const parsed = Papa.parse<string[]>(text, {
    skipEmptyLines: true,
    dynamicTyping: false,
  });
  return parsed.data.map((row) => row.map((c) => String(c ?? "")));
}

function findColumnIndex(headers: string[], candidates: string[]): number {
  for (const cand of candidates) {
    const exact = headers.findIndex((h) => h === cand);
    if (exact !== -1) return exact;
  }
  for (const cand of candidates) {
    const partial = headers.findIndex((h) => h.includes(cand));
    if (partial !== -1) return partial;
  }
  return -1;
}

function parsePosMatrix(matrix: string[][]): { items: PosItemRow[]; warnings: string[] } {
  const warnings: string[] = [];
  if (matrix.length === 0) {
    throw new Error("The POS report file is empty.");
  }

  // Locate header row (within first 15 rows to tolerate report title banners)
  let headerRowIdx = -1;
  let headers: string[] = [];
  for (let i = 0; i < Math.min(matrix.length, 15); i++) {
    const norm = matrix[i].map(normalizeHeader);
    if (norm.some((h) => h === "item name" || h === "item") && norm.some((h) => h.includes("sold"))) {
      headerRowIdx = i;
      headers = norm;
      break;
    }
  }
  if (headerRowIdx === -1) {
    throw new Error(
      'Could not find POS header row. Expected columns like "Item Name", "Items Sold", and "Items Returned/Refunded Qty".'
    );
  }

  const nameIdx = findColumnIndex(headers, ["item name", "item"]);
  const skuIdx = findColumnIndex(headers, ["sku"]);
  const catIdx = findColumnIndex(headers, ["category"]);
  const soldIdx = findColumnIndex(headers, ["items sold", "qty sold", "quantity sold", "sold"]);
  const returnedIdx = findColumnIndex(headers, [
    "items returned/refunded qty",
    "items returned / refunded qty",
    "returned/refunded qty",
    "items refunded",
    "items returned",
    "refunded qty",
    "returned qty",
  ]);

  if (nameIdx === -1 || soldIdx === -1) {
    throw new Error('POS report is missing required "Item Name" or "Items Sold" column.');
  }
  if (returnedIdx === -1) {
    warnings.push(
      'Column "Items Returned/Refunded Qty" was not found; assuming 0 refunds.'
    );
  }

  const agg = new Map<string, PosItemRow>();

  for (let i = headerRowIdx + 1; i < matrix.length; i++) {
    const row = matrix[i];
    const itemName = String(row[nameIdx] ?? "").trim();
    if (!itemName) continue;
    const lowerName = itemName.toLowerCase();
    if (lowerName === "total" || lowerName === "grand total" || lowerName === "subtotal") {
      continue;
    }

    const sku = skuIdx !== -1 ? String(row[skuIdx] ?? "").trim() : "";
    const category = catIdx !== -1 ? String(row[catIdx] ?? "").trim() : "";
    const itemsSold = parseNumeric(row[soldIdx]);
    const itemsReturned = returnedIdx !== -1 ? parseNumeric(row[returnedIdx]) : 0;
    const netQty = Number((itemsSold - itemsReturned).toFixed(2));

    const existing = agg.get(lowerName);
    if (existing) {
      existing.itemsSold = Number((existing.itemsSold + itemsSold).toFixed(2));
      existing.itemsReturned = Number((existing.itemsReturned + itemsReturned).toFixed(2));
      existing.netQty = Number((existing.netQty + netQty).toFixed(2));
    } else {
      agg.set(lowerName, {
        itemName,
        sku,
        category,
        itemsSold,
        itemsReturned,
        netQty,
      });
    }
  }

  return {
    items: Array.from(agg.values()).filter((r) => r.netQty !== 0),
    warnings,
  };
}

function parseZomatoMatrix(matrix: string[][]): {
  dates: string[];
  entries: ZomatoDateItem[];
  warnings: string[];
} {
  const warnings: string[] = [];
  if (matrix.length === 0) {
    throw new Error("The Zomato report file is empty.");
  }

  // Locate header row (within first 15 rows)
  let headerRowIdx = -1;
  let rawHeaders: string[] = [];
  let normHeaders: string[] = [];
  for (let i = 0; i < Math.min(matrix.length, 15); i++) {
    const norm = matrix[i].map(normalizeHeader);
    if (norm.includes("metric")) {
      headerRowIdx = i;
      rawHeaders = matrix[i];
      normHeaders = norm;
      break;
    }
  }
  if (headerRowIdx === -1) {
    throw new Error(
      'Could not find Zomato "Metric" column header. Ensure this is a Zomato "Item Sales" CSV report.'
    );
  }

  const metricIdx = findColumnIndex(normHeaders, ["metric"]);
  const itemIdx = findColumnIndex(normHeaders, [
    "item name",
    "dish name",
    "item",
    "name",
    "product name",
  ]);
  if (itemIdx === -1) {
    throw new Error('Zomato report is missing an "Item Name" / "Item" column.');
  }

  // Find all date columns
  const dateCols: Array<{ idx: number; saleDate: string }> = [];
  for (let c = 0; c < rawHeaders.length; c++) {
    if (c === metricIdx || c === itemIdx) continue;
    const parsedDate = parseDateHeader(rawHeaders[c]);
    if (parsedDate) {
      dateCols.push({ idx: c, saleDate: parsedDate });
    }
  }

  if (dateCols.length === 0) {
    throw new Error(
      "Could not detect any date columns in the Zomato CSV header row."
    );
  }

  const entries: ZomatoDateItem[] = [];
  const uniqueDates = Array.from(new Set(dateCols.map((d) => d.saleDate))).sort();

  for (let i = headerRowIdx + 1; i < matrix.length; i++) {
    const row = matrix[i];
    const metric = String(row[metricIdx] ?? "").trim().toLowerCase();
    if (metric !== "item quantity sold") continue;

    const itemName = String(row[itemIdx] ?? "").trim();
    if (!itemName) continue;
    const lowerName = itemName.toLowerCase();
    if (lowerName === "total" || lowerName === "grand total") continue;

    for (const col of dateCols) {
      const qty = parseNumeric(row[col.idx]);
      if (qty > 0) {
        entries.push({
          saleDate: col.saleDate,
          itemName,
          qty,
        });
      }
    }
  }

  if (entries.length === 0) {
    warnings.push(
      'No rows matched Metric == "Item quantity sold" with positive quantities.'
    );
  }

  return { dates: uniqueDates, entries, warnings };
}

export function parseSalesFile(filename: string, buffer: Buffer): ParsedSalesFile {
  const source = detectSalesSource(filename);
  if (!source) {
    throw new Error(
      'Unrecognized filename prefix. Rename or upload a POS file starting with "item-report" (.xlsx/.csv) or a Zomato file starting with "Item Sales" (.csv).'
    );
  }

  const ext = path.extname(filename).toLowerCase();
  if (source === "pos" && ext !== ".xlsx" && ext !== ".xls" && ext !== ".csv") {
    throw new Error("POS report must be an .xlsx or .csv file.");
  }
  if (source === "zomato" && ext !== ".csv") {
    throw new Error("Zomato report must be a .csv file.");
  }

  const fileHash = computeFileHash(buffer);
  const matrix = readMatrixFromBuffer(filename, buffer);

  if (source === "pos") {
    const { items, warnings } = parsePosMatrix(matrix);
    return {
      source,
      filename: path.basename(filename),
      fileHash,
      posItems: items,
      zomatoDates: [],
      zomatoEntries: [],
      itemTotals: items.map((it) => ({
        itemName: it.itemName,
        qty: it.netQty,
        sku: it.sku,
        category: it.category,
      })),
      warnings,
    };
  }

  const { dates, entries, warnings } = parseZomatoMatrix(matrix);
  const totalsMap = new Map<string, { itemName: string; qty: number }>();
  for (const e of entries) {
    const key = e.itemName.toLowerCase();
    const prev = totalsMap.get(key);
    if (prev) {
      prev.qty = Number((prev.qty + e.qty).toFixed(2));
    } else {
      totalsMap.set(key, { itemName: e.itemName, qty: e.qty });
    }
  }

  return {
    source,
    filename: path.basename(filename),
    fileHash,
    posItems: [],
    zomatoDates: dates,
    zomatoEntries: entries,
    itemTotals: Array.from(totalsMap.values()),
    warnings,
  };
}

export interface RecipeRowLike {
  source: SalesSource;
  external_item_name: string;
  ingredient_id: number | null;
  ingredient_name?: string | null;
  unit?: string | null;
  qty_per_unit: number | string;
}

export interface IngredientRowLike {
  id: number;
  name: string;
  unit: string;
  current_stock: number | string;
  reorder_level: number | string;
}

export interface DeductionPlan {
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
  unmappedItems: Array<{
    itemName: string;
    qty: number;
  }>;
  mappedItemsCount: number;
  totalUnitsProcessed: number;
}

export function calculateDeductionPlan(
  source: SalesSource,
  itemsToProcess: Array<{ itemName: string; qty: number }>,
  recipes: RecipeRowLike[],
  ingredients: IngredientRowLike[]
): DeductionPlan {
  const ingMap = new Map<number, IngredientRowLike>();
  for (const ing of ingredients) ingMap.set(ing.id, ing);

  const recipeMap = new Map<string, RecipeRowLike[]>();
  for (const r of recipes) {
    if (r.source !== source) continue;
    const key = r.external_item_name.trim().toLowerCase();
    const list = recipeMap.get(key) ?? [];
    list.push(r);
    recipeMap.set(key, list);
  }

  const deductionTotals = new Map<number, number>();
  const skippedMap = new Map<
    string,
    { ingredientName: string; unit: string; neededQty: number; usedInSet: Set<string> }
  >();
  const unmappedMap = new Map<string, { itemName: string; qty: number }>();
  let mappedItemsCount = 0;
  let totalUnitsProcessed = 0;

  for (const item of itemsToProcess) {
    totalUnitsProcessed = Number((totalUnitsProcessed + item.qty).toFixed(2));
    const key = item.itemName.trim().toLowerCase();
    const itemRecipes = recipeMap.get(key);
    if (!itemRecipes || itemRecipes.length === 0) {
      const prev = unmappedMap.get(key);
      if (prev) {
        prev.qty = Number((prev.qty + item.qty).toFixed(2));
      } else {
        unmappedMap.set(key, { itemName: item.itemName, qty: item.qty });
      }
      continue;
    }

    mappedItemsCount++;
    for (const rec of itemRecipes) {
      const needed = Number(item.qty) * Number(rec.qty_per_unit);
      if (!Number.isFinite(needed) || needed === 0) continue;

      // If ingredient is linked AND exists in inventory, deduct it normally.
      // Otherwise, gracefully skip it without blocking other available ingredients!
      if (rec.ingredient_id !== null && ingMap.has(rec.ingredient_id)) {
        deductionTotals.set(
          rec.ingredient_id,
          Number(((deductionTotals.get(rec.ingredient_id) ?? 0) + needed).toFixed(2))
        );
      } else {
        const skipName = (rec.ingredient_name || "Unnamed ingredient").trim();
        const skipKey = skipName.toLowerCase();
        const existing = skippedMap.get(skipKey);
        if (existing) {
          existing.neededQty = Number((existing.neededQty + needed).toFixed(2));
          existing.usedInSet.add(item.itemName);
        } else {
          skippedMap.set(skipKey, {
            ingredientName: skipName,
            unit: rec.unit || "",
            neededQty: Number(needed.toFixed(2)),
            usedInSet: new Set([item.itemName]),
          });
        }
      }
    }
  }

  const deductions: DeductionPlan["deductions"] = [];
  const negativeStockItems: DeductionPlan["negativeStockItems"] = [];

  for (const [ingredientId, deductionQty] of deductionTotals.entries()) {
    const ing = ingMap.get(ingredientId);
    if (!ing) continue;
    const currentStock = Number(ing.current_stock);
    const projectedStock = Number((currentStock - deductionQty).toFixed(2));
    const willGoNegative = projectedStock < 0;

    deductions.push({
      ingredientId,
      ingredientName: ing.name,
      unit: ing.unit,
      currentStock,
      deductionQty,
      projectedStock,
      willGoNegative,
    });

    if (willGoNegative) {
      negativeStockItems.push({
        ingredientId,
        ingredientName: ing.name,
        unit: ing.unit,
        currentStock,
        deductionQty,
        projectedStock,
      });
    }
  }

  deductions.sort((a, b) => a.ingredientName.localeCompare(b.ingredientName));
  negativeStockItems.sort((a, b) => a.projectedStock - b.projectedStock);

  const skippedUntrackedIngredients = Array.from(skippedMap.values())
    .map((s) => ({
      ingredientName: s.ingredientName,
      unit: s.unit,
      neededQty: s.neededQty,
      usedInItems: Array.from(s.usedInSet),
    }))
    .sort((a, b) => a.ingredientName.localeCompare(b.ingredientName));

  return {
    deductions,
    negativeStockItems,
    skippedUntrackedIngredients,
    unmappedItems: Array.from(unmappedMap.values()).sort((a, b) => b.qty - a.qty),
    mappedItemsCount,
    totalUnitsProcessed,
  };
}
