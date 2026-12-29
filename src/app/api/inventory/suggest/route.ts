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

    const [invRes, untrackedRes] = await Promise.all([
      query<{
        id: number;
        name: string;
        unit: string;
        category: string | null;
        current_stock: number;
        last_price: number | null;
      }>(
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
         LIMIT 8`,
        [q, pattern, prefix]
      ),
      // Backward-integration: suggest untracked ingredients already mentioned in Recipes!
      query<{
        name: string;
        unit: string;
        used_in_recipes: string[];
      }>(
        `SELECT
           MIN(ingredient_name) AS name,
           MIN(COALESCE(unit, 'pcs')) AS unit,
           ARRAY_AGG(DISTINCT external_item_name ORDER BY external_item_name) AS used_in_recipes
         FROM recipes
         WHERE ingredient_id IS NULL
           AND ingredient_name IS NOT NULL
           AND ($1 = '' OR LOWER(ingredient_name) LIKE $2)
         GROUP BY LOWER(ingredient_name)
         ORDER BY
           CASE WHEN $1 <> '' AND LOWER(MIN(ingredient_name)) LIKE $3 THEN 0 ELSE 1 END,
           MIN(ingredient_name) ASC
         LIMIT 6`,
        [q, pattern, prefix]
      ),
    ]);

    const suggestions = [
      ...invRes.rows.map((r) => ({
        ...r,
        source_kind: "inventory" as const,
      })),
      ...untrackedRes.rows
        // avoid duplicate if somehow same lowercase name exists in invRes
        .filter(
          (u) => !invRes.rows.some((i) => i.name.toLowerCase() === u.name.toLowerCase())
        )
        .map((u) => ({
          id: null,
          name: u.name,
          unit: u.unit,
          category: null,
          current_stock: 0,
          last_price: null,
          source_kind: "recipe_untracked" as const,
          used_in_recipes: u.used_in_recipes || [],
        })),
    ];

    return NextResponse.json({ suggestions });
  } catch (err) {
    console.error("GET /api/inventory/suggest error:", err);
    return NextResponse.json({ suggestions: [] });
  }
}
