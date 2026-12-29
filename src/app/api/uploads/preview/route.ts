import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireOwner } from "@/lib/auth";
import {
  calculateDeductionPlan,
  IngredientRowLike,
  parseSalesFile,
  RecipeRowLike,
} from "@/lib/parsers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const auth = await requireOwner();
  if (auth.error) return auth.error;

  try {
    const formData = await req.formData();
    const file = formData.get("file");
    const dateRangeLabel = String(formData.get("dateRangeLabel") || "").trim();
    const skipDuplicates = String(formData.get("skipDuplicates") ?? "true") !== "false";

    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: "Please upload a CSV or Excel file." }, { status: 400 });
    }

    if (file.size > 10 * 1024 * 1024) {
      return NextResponse.json({ error: "File must be smaller than 10 MB." }, { status: 400 });
    }

    const arrayBuf = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);
    const parsed = parseSalesFile(file.name, buffer);

    // Fetch existing duplicate metadata, recipes, and inventory
    const [recipesRes, inventoryRes] = await Promise.all([
      query<RecipeRowLike>(
        `SELECT source, external_item_name, ingredient_id, ingredient_name, unit, qty_per_unit::float8 AS qty_per_unit
         FROM recipes WHERE source = $1`,
        [parsed.source]
      ),
      query<IngredientRowLike>(
        `SELECT id, name, unit, current_stock::float8 AS current_stock, reorder_level::float8 AS reorder_level FROM inventory_master`
      ),
    ]);

    let duplicateUpload: {
      id: number;
      filename: string;
      date_range_label: string | null;
      uploaded_at: string;
    } | null = null;
    let duplicateDates: string[] = [];
    let datesToProcess: string[] = [];
    let itemsToProcess = parsed.itemTotals;

    if (parsed.source === "pos") {
      const dupRes = await query<{
        id: number;
        filename: string;
        date_range_label: string | null;
        uploaded_at: string;
      }>(
        `SELECT id, filename, date_range_label, uploaded_at
         FROM sales_uploads
         WHERE source = 'pos' AND (file_hash = $1 OR ($2 <> '' AND LOWER(date_range_label) = LOWER($2)))
         ORDER BY uploaded_at DESC
         LIMIT 1`,
        [parsed.fileHash, dateRangeLabel]
      );
      duplicateUpload = dupRes.rows[0] || null;
    } else {
      if (parsed.zomatoDates.length > 0) {
        const dupDatesRes = await query<{ sale_date: string }>(
          `SELECT to_char(sale_date, 'YYYY-MM-DD') AS sale_date
           FROM processed_sales_dates
           WHERE source = 'zomato' AND sale_date = ANY($1::date[])`,
          [parsed.zomatoDates]
        );
        duplicateDates = dupDatesRes.rows.map((r) => r.sale_date).sort();
      }

      const dupSet = new Set(duplicateDates);
      datesToProcess = skipDuplicates
        ? parsed.zomatoDates.filter((d) => !dupSet.has(d))
        : parsed.zomatoDates;

      const activeDateSet = new Set(datesToProcess);
      const totalsMap = new Map<string, { itemName: string; qty: number }>();
      for (const e of parsed.zomatoEntries) {
        if (!activeDateSet.has(e.saleDate)) continue;
        const key = e.itemName.toLowerCase();
        const prev = totalsMap.get(key);
        if (prev) prev.qty = Number((prev.qty + e.qty).toFixed(2));
        else totalsMap.set(key, { itemName: e.itemName, qty: e.qty });
      }
      itemsToProcess = Array.from(totalsMap.values());
    }

    const plan = calculateDeductionPlan(
      parsed.source,
      itemsToProcess,
      recipesRes.rows,
      inventoryRes.rows
    );

    return NextResponse.json({
      source: parsed.source,
      filename: parsed.filename,
      fileHash: parsed.fileHash,
      detectedDates: parsed.zomatoDates,
      duplicateDates,
      datesToProcess,
      duplicateUpload,
      warnings: parsed.warnings,
      itemTotals: itemsToProcess,
      ...plan,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to parse uploaded file.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
