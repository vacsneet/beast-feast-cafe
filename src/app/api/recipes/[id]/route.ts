import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query } from "@/lib/db";
import { requireOwner } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const updateSchema = z.object({
  qty_per_unit: z.coerce.number().positive().max(100000),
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
      return NextResponse.json({ error: "Invalid quantity." }, { status: 400 });
    }

    const res = await query(
      `UPDATE recipes SET qty_per_unit = $1 WHERE id = $2
       RETURNING id, source, external_item_name, ingredient_id, qty_per_unit::float8 AS qty_per_unit`,
      [parsed.data.qty_per_unit, Number(id)]
    );

    if (res.rowCount === 0) {
      return NextResponse.json({ error: "Recipe not found." }, { status: 404 });
    }
    return NextResponse.json({ recipe: res.rows[0] });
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
