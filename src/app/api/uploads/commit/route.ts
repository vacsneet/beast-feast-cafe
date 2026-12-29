import { NextRequest, NextResponse } from "next/server";
import { withTransaction } from "@/lib/db";
import { requireOwner } from "@/lib/auth";
import { getTodayIST } from "@/lib/dates";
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
    const allowNegative = String(formData.get("allowNegative") || "false") === "true";
    const skipDuplicates = String(formData.get("skipDuplicates") ?? "true") !== "false";
    const confirmDuplicatePos = String(formData.get("confirmDuplicatePos") || "false") === "true";

    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: "Please upload a CSV or Excel file." }, { status: 400 });
    }

    const arrayBuf = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);
    const parsed = parseSalesFile(file.name, buffer);

    const result = await withTransaction(async (client) => {
      let datesToProcess: string[] = [];
      let itemsToProcess = parsed.itemTotals;
      let duplicateDates: string[] = [];

      if (parsed.source === "pos") {
        const dupRes = await client.query<{ id: number; filename: string }>(
          `SELECT id, filename FROM sales_uploads
           WHERE source = 'pos' AND (file_hash = $1 OR ($2 <> '' AND LOWER(date_range_label) = LOWER($2)))
           LIMIT 1`,
          [parsed.fileHash, dateRangeLabel]
        );
        if (dupRes.rowCount && dupRes.rowCount > 0 && !confirmDuplicatePos) {
          return {
            status: 409 as const,
            payload: {
              error: `Duplicate POS report detected (matches "${dupRes.rows[0].filename}"). Confirm re-processing to continue.`,
              code: "DUPLICATE_POS",
            },
          };
        }
      } else {
        if (parsed.zomatoDates.length > 0) {
          const dupDatesRes = await client.query<{ sale_date: string }>(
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

        if (datesToProcess.length === 0) {
          return {
            status: 409 as const,
            payload: {
              error: "All dates in this Zomato report have already been processed.",
              code: "ALL_DUPLICATE_DATES",
            },
          };
        }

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

      const [recipesRes, inventoryRes] = await Promise.all([
        client.query<RecipeRowLike>(
          `SELECT source, external_item_name, ingredient_id, ingredient_name, unit, qty_per_unit::float8 AS qty_per_unit
           FROM recipes WHERE source = $1`,
          [parsed.source]
        ),
        client.query<IngredientRowLike>(
          `SELECT id, name, unit, current_stock::float8 AS current_stock, reorder_level::float8 AS reorder_level
           FROM inventory_master
           FOR UPDATE`
        ),
      ]);

      const plan = calculateDeductionPlan(
        parsed.source,
        itemsToProcess,
        recipesRes.rows,
        inventoryRes.rows
      );

      // Mandatory safety guard: block if any ingredient goes negative without explicit confirmation
      if (plan.negativeStockItems.length > 0 && !allowNegative) {
        return {
          status: 409 as const,
          payload: {
            error: "Negative stock confirmation required before committing this upload.",
            code: "NEGATIVE_STOCK",
            negativeStockItems: plan.negativeStockItems,
          },
        };
      }

      const effectiveLabel =
        parsed.source === "pos"
          ? dateRangeLabel || null
          : `${datesToProcess[0]} to ${datesToProcess[datesToProcess.length - 1]}`;

      const uploadRes = await client.query<{ id: number }>(
        `INSERT INTO sales_uploads (source, filename, file_hash, date_range_label, allow_negative)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [parsed.source, parsed.filename, parsed.fileHash, effectiveLabel, allowNegative]
      );
      const uploadId = uploadRes.rows[0].id;

      // Track processed Zomato dates for duplicate prevention
      if (parsed.source === "zomato") {
        for (const d of datesToProcess) {
          await client.query(
            `INSERT INTO processed_sales_dates (source, sale_date, upload_id)
             VALUES ('zomato', $1::date, $2)
             ON CONFLICT (source, sale_date) DO UPDATE SET upload_id = EXCLUDED.upload_id`,
            [d, uploadId]
          );
        }
      }

      // Apply ingredient deductions + audit log rows (only when recipes are mapped)
      const reason = parsed.source === "pos" ? "pos_sale" : "zomato_sale";
      const note = effectiveLabel ? `${parsed.filename} (${effectiveLabel})` : parsed.filename;
      const moveDate =
        parsed.source === "zomato" && datesToProcess.length > 0
          ? datesToProcess[datesToProcess.length - 1]
          : getTodayIST();

      for (const ded of plan.deductions) {
        const changeQty = -ded.deductionQty;
        await client.query(
          `UPDATE inventory_master
           SET current_stock = current_stock + $1, updated_at = NOW()
           WHERE id = $2`,
          [changeQty, ded.ingredientId]
        );
        await client.query(
          `INSERT INTO stock_movements (ingredient_id, movement_date, change_qty, price, reason, actor, upload_id, note)
           VALUES ($1, $2::date, $3, NULL, $4, $5, $6, $7)`,
          [ded.ingredientId, moveDate, changeQty, reason, auth.session.label, uploadId, note]
        );
      }

      return {
        status: 200 as const,
        payload: {
          ok: true,
          uploadId,
          source: parsed.source,
          filename: parsed.filename,
          dateRangeLabel: effectiveLabel,
          datesProcessed: datesToProcess,
          deductionsApplied: plan.deductions,
          skippedUntrackedIngredients: plan.skippedUntrackedIngredients,
          unmappedItems: plan.unmappedItems,
          mappedItemsCount: plan.mappedItemsCount,
          totalUnitsProcessed: plan.totalUnitsProcessed,
        },
      };
    });

    return NextResponse.json(result.payload, { status: result.status });
  } catch (err) {
    console.error("POST /api/uploads/commit error:", err);
    const message = err instanceof Error ? err.message : "Failed to commit upload.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
