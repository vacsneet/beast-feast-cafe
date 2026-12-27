import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query } from "@/lib/db";
import { requireOwner } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const updateLedgerSchema = z.object({
  entry_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  direction: z.enum(["personal_to_cafe", "cafe_to_personal"]).optional(),
  account_id: z.coerce.number().int().positive().optional(),
  amount: z.coerce.number().positive().max(99999999).optional(),
  note: z.string().trim().max(300).optional().nullable(),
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
    const parsed = updateLedgerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid update payload." },
        { status: 400 }
      );
    }

    const updates: string[] = [];
    const params: unknown[] = [];

    if (parsed.data.entry_date !== undefined) {
      params.push(parsed.data.entry_date);
      updates.push(`entry_date = $${params.length}::date`);
    }
    if (parsed.data.direction !== undefined) {
      params.push(parsed.data.direction);
      updates.push(`direction = $${params.length}`);
    }
    if (parsed.data.account_id !== undefined) {
      params.push(parsed.data.account_id);
      updates.push(`account_id = $${params.length}`);
    }
    if (parsed.data.amount !== undefined) {
      params.push(parsed.data.amount);
      updates.push(`amount = $${params.length}`);
    }
    if (parsed.data.note !== undefined) {
      params.push(parsed.data.note || null);
      updates.push(`note = $${params.length}`);
    }

    if (updates.length === 0) {
      return NextResponse.json({ error: "Nothing to update." }, { status: 400 });
    }

    params.push(Number(id));
    const res = await query(
      `UPDATE owner_ledger SET ${updates.join(", ")} WHERE id = $${params.length}
       RETURNING id, to_char(entry_date, 'YYYY-MM-DD') AS entry_date, direction, account_id, amount::float8 AS amount, note, created_at`,
      params
    );

    if (res.rowCount === 0) {
      return NextResponse.json({ error: "Ledger entry not found." }, { status: 404 });
    }

    return NextResponse.json({ entry: res.rows[0] });
  } catch (err) {
    console.error("PATCH /api/ledger/[id] error:", err);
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
    const res = await query(`DELETE FROM owner_ledger WHERE id = $1 RETURNING id`, [Number(id)]);
    if (res.rowCount === 0) {
      return NextResponse.json({ error: "Ledger entry not found." }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("DELETE /api/ledger/[id] error:", err);
    return NextResponse.json({ error: "Failed to delete entry." }, { status: 500 });
  }
}
