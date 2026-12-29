import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { query, withTransaction } from "@/lib/db";
import { requireOwner } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_UNITS = ["g", "ml", "pcs", "pack", "kg", "l"] as const;

const singleIngredientSchema = z.object({
  ingredient_id: z.coerce.number().int().positive().optional().nullable(),
  ingredient_name: z.string().trim().min(1).max(120).optional(),
  unit: z.enum(ALLOWED_UNITS).optional().default("pcs"),
  qty_per_unit: z.coerce.number().positive("Quantity must be greater than 0.").max(100000),
});

const singleRecipeSchema = singleIngredientSchema.extend({
  source: z.enum(["pos", "zomato"]),
  external_item_name: z.string().trim().min(1, "Menu item name is required.").max(160),
});

const batchRecipeSchema = z.object({
  source: z.enum(["pos", "zomato"]),
  external_item_name: z.string().trim().min(1, "Menu item name is required.").max(160),
  ingredients: z.array(singleIngredientSchema).min(1, "Add at least one ingredient."),
});

export async function GET(req: NextRequest) {
  const auth = await requireOwner();
  if (auth.error) return auth.error;

  try {
    const { searchParams } = new URL(req.url);
    const source = searchParams.get("source");

    const where = source === "pos" || source === "zomato" ? "WHERE r.source = $1" : "";
    const params = source === "pos" || source === "zomato" ? [source] : [];

    const res = await query(
      `SELECT
         r.id,
         r.source,
         r.external_item_name,
         r.ingredient_id,
         COALESCE(i.name, r.ingredient_name, 'Unnamed') AS ingredient_name,
         COALESCE(i.unit, r.unit, 'pcs') AS unit,
         r.qty_per_unit::float8 AS qty_per_unit,
         (r.ingredient_id IS NOT NULL AND i.id IS NOT NULL) AS in_inventory
       FROM recipes r
       LEFT JOIN inventory_master i ON i.id = r.ingredient_id
       ${where}
       ORDER BY r.source ASC, r.external_item_name ASC, ingredient_name ASC`,
      params
    );

    return NextResponse.json({ recipes: res.rows });
  } catch (err) {
    console.error("GET /api/recipes error:", err);
    return NextResponse.json({ error: "Failed to load recipes." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const auth = await requireOwner();
  if (auth.error) return auth.error;

  try {
    const body = await req.json();

    // Support both batch multi-ingredient save AND single-ingredient upsert
    const isBatch = Array.isArray(body?.ingredients);
    let source: "pos" | "zomato";
    let externalItemName: string;
    let items: Array<z.infer<typeof singleIngredientSchema>>;

    if (isBatch) {
      const parsed = batchRecipeSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message || "Invalid recipe." },
          { status: 400 }
        );
      }
      source = parsed.data.source;
      externalItemName = parsed.data.external_item_name;
      items = parsed.data.ingredients;
    } else {
      const parsed = singleRecipeSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: parsed.error.issues[0]?.message || "Invalid recipe ingredient." },
          { status: 400 }
        );
      }
      source = parsed.data.source;
      externalItemName = parsed.data.external_item_name;
      items = [parsed.data];
    }

    const saved = await withTransaction(async (client) => {
      const rows = [];
      for (const item of items) {
        let resolvedId: number | null = item.ingredient_id ?? null;
        let resolvedName: string = item.ingredient_name?.trim() || "";
        let resolvedUnit: string = item.unit || "pcs";

        if (resolvedId) {
          const invRes = await client.query<{ id: number; name: string; unit: string }>(
            `SELECT id, name, unit FROM inventory_master WHERE id = $1 LIMIT 1`,
            [resolvedId]
          );
          if (invRes.rows[0]) {
            resolvedName = invRes.rows[0].name;
            resolvedUnit = invRes.rows[0].unit;
          } else {
            resolvedId = null;
          }
        }

        if (!resolvedName) {
          throw new Error("Each recipe line needs an ingredient selected or named.");
        }

        // Auto-link if an inventory item with this exact name (case-insensitive) already exists!
        if (!resolvedId) {
          const matchRes = await client.query<{ id: number; name: string; unit: string }>(
            `SELECT id, name, unit FROM inventory_master WHERE LOWER(name) = LOWER($1) LIMIT 1`,
            [resolvedName]
          );
          if (matchRes.rows[0]) {
            resolvedId = matchRes.rows[0].id;
            resolvedName = matchRes.rows[0].name;
            resolvedUnit = matchRes.rows[0].unit;
          }
        }

        // Upsert by (source, LOWER(external_item_name), LOWER(ingredient_name))
        const existingRes = await client.query<{ id: number }>(
          `SELECT id FROM recipes
           WHERE source = $1
             AND LOWER(external_item_name) = LOWER($2)
             AND LOWER(COALESCE(ingredient_name, '')) = LOWER($3)
           LIMIT 1`,
          [source, externalItemName, resolvedName]
        );

        let row;
        if (existingRes.rows[0]) {
          const upd = await client.query(
            `UPDATE recipes
             SET external_item_name = $1,
                 ingredient_id = $2,
                 ingredient_name = $3,
                 unit = $4,
                 qty_per_unit = $5
             WHERE id = $6
             RETURNING id, source, external_item_name, ingredient_id, ingredient_name, unit, qty_per_unit::float8 AS qty_per_unit`,
            [externalItemName, resolvedId, resolvedName, resolvedUnit, item.qty_per_unit, existingRes.rows[0].id]
          );
          row = upd.rows[0];
        } else {
          const ins = await client.query(
            `INSERT INTO recipes (source, external_item_name, ingredient_id, ingredient_name, unit, qty_per_unit)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING id, source, external_item_name, ingredient_id, ingredient_name, unit, qty_per_unit::float8 AS qty_per_unit`,
            [source, externalItemName, resolvedId, resolvedName, resolvedUnit, item.qty_per_unit]
          );
          row = ins.rows[0];
        }
        rows.push({ ...row, in_inventory: resolvedId !== null });
      }
      return rows;
    });

    return NextResponse.json(
      isBatch ? { recipes: saved } : { recipe: saved[0] },
      { status: 201 }
    );
  } catch (err) {
    console.error("POST /api/recipes error:", err);
    const msg = err instanceof Error ? err.message : "Failed to save recipe.";
    return NextResponse.json({ error: msg }, { status: 400 });
  }
}
