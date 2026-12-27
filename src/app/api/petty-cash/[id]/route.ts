import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query } from "@/lib/db";
import { requireOwner } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const updateSchema = z.object({
  item_name: z.string().trim().min(1).max(120).optional(),
  amount: z.coerce.number().positive().max(9999999).optional(),
  entry_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireOwner();
  if (auth.error) return auth.error;

  const { id } = await context.params;
  if (!/^\d+$/.test(id)) {
    return NextResponse.json({ error: "Invalid entry ID." }, { status: 400 });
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

    const updates: string[] = [];
    const params: unknown[] = [];

    if (parsed.data.item_name !== undefined) {
      params.push(parsed.data.item_name);
      updates.push(`item_name = $${params.length}`);
    }
    if (parsed.data.amount !== undefined) {
      params.push(parsed.data.amount);
      updates.push(`amount = $${params.length}`);
    }
    if (parsed.data.entry_date !== undefined) {
      params.push(parsed.data.entry_date);
      updates.push(`entry_date = $${params.length}::date`);
    }

    if (updates.length === 0) {
      return NextResponse.json({ error: "Nothing to update." }, { status: 400 });
    }

    params.push(Number(id));
    const res = await query(
      `UPDATE petty_cash SET ${updates.join(", ")} WHERE id = $${params.length}
       RETURNING
         id,
         to_char(entry_date, 'YYYY-MM-DD') AS entry_date,
         item_name,
         amount::float8 AS amount,
         entered_by_role,
         created_at`,
      params
    );

    if (res.rowCount === 0) {
      return NextResponse.json({ error: "Entry not found." }, { status: 404 });
    }
    return NextResponse.json({ entry: res.rows[0] });
  } catch (err) {
    console.error("PATCH /api/petty-cash/[id] error:", err);
    return NextResponse.json({ error: "Failed to update entry." }, { status: 500 });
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
    return NextResponse.json({ error: "Invalid entry ID." }, { status: 400 });
  }

  try {
    const res = await query(`DELETE FROM petty_cash WHERE id = $1 RETURNING id`, [Number(id)]);
    if (res.rowCount === 0) {
      return NextResponse.json({ error: "Entry not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/petty-cash/[id] error:", err);
    return NextResponse.json({ error: "Failed to delete entry." }, { status: 500 });
  }
}
