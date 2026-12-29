import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query } from "@/lib/db";
import { requireOwner } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const updateSchema = z.object({
  qty_per_unit: z.coerce.number().positive().max(100000).optional(),
  unit: z.enum(["g", "ml", "pcs", "pack", "kg", "l"]).optional(),
  ingredient_name: z.string().trim().min(1).max(120).optional(),
  ingredient_id: z.coerce.number().int().positive().nullable().optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireOwner();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) {
    return NextResponse.json({ error: "Invalid recipe ID." }, { status: 400 });
  }

  try {
    const body = await req.json();
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid recipe update." }, { status: 400 });
    }

    const updates: string[] = [];
    const params: unknown[] = [];

    if (parsed.data.qty_per_unit !== undefined) {
      params.push(parsed.data.qty_per_unit);
      updates.push(`qty_per_unit = $${params.length}`);
    }
    if (parsed.data.unit !== undefined) {
      params.push(parsed.data.unit);
      updates.push(`unit = $${params.length}`);
    }
    if (parsed.data.ingredient_name !== undefined) {
      params.push(parsed.data.ingredient_name);
      updates.push(`ingredient_name = $${params.length}`);
    }
    if (parsed.data.ingredient_id !== undefined) {
      if (parsed.data.ingredient_id === null) {
        updates.push(`ingredient_id = NULL`);
      } else {
        const inv = await query<{ id: number; name: string; unit: string }>(
          `SELECT id, name, unit FROM inventory_master WHERE id = $1 LIMIT 1`,
          [parsed.data.ingredient_id]
        );
        if (!inv.rows[0]) {
          return NextResponse.json({ error: "Inventory item not found." }, { status: 404 });
        }
        params.push(inv.rows[0].id);
        updates.push(`ingredient_id = $${params.length}`);
        if (parsed.data.ingredient_name === undefined) {
          params.push(inv.rows[0].name);
          updates.push(`ingredient_name = $${params.length}`);
        }
        if (parsed.data.unit === undefined) {
          params.push(inv.rows[0].unit);
          updates.push(`unit = $${params.length}`);
        }
      }
    }

    if (updates.length === 0) {
      return NextResponse.json({ error: "Nothing to update." }, { status: 400 });
    }

    params.push(Number(id));
    const res = await query(
      `UPDATE recipes SET ${updates.join(", ")} WHERE id = $${params.length}
       RETURNING id, source, external_item_name, ingredient_id, ingredient_name, unit, qty_per_unit::float8 AS qty_per_unit`,
      params
    );

    if (res.rowCount === 0) {
      return NextResponse.json({ error: "Recipe not found." }, { status: 404 });
    }
    return NextResponse.json({
      recipe: { ...res.rows[0], in_inventory: res.rows[0].ingredient_id !== null },
    });
  } catch (err) {
    console.error("PATCH /api/recipes/[id] error:", err);
    return NextResponse.json({ error: "Failed to update recipe." }, { status: 500 });
  }
}

export async function DELETE(
  _req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireOwner();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) {
    return NextResponse.json({ error: "Invalid recipe ID." }, { status: 400 });
  }

  try {
    const res = await query(`DELETE FROM recipes WHERE id = $1 RETURNING id`, [Number(id)]);
    if (res.rowCount === 0) {
      return NextResponse.json({ error: "Recipe not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/recipes/[id] error:", err);
    return NextResponse.json({ error: "Failed to delete recipe." }, { status: 500 });
  }
}
