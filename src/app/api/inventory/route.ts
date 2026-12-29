import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query } from "@/lib/db";
import { requireOwner, requireSession } from "@/lib/auth";
import { getTodayIST } from "@/lib/dates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_UNITS = ["g", "ml", "pcs", "pack", "kg", "l"] as const;

const createIngredientSchema = z.object({
  name: z.string().trim().min(1, "Ingredient name is required.").max(100),
  unit: z.enum(ALLOWED_UNITS).default("pcs"),
  category: z.string().trim().max(60).optional().nullable(),
  current_stock: z.coerce.number().finite().default(0),
  reorder_level: z.coerce.number().finite().min(0).default(0),
  price: z.coerce.number().finite().min(0).optional().nullable(),
  movement_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export async function GET() {
  const auth = await requireSession();
  if (auth.error) return auth.error;

  try {
    const [itemsRes, catRes] = await Promise.all([
      query(
        `SELECT
           id,
           name,
           unit,
           category,
           current_stock::float8 AS current_stock,
           reorder_level::float8 AS reorder_level,
           updated_at
         FROM inventory_master
         ORDER BY name ASC`
      ),
      query(`SELECT id, name FROM inventory_categories ORDER BY name ASC`),
    ]);

    return NextResponse.json({
      items: itemsRes.rows,
      categories: catRes.rows,
      isOwner: auth.session.role === "owner",
    });
  } catch (err) {
    console.error("GET /api/inventory error:", err);
    return NextResponse.json({ error: "Failed to load inventory." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireOwner();
  if (auth.error) return auth.error;

  try {
    const body = await req.json();
    const parsed = createIngredientSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid ingredient." },
        { status: 400 }
      );
    }

    const { name, unit, current_stock, reorder_level, price } = parsed.data;
    const category = parsed.data.category?.trim() || null;
    const moveDate = parsed.data.movement_date || getTodayIST();

    if (category) {
      await query(
        `INSERT INTO inventory_categories (name) VALUES ($1) ON CONFLICT (name) DO NOTHING`,
        [category]
      );
    }

    const res = await query(
      `INSERT INTO inventory_master (name, unit, category, current_stock, reorder_level)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (name) DO NOTHING
       RETURNING
         id,
         name,
         unit,
         category,
         current_stock::float8 AS current_stock,
         reorder_level::float8 AS reorder_level,
         updated_at`,
      [name, unit, category, current_stock, reorder_level]
    );

    if (res.rowCount === 0) {
      return NextResponse.json(
        { error: "An ingredient with this name already exists." },
        { status: 409 }
      );
    }

    const item = res.rows[0];
    if (current_stock !== 0) {
      await query(
        `INSERT INTO stock_movements (ingredient_id, movement_date, change_qty, price, reason, actor, note)
         VALUES ($1, $2::date, $3, $4, 'manual_add', $5, 'Opening stock')`,
        [
          item.id,
          moveDate,
          current_stock,
          price && price > 0 ? price : null,
          auth.session.label,
        ]
      );
    }

    // Backward integration: auto-link matching untracked recipe rows
    const linkRes = await query<{ source: string; external_item_name: string }>(
      `UPDATE recipes
       SET ingredient_id = $1, ingredient_name = $2, unit = $3
       WHERE ingredient_id IS NULL AND LOWER(ingredient_name) = LOWER($2)
       RETURNING source, external_item_name`,
      [item.id, item.name, item.unit]
    );

    return NextResponse.json(
      { item, linkedRecipes: linkRes.rows },
      { status: 201 }
    );
  } catch (err) {
    console.error("POST /api/inventory error:", err);
    return NextResponse.json({ error: "Failed to create ingredient." }, { status: 500 });
  }
}
