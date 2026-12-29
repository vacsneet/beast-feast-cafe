import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { withTransaction } from "@/lib/db";
import { requireSession } from "@/lib/auth";
import { getTodayIST } from "@/lib/dates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_UNITS = ["g", "ml", "pcs", "pack", "kg", "l"] as const;

const adjustSchema = z.object({
  ingredient_id: z.coerce.number().int().positive().optional(),
  item_name: z.string().trim().min(1).max(100).optional(),
  unit: z.enum(ALLOWED_UNITS).optional().default("pcs"),
  category: z.string().trim().max(60).optional().nullable(),
  movement_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  action: z.enum(["manual_add", "manual_remove", "wastage"]),
  qty: z.coerce.number().positive("Quantity must be greater than 0.").max(1000000),
  price: z.coerce.number().finite().min(0).max(99999999).optional().nullable(),
  note: z.string().trim().max(250).optional().nullable(),
  auto_link_recipes: z.boolean().optional().default(true),
  link_recipe_name: z.string().trim().max(120).optional().nullable(),
});

export async function POST(req: NextRequest) {
  const auth = await requireSession();
  if (auth.error) return auth.error;

  try {
    const body = await req.json();
    const parsed = adjustSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || "Invalid stock adjustment." },
        { status: 400 }
      );
    }

    const {
      ingredient_id,
      item_name,
      unit,
      action,
      qty,
      note,
      auto_link_recipes,
      link_recipe_name,
    } = parsed.data;
    if (!ingredient_id && !item_name) {
      return NextResponse.json(
        { error: "Please select or enter an item name." },
        { status: 400 }
      );
    }

    const category = parsed.data.category?.trim() || null;
    const movementDate = parsed.data.movement_date || getTodayIST();
    const changeQty = action === "manual_add" ? Math.abs(qty) : -Math.abs(qty);
    // Price is STRICTLY allowed only on additions, never on deductions or wastage
    const storedPrice =
      action === "manual_add" &&
      parsed.data.price !== null &&
      parsed.data.price !== undefined &&
      parsed.data.price > 0
        ? Number(parsed.data.price)
        : null;

    const result = await withTransaction(async (client) => {
      if (category) {
        await client.query(
          `INSERT INTO inventory_categories (name) VALUES ($1) ON CONFLICT (name) DO NOTHING`,
          [category]
        );
      }

      let targetRow: {
        id: number;
        name: string;
        unit: string;
        category: string | null;
        current_stock: number;
        reorder_level: number;
        updated_at: string;
      } | null = null;
      let createdNew = false;

      if (ingredient_id) {
        const updateRes = await client.query(
          `UPDATE inventory_master
           SET current_stock = current_stock + $1,
               category = COALESCE($2, category),
               updated_at = NOW()
           WHERE id = $3
           RETURNING
             id, name, unit, category,
             current_stock::float8 AS current_stock,
             reorder_level::float8 AS reorder_level,
             updated_at`,
          [changeQty, category, ingredient_id]
        );
        targetRow = updateRes.rows[0] || null;
      } else if (item_name) {
        const existingRes = await client.query(
          `SELECT id FROM inventory_master WHERE LOWER(name) = LOWER($1) LIMIT 1`,
          [item_name]
        );
        if (existingRes.rows[0]) {
          const updateRes = await client.query(
            `UPDATE inventory_master
             SET current_stock = current_stock + $1,
                 category = COALESCE($2, category),
                 updated_at = NOW()
             WHERE id = $3
             RETURNING
               id, name, unit, category,
               current_stock::float8 AS current_stock,
               reorder_level::float8 AS reorder_level,
               updated_at`,
            [changeQty, category, existingRes.rows[0].id]
          );
          targetRow = updateRes.rows[0];
        } else {
          const insertRes = await client.query(
            `INSERT INTO inventory_master (name, unit, category, current_stock, reorder_level)
             VALUES ($1, $2, $3, $4, 0)
             RETURNING
               id, name, unit, category,
               current_stock::float8 AS current_stock,
               reorder_level::float8 AS reorder_level,
               updated_at`,
            [item_name, unit, category, changeQty]
          );
          targetRow = insertRes.rows[0];
          createdNew = true;
        }
      }

      if (!targetRow) return null;

      await client.query(
        `INSERT INTO stock_movements (ingredient_id, movement_date, change_qty, price, reason, actor, note)
         VALUES ($1, $2::date, $3, $4, $5, $6, $7)`,
        [
          targetRow.id,
          movementDate,
          changeQty,
          storedPrice,
          action,
          auth.session.label,
          note || null,
        ]
      );

      // Backward integration: auto-link untracked recipe ingredients matching this item name
      let linkedRecipes: Array<{ source: string; external_item_name: string }> = [];
      if (auto_link_recipes) {
        const matchName = link_recipe_name?.trim() || targetRow.name;
        const linkRes = await client.query<{
          source: string;
          external_item_name: string;
        }>(
          `UPDATE recipes
           SET ingredient_id = $1,
               ingredient_name = $2,
               unit = $3
           WHERE ingredient_id IS NULL
             AND (LOWER(ingredient_name) = LOWER($4) OR LOWER(ingredient_name) = LOWER($5))
           RETURNING source, external_item_name`,
          [targetRow.id, targetRow.name, targetRow.unit, targetRow.name, matchName]
        );
        linkedRecipes = linkRes.rows;
      }

      return { item: targetRow, createdNew, linkedRecipes };
    });

    if (!result) {
      return NextResponse.json({ error: "Ingredient not found." }, { status: 404 });
    }

    return NextResponse.json({
      item: result.item,
      createdNew: result.createdNew,
      linkedRecipes: result.linkedRecipes,
      change_qty: changeQty,
      movement_date: movementDate,
      price: storedPrice,
    });
  } catch (err) {
    console.error("POST /api/inventory/adjust error:", err);
    return NextResponse.json({ error: "Failed to adjust stock." }, { status: 500 });
  }
}
