"use client";

import { useState, useEffect, useCallback } from "react";
import {
  ChefHat,
  Plus,
  Trash2,
  Loader2,
  Info,
  Pencil,
  Check,
  X,
  Link2,
  CheckCircle2,
  CircleDashed,
} from "lucide-react";
import { formatQty } from "@/lib/dates";
import type { InventoryItem, RecipeRow } from "@/lib/types";

interface RecipesViewProps {
  notify: (type: "success" | "error", text: string) => void;
}

const UNITS = ["pcs", "g", "ml", "pack", "kg", "l"] as const;

interface DraftIngredient {
  key: string;
  mode: "inventory" | "custom";
  ingredient_id: string;
  ingredient_name: string;
  unit: string;
  qty_per_unit: string;
}

function makeDraftRow(mode: "inventory" | "custom", firstInvId = ""): DraftIngredient {
  return {
    key: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    mode,
    ingredient_id: mode === "inventory" ? firstInvId : "",
    ingredient_name: "",
    unit: mode === "custom" ? "g" : "pcs",
    qty_per_unit: "1",
  };
}

export function RecipesView({ notify }: RecipesViewProps) {
  const [recipes, setRecipes] = useState<RecipeRow[]>([]);
  const [ingredients, setIngredients] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterSource, setFilterSource] = useState<"all" | "pos" | "zomato">("all");

  // Multi-ingredient Recipe Builder Form
  const [source, setSource] = useState<"pos" | "zomato">("pos");
  const [externalName, setExternalName] = useState("");
  const [drafts, setDrafts] = useState<DraftIngredient[]>([makeDraftRow("custom")]);
  const [saving, setSaving] = useState(false);

  // Inline edit existing recipe row
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editQty, setEditQty] = useState("");
  const [editUnit, setEditUnit] = useState("pcs");

  // Retroactive link untracked ingredient -> inventory item modal
  const [linkingRow, setLinkingRow] = useState<RecipeRow | null>(null);
  const [linkTargetInvId, setLinkTargetInvId] = useState("");
  const [linking, setLinking] = useState(false);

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
      }
    } catch {
      notify("error", "Could not load recipes.");
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const updateDraft = (key: string, patch: Partial<DraftIngredient>) => {
    setDrafts((prev) => prev.map((d) => (d.key === key ? { ...d, ...patch } : d)));
  };

  const removeDraft = (key: string) => {
    setDrafts((prev) => (prev.length > 1 ? prev.filter((d) => d.key !== key) : prev));
  };

  const addDraftRow = (mode: "inventory" | "custom") => {
    setDrafts((prev) => [
      ...prev,
      makeDraftRow(mode, ingredients[0] ? String(ingredients[0].id) : ""),
    ]);
  };

  const handleSaveBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    const itemName = externalName.trim();
    if (!itemName) {
      notify("error", "Enter the menu item name (exactly as in POS or Zomato).");
      return;
    }

    const payloadIngredients: Array<{
      ingredient_id?: number | null;
      ingredient_name?: string;
      unit?: string;
      qty_per_unit: number;
    }> = [];

    for (const d of drafts) {
      const qty = Number(d.qty_per_unit);
      if (!Number.isFinite(qty) || qty <= 0) {
        notify("error", "Every ingredient needs a quantity greater than 0.");
        return;
      }
      if (d.mode === "inventory" && d.ingredient_id) {
        payloadIngredients.push({
          ingredient_id: Number(d.ingredient_id),
          qty_per_unit: qty,
        });
      } else {
        const name = d.ingredient_name.trim();
        if (!name) {
          notify("error", "Fill in every ingredient name (or remove blank rows).");
          return;
        }
        payloadIngredients.push({
          ingredient_name: name,
          unit: d.unit || "g",
          qty_per_unit: qty,
        });
      }
    }

    setSaving(true);
    try {
      const res = await fetch("/api/recipes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source,
          external_item_name: itemName,
          ingredients: payloadIngredients,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save recipe.");
      notify(
        "success",
        `Saved ${payloadIngredients.length} ingredient(s) for "${itemName}".`
      );
      setExternalName("");
      setDrafts([makeDraftRow(ingredients.length > 0 ? "inventory" : "custom", ingredients[0] ? String(ingredients[0].id) : "")]);
      await loadAll();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  const prefillForAddMore = (grpSource: "pos" | "zomato", grpName: string) => {
    setSource(grpSource);
    setExternalName(grpName);
    setDrafts([makeDraftRow("custom")]);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const startEdit = (r: RecipeRow) => {
    setEditingId(r.id);
    setEditQty(String(r.qty_per_unit));
    setEditUnit(r.unit || "pcs");
  };

  const saveEdit = async (r: RecipeRow) => {
    const qty = Number(editQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      notify("error", "Quantity must be greater than 0.");
      return;
    }
    try {
      const res = await fetch(`/api/recipes/${r.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          qty_per_unit: qty,
          ...(r.in_inventory ? {} : { unit: editUnit }),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Update failed.");
      setEditingId(null);
      notify("success", `Updated ${r.ingredient_name}.`);
      await loadAll();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Update failed.");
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

  const openLinkModal = (row: RecipeRow) => {
    setLinkingRow(row);
    const exactMatch = ingredients.find(
      (i) => i.name.toLowerCase() === row.ingredient_name.toLowerCase()
    );
    setLinkTargetInvId(
      exactMatch ? String(exactMatch.id) : ingredients[0] ? String(ingredients[0].id) : ""
    );
  };

  const handleConfirmLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkingRow || !linkTargetInvId) return;
    setLinking(true);
    try {
      const res = await fetch("/api/recipes/link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          recipe_ingredient_name: linkingRow.ingredient_name,
          inventory_id: Number(linkTargetInvId),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to link ingredient.");
      notify(
        "success",
        `Linked "${linkingRow.ingredient_name}" across ${data.linkedCount} recipe(s).`
      );
      setLinkingRow(null);
      await loadAll();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Link failed.");
    } finally {
      setLinking(false);
    }
  };

  const visible = recipes.filter(
    (r) => filterSource === "all" || r.source === filterSource
  );

  const grouped = new Map<
    string,
    { source: "pos" | "zomato"; name: string; rows: RecipeRow[] }
  >();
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
          Build multi-ingredient recipes using items from Inventory <strong>or</strong>{" "}
          new ingredients you haven&apos;t stocked yet. Missing items are skipped gracefully
          during sales uploads while available items still deduct automatically.
        </p>
      </div>

      {/* Helpful rules callout */}
      <div className="flex items-start gap-2.5 rounded-xl border-l-4 border-brand bg-brand-soft/70 p-3.5 text-xs text-brand-dark">
        <Info className="h-4 w-4 shrink-0 text-brand mt-0.5" />
        <div className="space-y-1">
          <p>
            <strong>Untracked Ingredients Welcome:</strong> Add <em>Tomato (25 g)</em> or{" "}
            <em>Sauces (15 g)</em> even before adding them to Inventory. Later, when you
            add <em>Tomato</em> in Inventory, the app will recognize it and auto-link it
            to your recipes!
          </p>
          <p>
            <strong>Zomato Momos Averaging Rule:</strong> Use <strong>6.5 pcs/plate</strong>{" "}
            by default for Zomato momo items (editable anytime).
          </p>
        </div>
      </div>

      {/* Multi-Ingredient Recipe Builder Form */}
      <form onSubmit={handleSaveBatch} className="card p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold text-ink">
          <ChefHat className="h-4 w-4 text-brand" />
          Add / Build Recipe (Multiple Ingredients)
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          <div className="sm:col-span-3">
            <label className="field-label" htmlFor="rec-source">
              Sales Source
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
          <div className="sm:col-span-9">
            <label className="field-label" htmlFor="rec-name">
              Menu Item Name (exact match from POS / Zomato)
            </label>
            <input
              id="rec-name"
              type="text"
              placeholder="e.g., Burger, Veg Steam Momos, Cold Coffee"
              value={externalName}
              onChange={(e) => {
                const v = e.target.value;
                setExternalName(v);
                if (
                  source === "zomato" &&
                  v.toLowerCase().includes("momo") &&
                  drafts.length === 1 &&
                  drafts[0].qty_per_unit === "1"
                ) {
                  updateDraft(drafts[0].key, { qty_per_unit: "6.5" });
                }
              }}
              className="field-input"
              required
            />
          </div>
        </div>

        {/* Dynamic Ingredient Rows */}
        <div className="space-y-2.5">
          <div className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
            Ingredients per 1 unit sold
          </div>

          {drafts.map((d) => (
            <div
              key={d.key}
              className="grid grid-cols-1 gap-2 rounded-xl border border-line bg-canvas/50 p-3 sm:grid-cols-12 sm:items-end"
            >
              {/* Mode Toggle */}
              <div className="sm:col-span-3">
                <label className="mb-1 block text-[10px] font-bold uppercase text-ink-muted">
                  Pick from
                </label>
                <div className="grid grid-cols-2 gap-1 rounded-lg border border-line bg-surface p-0.5">
                  <button
                    type="button"
                    disabled={ingredients.length === 0}
                    onClick={() =>
                      updateDraft(d.key, {
                        mode: "inventory",
                        ingredient_id:
                          d.ingredient_id ||
                          (ingredients[0] ? String(ingredients[0].id) : ""),
                      })
                    }
                    className={`rounded-md py-1.5 text-[11px] font-bold transition-colors ${
                      d.mode === "inventory"
                        ? "bg-brand text-white"
                        : "text-ink-muted hover:bg-brand-soft disabled:opacity-40"
                    }`}
                  >
                    Inventory
                  </button>
                  <button
                    type="button"
                    onClick={() => updateDraft(d.key, { mode: "custom" })}
                    className={`rounded-md py-1.5 text-[11px] font-bold transition-colors ${
                      d.mode === "custom"
                        ? "bg-brand text-white"
                        : "text-ink-muted hover:bg-brand-soft"
                    }`}
                  >
                    New Item
                  </button>
                </div>
              </div>

              {/* Ingredient selector or free-text */}
              {d.mode === "inventory" ? (
                <div className="sm:col-span-5">
                  <label className="mb-1 block text-[10px] font-bold uppercase text-ink-muted">
                    Inventory Ingredient
                  </label>
                  <select
                    value={d.ingredient_id}
                    onChange={(e) => updateDraft(d.key, { ingredient_id: e.target.value })}
                    className="field-input py-2"
                    required
                  >
                    <option value="">Select ingredient…</option>
                    {ingredients.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} ({i.unit})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <>
                  <div className="sm:col-span-3">
                    <label className="mb-1 block text-[10px] font-bold uppercase text-ink-muted">
                      Ingredient Name
                    </label>
                    <input
                      type="text"
                      placeholder="e.g., Onion, Tomato, Mayo"
                      value={d.ingredient_name}
                      onChange={(e) =>
                        updateDraft(d.key, { ingredient_name: e.target.value })
                      }
                      className="field-input py-2"
                      required
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[10px] font-bold uppercase text-ink-muted">
                      Unit
                    </label>
                    <select
                      value={d.unit}
                      onChange={(e) => updateDraft(d.key, { unit: e.target.value })}
                      className="field-input py-2"
                    >
                      {UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}

              {/* Qty per unit */}
              <div className="sm:col-span-3 flex items-end gap-2">
                <div className="flex-1">
                  <label className="mb-1 block text-[10px] font-bold uppercase text-ink-muted">
                    Qty / unit
                    {d.mode === "inventory" && d.ingredient_id
                      ? ` (${
                          ingredients.find((i) => String(i.id) === d.ingredient_id)?.unit ||
                          ""
                        })`
                      : ` (${d.unit})`}
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={d.qty_per_unit}
                    onChange={(e) => updateDraft(d.key, { qty_per_unit: e.target.value })}
                    className="field-input py-2"
                    required
                  />
                </div>
                {drafts.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeDraft(d.key)}
                    className="mb-1 rounded-lg border border-line bg-surface p-2 text-ink-muted hover:bg-alert/10 hover:text-alert"
                    aria-label="Remove row"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          ))}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap gap-2">
              {ingredients.length > 0 && (
                <button
                  type="button"
                  onClick={() => addDraftRow("inventory")}
                  className="btn-secondary py-2 px-3 text-xs"
                >
                  <Plus className="h-3.5 w-3.5 text-brand" />
                  Add from Inventory
                </button>
              )}
              <button
                type="button"
                onClick={() => addDraftRow("custom")}
                className="btn-secondary py-2 px-3 text-xs"
              >
                <Plus className="h-3.5 w-3.5 text-brand" />
                Add New Ingredient
              </button>
            </div>

            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Check className="h-4 w-4" />
              )}
              Save Recipe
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
          <p className="text-sm font-semibold text-ink">No recipes added yet</p>
          <p className="mt-1 text-xs text-ink-muted">
            Use the builder above to add a menu item like <strong>Burger</strong> with
            multiple ingredients (even ones not in Inventory yet).
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {Array.from(grouped.values()).map((g) => {
            const untrackedCount = g.rows.filter((r) => !r.in_inventory).length;
            return (
              <div
                key={`${g.source}:${g.name}`}
                className="card p-4 flex flex-col justify-between gap-3"
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold text-ink">{g.name}</h3>
                      <p className="text-[11px] text-ink-muted">
                        {g.rows.length} ingredient{g.rows.length === 1 ? "" : "s"}
                        {untrackedCount > 0
                          ? ` • ${untrackedCount} not in inventory yet (skipped on deduction)`
                          : " • All tracked"}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-full bg-brand-soft px-2.5 py-0.5 text-[10px] font-bold uppercase text-brand">
                      {g.source}
                    </span>
                  </div>

                  <ul className="divide-y divide-line">
                    {g.rows.map((r) => {
                      const isEditing = editingId === r.id;
                      return (
                        <li
                          key={r.id}
                          className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            {r.in_inventory ? (
                              <CheckCircle2
                                className="h-3.5 w-3.5 shrink-0 text-positive"
                                aria-label="Tracked in inventory"
                              />
                            ) : (
                              <CircleDashed
                                className="h-3.5 w-3.5 shrink-0 text-brand-light"
                                aria-label="Not in inventory yet"
                              />
                            )}
                            <span className="truncate font-semibold text-ink">
                              {r.ingredient_name}
                            </span>
                            {!r.in_inventory && (
                              <span className="shrink-0 rounded-full bg-brand-soft px-1.5 py-0.5 text-[10px] font-semibold text-brand-light">
                                Untracked
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            {isEditing ? (
                              <>
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0.01"
                                  value={editQty}
                                  onChange={(e) => setEditQty(e.target.value)}
                                  className="field-input w-20 py-1 px-2 text-xs text-right"
                                />
                                {!r.in_inventory ? (
                                  <select
                                    value={editUnit}
                                    onChange={(e) => setEditUnit(e.target.value)}
                                    className="field-input w-16 py-1 px-1 text-xs"
                                  >
                                    {UNITS.map((u) => (
                                      <option key={u} value={u}>
                                        {u}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <span className="text-ink-muted">{r.unit}</span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => void saveEdit(r)}
                                  className="rounded bg-positive p-1 text-white"
                                  aria-label="Save"
                                >
                                  <Check className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingId(null)}
                                  className="rounded border border-line p-1 text-ink-muted"
                                  aria-label="Cancel"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              </>
                            ) : (
                              <>
                                <span className="font-bold text-brand-dark">
                                  {formatQty(r.qty_per_unit)} {r.unit}
                                </span>
                                {!r.in_inventory && ingredients.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => openLinkModal(r)}
                                    title="Link to existing inventory item"
                                    className="inline-flex items-center gap-0.5 rounded bg-brand-soft px-1.5 py-0.5 text-[10px] font-bold text-brand hover:bg-brand hover:text-white"
                                  >
                                    <Link2 className="h-3 w-3" />
                                    Link
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => startEdit(r)}
                                  className="rounded p-1 text-ink-muted hover:bg-brand-soft hover:text-brand"
                                  aria-label="Edit quantity"
                                >
                                  <Pencil className="h-3 w-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleDelete(r.id)}
                                  className="rounded p-1 text-ink-muted hover:bg-alert/10 hover:text-alert"
                                  aria-label="Remove ingredient"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                <div className="border-t border-line pt-2.5 flex justify-end">
                  <button
                    type="button"
                    onClick={() => prefillForAddMore(g.source, g.name)}
                    className="inline-flex items-center gap-1 rounded-lg bg-brand-soft px-2.5 py-1.5 text-xs font-bold text-brand hover:bg-brand hover:text-white transition-colors"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add more ingredients
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Retroactive Link Modal */}
      {linkingRow && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-brand-dark/40 p-4 backdrop-blur-[1px]">
          <form onSubmit={handleConfirmLink} className="card w-full max-w-md p-5 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-lg font-extrabold text-brand-dark">
                  Link to Inventory Item
                </h3>
                <p className="text-xs text-ink-muted">
                  Connect <strong>{linkingRow.ingredient_name}</strong> to an existing
                  inventory item across all recipes where it appears.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLinkingRow(null)}
                className="rounded-lg p-1 text-ink-muted hover:bg-canvas"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div>
              <label className="field-label" htmlFor="lnk-inv">
                Select Inventory Item
              </label>
              <select
                id="lnk-inv"
                value={linkTargetInvId}
                onChange={(e) => setLinkTargetInvId(e.target.value)}
                className="field-input"
                required
              >
                {ingredients.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name} ({i.unit})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setLinkingRow(null)}
                className="btn-secondary flex-1"
              >
                Cancel
              </button>
              <button type="submit" disabled={linking} className="btn-primary flex-1">
                {linking && <Loader2 className="h-4 w-4 animate-spin" />}
                Link Ingredient
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
