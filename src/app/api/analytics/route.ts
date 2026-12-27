import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireOwner } from "@/lib/auth";
import { getTodayIST, shiftDate } from "@/lib/dates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireOwner();
  if (auth.error) return auth.error;

  try {
    const today = getTodayIST();
    const weekStart = shiftDate(today, -6);
    const monthStart = `${today.slice(0, 7)}-01`;

    const [
      ledgerRes,
      pettySummaryRes,
      topItemsRes,
      lowStockRes,
      inventoryCountRes,
      recipeCountRes,
      recentUploadsRes,
      recentMovementsRes,
    ] = await Promise.all([
      query(
        `SELECT
           COALESCE(SUM(CASE WHEN direction = 'personal_to_cafe' THEN amount ELSE 0 END), 0)::float8 AS personal_to_cafe,
           COALESCE(SUM(CASE WHEN direction = 'cafe_to_personal' THEN amount ELSE 0 END), 0)::float8 AS cafe_to_personal,
           COALESCE(SUM(CASE WHEN direction = 'personal_to_cafe' THEN amount ELSE -amount END), 0)::float8 AS net_balance
         FROM owner_ledger`
      ),
      query(
        `SELECT
           COALESCE(SUM(CASE WHEN entry_date = $1::date THEN amount ELSE 0 END), 0)::float8 AS today_total,
           COALESCE(SUM(CASE WHEN entry_date >= $2::date THEN amount ELSE 0 END), 0)::float8 AS week_total,
           COALESCE(SUM(CASE WHEN entry_date >= $3::date THEN amount ELSE 0 END), 0)::float8 AS month_total
         FROM petty_cash`,
        [today, weekStart, monthStart]
      ),
      query(
        `SELECT
           MIN(item_name) AS item_name,
           SUM(amount)::float8 AS total_amount,
           COUNT(*)::int AS count
         FROM petty_cash
         WHERE entry_date >= $1::date
         GROUP BY LOWER(item_name)
         ORDER BY total_amount DESC
         LIMIT 6`,
        [monthStart]
      ),
      query(
        `SELECT
           id,
           name,
           unit,
           current_stock::float8 AS current_stock,
           reorder_level::float8 AS reorder_level
         FROM inventory_master
         WHERE current_stock <= reorder_level
         ORDER BY (current_stock - reorder_level) ASC, name ASC`
      ),
      query<{ total: number; negative_count: number }>(
        `SELECT
           COUNT(*)::int AS total,
           COUNT(*) FILTER (WHERE current_stock < 0)::int AS negative_count
         FROM inventory_master`
      ),
      query<{ total: number }>(
        `SELECT COUNT(DISTINCT (source, LOWER(external_item_name)))::int AS total FROM recipes`
      ),
      query(
        `SELECT
           id, source, filename, date_range_label, allow_negative, uploaded_at
         FROM sales_uploads
         ORDER BY uploaded_at DESC
         LIMIT 5`
      ),
      query(
        `SELECT
           m.id,
           COALESCE(i.name, 'Deleted') AS ingredient_name,
           i.category,
           COALESCE(i.unit, '') AS unit,
           to_char(m.movement_date, 'YYYY-MM-DD') AS movement_date,
           m.change_qty::float8 AS change_qty,
           m.price::float8 AS price,
           m.reason,
           m.actor,
           m.note,
           m.created_at
         FROM stock_movements m
         LEFT JOIN inventory_master i ON i.id = m.ingredient_id
         ORDER BY m.movement_date DESC, m.id DESC
         LIMIT 8`
      ),
    ]);

    return NextResponse.json({
      today,
      ledger: ledgerRes.rows[0],
      pettyCash: pettySummaryRes.rows[0],
      topPettyItems: topItemsRes.rows,
      lowStockItems: lowStockRes.rows,
      inventoryStats: inventoryCountRes.rows[0],
      mappedRecipeCount: recipeCountRes.rows[0]?.total ?? 0,
      recentUploads: recentUploadsRes.rows,
      recentMovements: recentMovementsRes.rows,
    });
  } catch (err) {
    console.error("GET /api/analytics error:", err);
    return NextResponse.json({ error: "Failed to load analytics." }, { status: 500 });
  }
}
