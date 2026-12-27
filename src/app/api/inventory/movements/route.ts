import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireOwner } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireOwner();
  if (auth.error) return auth.error;

  try {
    const { searchParams } = new URL(req.url);
    const ingredientId = searchParams.get("ingredient_id");
    const reason = searchParams.get("reason");

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (ingredientId && /^\d+$/.test(ingredientId)) {
      params.push(Number(ingredientId));
      conditions.push(`m.ingredient_id = $${params.length}`);
    }
    if (reason && ["manual_add", "manual_remove", "wastage", "pos_sale", "zomato_sale"].includes(reason)) {
      params.push(reason);
      conditions.push(`m.reason = $${params.length}`);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

    const res = await query(
      `SELECT
         m.id,
         m.ingredient_id,
         COALESCE(i.name, 'Deleted') AS ingredient_name,
         i.category,
         COALESCE(i.unit, '') AS unit,
         to_char(m.movement_date, 'YYYY-MM-DD') AS movement_date,
         m.change_qty::float8 AS change_qty,
         m.price::float8 AS price,
         m.reason,
         m.actor,
         m.upload_id,
         m.note,
         m.created_at
       FROM stock_movements m
       LEFT JOIN inventory_master i ON i.id = m.ingredient_id
       ${whereClause}
       ORDER BY m.movement_date DESC, m.id DESC
       LIMIT 250`,
      params
    );

    return NextResponse.json({ movements: res.rows });
  } catch (err) {
    console.error("GET /api/inventory/movements error:", err);
    return NextResponse.json({ error: "Failed to load audit log." }, { status: 500 });
  }
}
