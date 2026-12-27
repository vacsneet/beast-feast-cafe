import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query } from "@/lib/db";
import { requireOwner } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const upsertRecipeSchema = z.object({
  source: z.enum(["pos", "zomato"]),
  external_item_name: z.string().trim().min(1, "External item name is required.").max(160),
  ingredient_id: z.coerce.number().int().positive("Select an ingredient."),
  qty_per_unit: z.coerce.number().positive("Quantity must be greater than 0.").max(100000),
});

export async function GET(req: NextRequest) {
  const auth = await requireOwner();
  if (auth.error) return auth.error;

  try {
    const { searchParams } = new URL(req.url);
    const source = searchParams.get("source");

    const where = source === "pos" || source === "zomato" ? "WHERE r.source = $1" : "";
    const params = source === "pos" || source === "zomato" ? [source] : [];

    const res = await query(
      `SELECT
         r.id,
         r.source,
         r.external_item_name,
         r.ingredient_id,
         i.name AS ingredient_name,
         i.unit,
         r.qty_per_unit::float8 AS qty_per_unit
       FROM recipes r
       JOIN inventory_master i ON i.id = r.ingredient_id
       ${where}
       ORDER BY r.source ASC, r.external_item_name ASC, i.name ASC`,
      params
    );

    return NextResponse.json({ recipes: res.rows });
  } catch (err) {
    console.error("GET /api/recipes error:", err);
    return NextResponse.json({ error: "Failed to load recipes." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireOwner();
  if (auth.error) return auth.error;

  try {
    const body = await req.json();
    const parsed = upsertRecipeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid recipe mapping." },
        { status: 400 }
      );
    }

    const { source, external_item_name, ingredient_id, qty_per_unit } = parsed.data;
    const res = await query(
      `INSERT INTO recipes (source, external_item_name, ingredient_id, qty_per_unit)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (source, external_item_name, ingredient_id)
       DO UPDATE SET qty_per_unit = EXCLUDED.qty_per_unit
       RETURNING id, source, external_item_name, ingredient_id, qty_per_unit::float8 AS qty_per_unit`,
      [source, external_item_name, ingredient_id, qty_per_unit]
    );

    return NextResponse.json({ recipe: res.rows[0] }, { status: 201 });
  } catch (err) {
    console.error("POST /api/recipes error:", err);
    return NextResponse.json({ error: "Failed to save recipe." }, { status: 500 });
  }
}
