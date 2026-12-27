import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query } from "@/lib/db";
import { requireOwner } from "@/lib/auth";
import { getTodayIST } from "@/lib/dates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createLedgerSchema = z.object({
  entry_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  direction: z.enum(["personal_to_cafe", "cafe_to_personal"]),
  account_id: z.coerce.number().int().positive("Please select an account."),
  amount: z.coerce.number().positive("Amount must be greater than 0.").max(99999999),
  note: z.string().trim().max(300).optional().nullable(),
});

export async function GET(req: NextRequest) {
  const auth = await requireOwner();
  if (auth.error) return auth.error;

  try {
    const { searchParams } = new URL(req.url);
    const direction = searchParams.get("direction");
    const accountId = searchParams.get("account_id");
    const from = searchParams.get("from");
    const to = searchParams.get("to");

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (direction === "personal_to_cafe" || direction === "cafe_to_personal") {
      params.push(direction);
      conditions.push(`l.direction = $${params.length}`);
    }
    if (accountId && /^\d+$/.test(accountId)) {
      params.push(Number(accountId));
      conditions.push(`l.account_id = $${params.length}`);
    }
    if (from && /^\d{4}-\d{2}-\d{2}$/.test(from)) {
      params.push(from);
      conditions.push(`l.entry_date >= $${params.length}::date`);
    }
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(to)) {
      params.push(to);
      conditions.push(`l.entry_date <= $${params.length}::date`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const [entriesRes, totalsRes, accountsRes] = await Promise.all([
      query(
        `SELECT
           l.id,
           to_char(l.entry_date, 'YYYY-MM-DD') AS entry_date,
           l.direction,
           l.account_id,
           COALESCE(a.name, 'Unknown') AS account_name,
           l.amount::float8 AS amount,
           l.note,
           l.created_at
         FROM owner_ledger l
         LEFT JOIN ledger_accounts a ON a.id = l.account_id
         ${whereClause}
         ORDER BY l.entry_date DESC, l.id DESC
         LIMIT 500`,
        params
      ),
      query<{ personal_to_cafe: number; cafe_to_personal: number; net_balance: number }>(
        `SELECT
           COALESCE(SUM(CASE WHEN direction = 'personal_to_cafe' THEN amount ELSE 0 END), 0)::float8 AS personal_to_cafe,
           COALESCE(SUM(CASE WHEN direction = 'cafe_to_personal' THEN amount ELSE 0 END), 0)::float8 AS cafe_to_personal,
           COALESCE(SUM(CASE WHEN direction = 'personal_to_cafe' THEN amount ELSE -amount END), 0)::float8 AS net_balance
         FROM owner_ledger`
      ),
      query(`SELECT id, name, created_at FROM ledger_accounts ORDER BY id ASC`),
    ]);

    return NextResponse.json({
      entries: entriesRes.rows,
      summary: totalsRes.rows[0] || {
        personal_to_cafe: 0,
        cafe_to_personal: 0,
        net_balance: 0,
      },
      accounts: accountsRes.rows,
    });
  } catch (err) {
    console.error("GET /api/ledger error:", err);
    return NextResponse.json({ error: "Failed to load ledger." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireOwner();
  if (auth.error) return auth.error;

  try {
    const body = await req.json();
    const parsed = createLedgerSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid ledger entry." },
        { status: 400 }
      );
    }

    const entryDate = parsed.data.entry_date || getTodayIST();
    const res = await query(
      `INSERT INTO owner_ledger (entry_date, direction, account_id, amount, note)
       VALUES ($1::date, $2, $3, $4, $5)
       RETURNING id, to_char(entry_date, 'YYYY-MM-DD') AS entry_date, direction, account_id, amount::float8 AS amount, note, created_at`,
      [
        entryDate,
        parsed.data.direction,
        parsed.data.account_id,
        parsed.data.amount,
        parsed.data.note || null,
      ]
    );

    return NextResponse.json({ entry: res.rows[0] }, { status: 201 });
  } catch (err) {
    console.error("POST /api/ledger error:", err);
    return NextResponse.json({ error: "Failed to save ledger entry." }, { status: 500 });
  }
}
