import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query } from "@/lib/db";
import { requireOwner } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const linkSchema = z.object({
  recipe_ingredient_name: z.string().trim().min(1).max(120),
  inventory_id: z.coerce.number().int().positive(),
});

/** Links all untracked recipe rows matching recipe_ingredient_name to an inventory item */
export async function POST(req: NextRequest) {
  const auth = await requireOwner();
  if (auth.error) return auth.error;

  try {
    const body = await req.json();
    const parsed = linkSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid link payload." }, { status: 400 });
    }

    const invRes = await query<{ id: number; name: string; unit: string }>(
      `SELECT id, name, unit FROM inventory_master WHERE id = $1 LIMIT 1`,
      [parsed.data.inventory_id]
    );
    const inv = invRes.rows[0];
    if (!inv) {
      return NextResponse.json({ error: "Inventory item not found." }, { status: 404 });
    }

    const updRes = await query(
      `UPDATE recipes
       SET ingredient_id = $1,
           ingredient_name = $2,
           unit = $3
       WHERE ingredient_id IS NULL
         AND LOWER(ingredient_name) = LOWER($4)
       RETURNING id, source, external_item_name`,
      [inv.id, inv.name, inv.unit, parsed.data.recipe_ingredient_name]
    );

    return NextResponse.json({
      linkedCount: updRes.rowCount ?? 0,
      linkedRecipes: updRes.rows,
    });
  } catch (err) {
    console.error("POST /api/recipes/link error:", err);
    return NextResponse.json(
      { error: "Failed to link recipe ingredient (check for duplicate names inside the same recipe)." },
      { status: 409 }
    );
  }
}
