import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireSession } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireSession();
  if (auth.error) return auth.error;

  try {
    const { searchParams } = new URL(req.url);
    const q = (searchParams.get("q") || "").trim().toLowerCase();

    const pattern = `%${q}%`;
    const prefix = `${q}%`;

    const res = await query(
      `SELECT
         i.id,
         i.name,
         i.unit,
         i.category,
         i.current_stock::float8 AS current_stock,
         (
           SELECT m.price::float8
           FROM stock_movements m
           WHERE m.ingredient_id = i.id AND m.reason = 'manual_add' AND m.price IS NOT NULL
           ORDER BY m.movement_date DESC, m.id DESC
           LIMIT 1
         ) AS last_price
       FROM inventory_master i
       WHERE ($1 = '' OR LOWER(i.name) LIKE $2 OR LOWER(COALESCE(i.category, '')) LIKE $2)
       ORDER BY
         CASE WHEN $1 <> '' AND LOWER(i.name) LIKE $3 THEN 0 ELSE 1 END,
         i.name ASC
       LIMIT 10`,
      [q, pattern, prefix]
    );

    return NextResponse.json({ suggestions: res.rows });
  } catch (err) {
    console.error("GET /api/inventory/suggest error:", err);
    return NextResponse.json({ suggestions: [] });
  }
}
