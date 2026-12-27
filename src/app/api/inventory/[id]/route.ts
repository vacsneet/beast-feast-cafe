import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query } from "@/lib/db";
import { requireOwner } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const updateSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  unit: z.enum(["g", "ml", "pcs", "pack", "kg", "l"]).optional(),
  category: z.string().trim().max(60).optional().nullable(),
  reorder_level: z.coerce.number().finite().min(0).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireOwner();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) {
    return NextResponse.json({ error: "Invalid ingredient ID." }, { status: 400 });
  }

  try {
    const body = await req.json();
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid update." },
        { status: 400 }
      );
    }

    const updates: string[] = ["updated_at = NOW()"];
    const params: unknown[] = [];

    if (parsed.data.name !== undefined) {
      params.push(parsed.data.name);
      updates.push(`name = $${params.length}`);
    }
    if (parsed.data.unit !== undefined) {
      params.push(parsed.data.unit);
      updates.push(`unit = $${params.length}`);
    }
    if (parsed.data.category !== undefined) {
      const cat = parsed.data.category?.trim() || null;
      if (cat) {
        await query(
          `INSERT INTO inventory_categories (name) VALUES ($1) ON CONFLICT (name) DO NOTHING`,
          [cat]
        );
      }
      params.push(cat);
      updates.push(`category = $${params.length}`);
    }
    if (parsed.data.reorder_level !== undefined) {
      params.push(parsed.data.reorder_level);
      updates.push(`reorder_level = $${params.length}`);
    }

    if (updates.length === 1) {
      return NextResponse.json({ error: "Nothing to update." }, { status: 400 });
    }

    params.push(Number(id));
    const res = await query(
      `UPDATE inventory_master SET ${updates.join(", ")} WHERE id = $${params.length}
       RETURNING
         id,
         name,
         unit,
         category,
         current_stock::float8 AS current_stock,
         reorder_level::float8 AS reorder_level,
         updated_at`,
      params
    );

    if (res.rowCount === 0) {
      return NextResponse.json({ error: "Ingredient not found." }, { status: 404 });
    }
    return NextResponse.json({ item: res.rows[0] });
  } catch (err) {
    console.error("PATCH /api/inventory/[id] error:", err);
    return NextResponse.json({ error: "Failed to update ingredient." }, { status: 500 });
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
    return NextResponse.json({ error: "Invalid ingredient ID." }, { status: 400 });
  }

  try {
    const res = await query(`DELETE FROM inventory_master WHERE id = $1 RETURNING id`, [Number(id)]);
    if (res.rowCount === 0) {
      return NextResponse.json({ error: "Ingredient not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/inventory/[id] error:", err);
    return NextResponse.json({ error: "Failed to delete ingredient." }, { status: 500 });
  }
}
