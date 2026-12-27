import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query } from "@/lib/db";
import { requireOwner } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createAccountSchema = z.object({
  name: z.string().trim().min(1, "Account name is required.").max(60),
});

export async function GET() {
  const auth = await requireOwner();
  if (auth.error) return auth.error;

  try {
    const res = await query(
      `SELECT id, name, created_at FROM ledger_accounts ORDER BY id ASC`
    );
    return NextResponse.json({ accounts: res.rows });
  } catch (err) {
    console.error("GET /api/ledger/accounts error:", err);
    return NextResponse.json({ error: "Failed to load accounts." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireOwner();
  if (auth.error) return auth.error;

  try {
    const body = await req.json();
    const parsed = createAccountSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid account name." },
        { status: 400 }
      );
    }

    const res = await query(
      `INSERT INTO ledger_accounts (name) VALUES ($1)
       ON CONFLICT (name) DO NOTHING
       RETURNING id, name, created_at`,
      [parsed.data.name]
    );

    if (res.rowCount === 0) {
      return NextResponse.json(
        { error: "An account with this name already exists." },
        { status: 409 }
      );
    }

    return NextResponse.json({ account: res.rows[0] }, { status: 201 });
  } catch (err) {
    console.error("POST /api/ledger/accounts error:", err);
    return NextResponse.json({ error: "Failed to create account." }, { status: 500 });
  }
}
