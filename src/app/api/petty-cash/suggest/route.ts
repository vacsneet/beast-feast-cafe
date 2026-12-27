import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireSession } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const auth = await requireSession();
  if (auth.error) return auth.error;

  try {
    const { searchParams } = new URL(req.url);
    const q = (searchParams.get("q") || "").trim().toLowerCase();

    const pattern = `%${q}%`;
    const prefixPattern = `${q}%`;

    const res = await query(
      `WITH ranked AS (
         SELECT
           item_name,
           amount::float8 AS amount,
           to_char(entry_date, 'YYYY-MM-DD') AS entry_date,
           ROW_NUMBER() OVER (PARTITION BY LOWER(item_name) ORDER BY entry_date DESC, id DESC) AS rn,
           COUNT(*) OVER (PARTITION BY LOWER(item_name))::int AS cnt
         FROM petty_cash
         WHERE ($1 = '' OR LOWER(item_name) LIKE $2)
       )
       SELECT
         item_name,
         amount AS last_amount,
         entry_date AS last_date,
         cnt AS count
       FROM ranked
       WHERE rn = 1
       ORDER BY
         CASE WHEN $1 <> '' AND LOWER(item_name) LIKE $3 THEN 0 ELSE 1 END,
         cnt DESC,
         entry_date DESC
       LIMIT 8`,
      [q, pattern, prefixPattern]
    );

    return NextResponse.json({ suggestions: res.rows });
  } catch (err) {
    console.error("GET /api/petty-cash/suggest error:", err);
    return NextResponse.json({ suggestions: [] });
  }
}
