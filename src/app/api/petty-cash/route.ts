import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query } from "@/lib/db";
import { requireSession } from "@/lib/auth";
import { getTodayIST } from "@/lib/dates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createPettyCashSchema = z.object({
  item_name: z.string().trim().min(1, "Item name is required.").max(120),
  amount: z.coerce.number().positive("Amount must be greater than 0.").max(9999999),
  entry_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export async function GET(req: NextRequest) {
  const auth = await requireSession();
  if (auth.error) return auth.error;

  try {
    const today = getTodayIST();
    const { searchParams } = new URL(req.url);

    // RBAC: Cafe Associate can ONLY view today's entries
    if (auth.session.role === "staff") {
      const res = await query(
        `SELECT
           id,
           to_char(entry_date, 'YYYY-MM-DD') AS entry_date,
           item_name,
           amount::float8 AS amount,
           entered_by_role,
           created_at
         FROM petty_cash
         WHERE entry_date = $1::date
         ORDER BY id DESC`,
        [today]
      );
      const total = res.rows.reduce((sum, r) => sum + Number(r.amount || 0), 0);
      return NextResponse.json({
        entries: res.rows,
        total: Number(total.toFixed(2)),
        today,
        restrictedToToday: true,
      });
    }

    // Owner: full history + optional filters
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    const q = searchParams.get("q")?.trim();

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
      params.push(from);
      conditions.push(`entry_date >= $${params.length}::date`);
    }
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
      params.push(to);
      conditions.push(`entry_date <= $${params.length}::date`);
    }
    if (q) {
      params.push(`%${q}%`);
      conditions.push(`item_name ILIKE $${params.length}`);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

    const res = await query(
      `SELECT
         id,
         to_char(entry_date, 'YYYY-MM-DD') AS entry_date,
         item_name,
         amount::float8 AS amount,
         entered_by_role,
         created_at
       FROM petty_cash
       ${whereClause}
       ORDER BY entry_date DESC, id DESC
       LIMIT 500`,
      params
    );

    const total = res.rows.reduce((sum, r) => sum + Number(r.amount || 0), 0);
    return NextResponse.json({
      entries: res.rows,
      total: Number(total.toFixed(2)),
      today,
      restrictedToToday: false,
    });
  } catch (err) {
    console.error("GET /api/petty-cash error:", err);
    return NextResponse.json({ error: "Failed to load petty cash." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireSession();
  if (auth.error) return auth.error;

  try {
    const body = await req.json();
    const parsed = createPettyCashSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid petty cash entry." },
        { status: 400 }
      );
    }

    const entryDate = parsed.data.entry_date || getTodayIST();
    const res = await query(
      `INSERT INTO petty_cash (entry_date, item_name, amount, entered_by_role)
       VALUES ($1::date, $2, $3, $4)
       RETURNING
         id,
         to_char(entry_date, 'YYYY-MM-DD') AS entry_date,
         item_name,
         amount::float8 AS amount,
         entered_by_role,
         created_at`,
      [entryDate, parsed.data.item_name, parsed.data.amount, auth.session.label]
    );

    return NextResponse.json({ entry: res.rows[0] }, { status: 201 });
  } catch (err) {
    console.error("POST /api/petty-cash error:", err);
    return NextResponse.json({ error: "Failed to save petty cash entry." }, { status: 500 });
  }
}
