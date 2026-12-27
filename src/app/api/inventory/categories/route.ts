import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query } from "@/lib/db";
import { requireSession } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const createCategorySchema = z.object({
  name: z.string().trim().min(1, "Category name is required.").max(60),
});

export async function GET() {
  const auth = await requireSession();
  if (auth.error) return auth.error;

  try {
    const res = await query(
      `SELECT id, name FROM inventory_categories ORDER BY name ASC`
    );
    return NextResponse.json({ categories: res.rows });
  } catch (err) {
    console.error("GET /api/inventory/categories error:", err);
    return NextResponse.json({ error: "Failed to load categories." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireSession();
  if (auth.error) return auth.error;

  try {
    const body = await req.json();
    const parsed = createCategorySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid category name." },
        { status: 400 }
      );
    }

    const name = parsed.data.name;
    const res = await query(
      `INSERT INTO inventory_categories (name)
       VALUES ($1)
       ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
       RETURNING id, name`,
      [name]
    );
    return NextResponse.json({ category: res.rows[0] }, { status: 201 });
  } catch (err) {
    console.error("POST /api/inventory/categories error:", err);
    return NextResponse.json({ error: "Failed to create category." }, { status: 500 });
  }
}
