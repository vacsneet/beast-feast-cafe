import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import { requireOwner } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireOwner();
  if (auth.error) return auth.error;

  try {
    const res = await query(
      `SELECT
         u.id,
         u.source,
         u.filename,
         u.file_hash,
         u.date_range_label,
         u.allow_negative,
         u.uploaded_at,
         COALESCE(
           ARRAY(
             SELECT to_char(p.sale_date, 'YYYY-MM-DD')
             FROM processed_sales_dates p
             WHERE p.upload_id = u.id
             ORDER BY p.sale_date ASC
           ),
           ARRAY[]::text[]
         ) AS processed_dates,
         (
           SELECT COUNT(*)::int FROM stock_movements m WHERE m.upload_id = u.id
         ) AS movement_count
       FROM sales_uploads u
       ORDER BY u.uploaded_at DESC
       LIMIT 100`
    );

    return NextResponse.json({ uploads: res.rows });
  } catch (err) {
    console.error("GET /api/uploads/history error:", err);
    return NextResponse.json({ error: "Failed to load upload history." }, { status: 500 });
  }
}
