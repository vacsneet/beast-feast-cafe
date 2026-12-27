"use client";

import { useState, useEffect, useCallback } from "react";
import { ChefHat, Plus, Trash2, Loader2, Info } from "lucide-react";
import { formatQty } from "@/lib/dates";
import type { InventoryItem, RecipeRow } from "@/lib/types";

interface RecipesViewProps {
  notify: (type: "success" | "error", text: string) => void;
}

export function RecipesView({ notify }: RecipesViewProps) {
  const [recipes, setRecipes] = useState<RecipeRow[]>([]);
  const [ingredients, setIngredients] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterSource, setFilterSource] = useState<"all" | "pos" | "zomato">("all");

  // Form
  const [source, setSource] = useState<"pos" | "zomato">("pos");
  const [externalName, setExternalName] = useState("");
  const [ingredientId, setIngredientId] = useState("");
  const [qtyPerUnit, setQtyPerUnit] = useState("1");
  const [saving, setSaving] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [rRes, iRes] = await Promise.all([
        fetch("/api/recipes"),
        fetch("/api/inventory"),
      ]);
      const rData = await rRes.json();
      const iData = await iRes.json();
      if (rRes.ok) setRecipes(rData.recipes || []);
      if (iRes.ok) {
        const list: InventoryItem[] = iData.items || [];
        setIngredients(list);
        if (!ingredientId && list[0]) setIngredientId(String(list[0].id));
      }
    } catch {
      notify("error", "Could not load recipes.");
    } finally {
      setLoading(false);
    }
  }, [ingredientId, notify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!externalName.trim() || !ingredientId) {
      notify("error", "Fill in the menu item name and select an ingredient.");
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/recipes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source,
          external_item_name: externalName.trim(),
          ingredient_id: Number(ingredientId),
          qty_per_unit: Number(qtyPerUnit),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save recipe.");
      notify("success", `Saved mapping for "${externalName.trim()}".`);
      await loadAll();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: number) => {
    try {
      const res = await fetch(`/api/recipes/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Delete failed.");
      notify("success", "Recipe ingredient removed.");
      await loadAll();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Delete failed.");
    }
  };

  const visible = recipes.filter(
    (r) => filterSource === "all" || r.source === filterSource
  );

  // Group by (source, external_item_name)
  const grouped = new Map<string, { source: "pos" | "zomato"; name: string; rows: RecipeRow[] }>();
  for (const r of visible) {
    const key = `${r.source}::${r.external_item_name.toLowerCase()}`;
    const existing = grouped.get(key);
    if (existing) existing.rows.push(r);
    else grouped.set(key, { source: r.source, name: r.external_item_name, rows: [r] });
  }

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-extrabold text-brand-dark">
          Recipe Manager (BOM)
        </h2>
        <p className="text-sm text-ink-muted">
          Map POS &amp; Zomato item names to raw ingredients. Auto-deduction happens only
          when a recipe exists here and a sales report is uploaded; otherwise manual
          Add / Remove in Inventory handles stock on its own.
        </p>
      </div>

      {/* Momos averaging rule callout */}
      <div className="flex items-start gap-2.5 rounded-xl border-l-4 border-brand bg-brand-soft/70 p-3.5 text-xs text-brand-dark">
        <Info className="h-4 w-4 shrink-0 text-brand mt-0.5" />
        <p>
          <strong>Zomato Momos Averaging Rule:</strong> Because Zomato omits half (5 pc) vs
          full (8 pc) plate sizes, map Zomato momo items to{" "}
          <strong>6.5 pcs/plate</strong> by default (you can adjust this anytime).
        </p>
      </div>

      {/* Add Recipe Mapping Form */}
      <form onSubmit={handleSave} className="card p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-ink">
          <ChefHat className="h-4 w-4 text-brand" />
          Add or Update Recipe Ingredient
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="sm:col-span-2">
            <label className="field-label" htmlFor="rec-source">
              Source
            </label>
            <select
              id="rec-source"
              value={source}
              onChange={(e) => setSource(e.target.value as "pos" | "zomato")}
              className="field-input"
            >
              <option value="pos">POS</option>
              <option value="zomato">Zomato</option>
            </select>
          </div>
          <div className="sm:col-span-4">
            <label className="field-label" htmlFor="rec-name">
              Exact Item Name (from report)
            </label>
            <input
              id="rec-name"
              type="text"
              placeholder="e.g., Veg Steam Momos"
              value={externalName}
              onChange={(e) => {
                const v = e.target.value;
                setExternalName(v);
                if (source === "zomato" && v.toLowerCase().includes("momo")) {
                  setQtyPerUnit("6.5");
                }
              }}
              className="field-input"
              required
            />
          </div>
          <div className="sm:col-span-3">
            <label className="field-label" htmlFor="rec-ing">
              Ingredient
            </label>
            <select
              id="rec-ing"
              value={ingredientId}
              onChange={(e) => setIngredientId(e.target.value)}
              className="field-input"
              required
            >
              {ingredients.length === 0 ? (
                <option value="">No ingredients yet</option>
              ) : (
                ingredients.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name} ({i.unit})
                  </option>
                ))
              )}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label className="field-label" htmlFor="rec-qty">
              Qty / unit
            </label>
            <input
              id="rec-qty"
              type="number"
              step="0.01"
              min="0.01"
              value={qtyPerUnit}
              onChange={(e) => setQtyPerUnit(e.target.value)}
              className="field-input"
              required
            />
          </div>
          <div className="flex items-end sm:col-span-1">
            <button
              type="submit"
              disabled={saving || ingredients.length === 0}
              className="btn-primary h-[46px] w-full px-3"
              aria-label="Add recipe mapping"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </form>

      {/* Filter pills */}
      <div className="flex gap-2">
        {(["all", "pos", "zomato"] as const).map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setFilterSource(s)}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-bold uppercase ${
              filterSource === s
                ? "bg-brand text-white"
                : "border border-line bg-surface text-ink-muted hover:bg-brand-soft"
            }`}
          >
            {s}
          </button>
        ))}
      </div>

      {/* Grouped Recipe Cards */}
      {loading ? (
        <div className="card flex items-center justify-center gap-2 py-12 text-sm text-ink-muted">
          <Loader2 className="h-4 w-4 animate-spin text-brand" />
          Loading recipes…
        </div>
      ) : grouped.size === 0 ? (
        <div className="card py-12 text-center px-4">
          <p className="text-sm font-semibold text-ink">No recipes mapped yet</p>
          <p className="mt-1 text-xs text-ink-muted">
            Add mappings above or upload a sales report and use 1-click recipe linking.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {Array.from(grouped.values()).map((g) => (
            <div key={`${g.source}:${g.name}`} className="card p-4 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-sm font-bold text-ink">{g.name}</h3>
                <span className="shrink-0 rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-bold uppercase text-brand">
                  {g.source}
                </span>
              </div>
              <ul className="divide-y divide-line">
                {g.rows.map((r) => (
                  <li
                    key={r.id}
                    className="flex items-center justify-between py-1.5 text-xs"
                  >
                    <span className="font-medium text-ink-muted">{r.ingredient_name}</span>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-brand-dark">
                        {formatQty(r.qty_per_unit)} {r.unit}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleDelete(r.id)}
                        className="rounded p-1 text-ink-muted hover:bg-alert/10 hover:text-alert"
                        aria-label="Remove ingredient from recipe"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
