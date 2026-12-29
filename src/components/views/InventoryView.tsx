"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import {
  Package,
  Plus,
  Minus,
  Trash2,
  AlertTriangle,
  Search,
  Pencil,
  Loader2,
  History,
  X,
  Tag,
  ArrowDownCircle,
  ArrowUpCircle,
  Link2,
} from "lucide-react";
import { formatDateShort, formatINR, formatQty, getTodayIST } from "@/lib/dates";
import type {
  InventoryCategory,
  InventoryItem,
  InventorySuggestion,
  StockMovement,
  UserRole,
} from "@/lib/types";

interface InventoryViewProps {
  role: UserRole;
  notify: (type: "success" | "error", text: string) => void;
}

const UNITS = ["g", "ml", "pcs", "pack", "kg", "l"] as const;

const REASON_LABELS: Record<string, string> = {
  manual_add: "Add Stock",
  manual_remove: "Remove",
  wastage: "Wastage",
  pos_sale: "POS Sale",
  zomato_sale: "Zomato Sale",
};

export function InventoryView({ role, notify }: InventoryViewProps) {
  const isOwner = role === "owner";
  const today = getTodayIST();

  const [tab, setTab] = useState<"stock" | "audit">("stock");
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [categories, setCategories] = useState<InventoryCategory[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [searchQ, setSearchQ] = useState("");
  const [activeCategory, setActiveCategory] = useState<string>("all");

  // Prominent Manual Add / Remove / Wastage Entry Form (Staff + Owner)
  const [entryAction, setEntryAction] = useState<"manual_add" | "manual_remove" | "wastage">(
    "manual_add"
  );
  const [entryDate, setEntryDate] = useState(today);
  const [entryName, setEntryName] = useState("");
  const [selectedItem, setSelectedItem] = useState<InventorySuggestion | null>(null);
  const [entryQty, setEntryQty] = useState("");
  const [entryUnit, setEntryUnit] = useState<string>("pcs");
  const [entryCategory, setEntryCategory] = useState("");
  const [entryPrice, setEntryPrice] = useState("");
  const [entryNote, setEntryNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Inline create category state
  const [showNewCatInput, setShowNewCatInput] = useState(false);
  const [newCatName, setNewCatName] = useState("");
  const [addingCat, setAddingCat] = useState(false);

  // Autocomplete state
  const [suggestions, setSuggestions] = useState<InventorySuggestion[]>([]);
  const [showSuggest, setShowSuggest] = useState(false);
  const [autoLinkRecipes, setAutoLinkRecipes] = useState(true);
  const [matchedRecipeHint, setMatchedRecipeHint] = useState<{
    name: string;
    unit: string;
    usedIn: string[];
  } | null>(null);
  const suggestRef = useRef<HTMLDivElement>(null);

  // Owner create/edit master ingredient modal
  const [showItemModal, setShowItemModal] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [formName, setFormName] = useState("");
  const [formUnit, setFormUnit] = useState<string>("pcs");
  const [formCategory, setFormCategory] = useState("");
  const [formOpening, setFormOpening] = useState("0");
  const [formReorder, setFormReorder] = useState("0");
  const [savingItem, setSavingItem] = useState(false);

  const loadInventory = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/inventory");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load inventory.");
      setItems(data.items || []);
      setCategories(data.categories || []);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Load failed.");
    } finally {
      setLoading(false);
    }
  }, [notify]);

  const loadMovements = useCallback(async () => {
    if (!isOwner) return;
    try {
      const res = await fetch("/api/inventory/movements");
      const data = await res.json();
      if (res.ok) setMovements(data.movements || []);
    } catch {
      // silent
    }
  }, [isOwner]);

  useEffect(() => {
    void loadInventory();
  }, [loadInventory]);

  useEffect(() => {
    if (tab === "audit" && isOwner) {
      void loadMovements();
    }
  }, [tab, isOwner, loadMovements]);

  // Live autocomplete query
  useEffect(() => {
    if (!showSuggest) return;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/inventory/suggest?q=${encodeURIComponent(entryName.trim())}`
        );
        if (!res.ok) return;
        const data = await res.json();
        setSuggestions(data.suggestions || []);
      } catch {
        // silent
      }
    }, 120);
    return () => clearTimeout(timer);
  }, [entryName, showSuggest]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (suggestRef.current && !suggestRef.current.contains(e.target as Node)) {
        setShowSuggest(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const handleSelectSuggestion = (s: InventorySuggestion) => {
    if (s.source_kind === "recipe_untracked") {
      setSelectedItem(null);
      setEntryName(s.name);
      setEntryUnit(s.unit || "g");
      setEntryCategory("");
      setMatchedRecipeHint({
        name: s.name,
        unit: s.unit || "g",
        usedIn: s.used_in_recipes || [],
      });
      setAutoLinkRecipes(true);
    } else {
      setSelectedItem(s);
      setEntryName(s.name);
      setEntryUnit(s.unit);
      setEntryCategory(s.category || "");
      setMatchedRecipeHint(null);
    }
    setShowSuggest(false);
  };

  const handleCreateCategory = async () => {
    const trimmed = newCatName.trim();
    if (!trimmed) {
      notify("error", "Enter a category name.");
      return;
    }
    setAddingCat(true);
    try {
      const res = await fetch("/api/inventory/categories", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to add category.");
      const created: InventoryCategory = data.category;
      setCategories((prev) =>
        prev.some((c) => c.name.toLowerCase() === created.name.toLowerCase())
          ? prev
          : [...prev, created].sort((a, b) => a.name.localeCompare(b.name))
      );
      setEntryCategory(created.name);
      setNewCatName("");
      setShowNewCatInput(false);
      notify("success", `Category "${created.name}" ready.`);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Could not create category.");
    } finally {
      setAddingCat(false);
    }
  };

  const handleEntrySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = entryName.trim();
    const qty = Number(entryQty);
    if (!trimmed) {
      notify("error", "Please enter or select an item name.");
      return;
    }
    if (!Number.isFinite(qty) || qty <= 0) {
      notify("error", "Please enter a quantity greater than 0.");
      return;
    }

    const parsedPrice =
      entryAction === "manual_add" && entryPrice.trim() !== ""
        ? Number(entryPrice)
        : null;
    if (parsedPrice !== null && (!Number.isFinite(parsedPrice) || parsedPrice < 0)) {
      notify("error", "Please enter a valid price.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/inventory/adjust", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ingredient_id:
            selectedItem &&
            selectedItem.id !== null &&
            selectedItem.name.toLowerCase() === trimmed.toLowerCase()
              ? selectedItem.id
              : undefined,
          item_name: trimmed,
          unit: entryUnit,
          category: entryCategory.trim() || null,
          movement_date: entryDate,
          action: entryAction,
          qty,
          // Never send price on deductions or wastage
          price: entryAction === "manual_add" ? parsedPrice : null,
          note: entryNote.trim() || null,
          auto_link_recipes: autoLinkRecipes,
          link_recipe_name: matchedRecipeHint?.name || trimmed,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Stock update failed.");

      const priceMsg =
        entryAction === "manual_add" && data.price ? ` (${formatINR(data.price)})` : "";
      const linkedMsg =
        Array.isArray(data.linkedRecipes) && data.linkedRecipes.length > 0
          ? ` — Linked to ${data.linkedRecipes.length} recipe(s)!`
          : "";
      notify(
        "success",
        `${REASON_LABELS[entryAction]}: ${data.item.name} ${formatQty(qty)} ${data.item.unit}${priceMsg}${linkedMsg}`
      );

      setEntryName("");
      setSelectedItem(null);
      setMatchedRecipeHint(null);
      setAutoLinkRecipes(true);
      setEntryQty("");
      setEntryPrice("");
      setEntryNote("");
      setEntryDate(today);
      await loadInventory();
      if (tab === "audit") await loadMovements();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Could not update stock.");
    } finally {
      setSubmitting(false);
    }
  };

  const quickFillForCard = (
    item: InventoryItem,
    action: "manual_add" | "manual_remove" | "wastage"
  ) => {
    setTab("stock");
    setEntryAction(action);
    setSelectedItem({
      id: item.id,
      name: item.name,
      unit: item.unit,
      category: item.category,
      current_stock: item.current_stock,
      last_price: null,
      source_kind: "inventory",
    });
    setMatchedRecipeHint(null);
    setEntryName(item.name);
    setEntryUnit(item.unit);
    setEntryCategory(item.category || "");
    setEntryQty("");
    setEntryPrice("");
    setEntryDate(today);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const openCreateModal = () => {
    setEditingItem(null);
    setFormName("");
    setFormUnit("pcs");
    setFormCategory("");
    setFormOpening("0");
    setFormReorder("0");
    setShowItemModal(true);
  };

  const openEditModal = (item: InventoryItem) => {
    setEditingItem(item);
    setFormName(item.name);
    setFormUnit(item.unit);
    setFormCategory(item.category || "");
    setFormOpening(String(item.current_stock));
    setFormReorder(String(item.reorder_level));
    setShowItemModal(true);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingItem(true);
    try {
      if (editingItem) {
        const res = await fetch(`/api/inventory/${editingItem.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: formName.trim(),
            unit: formUnit,
            category: formCategory.trim() || null,
            reorder_level: Number(formReorder) || 0,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Update failed.");
        notify("success", `Updated ${formName.trim()}.`);
      } else {
        const res = await fetch("/api/inventory", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: formName.trim(),
            unit: formUnit,
            category: formCategory.trim() || null,
            current_stock: Number(formOpening) || 0,
            reorder_level: Number(formReorder) || 0,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Create failed.");
        notify("success", `Added ${formName.trim()} to inventory.`);
      }
      setShowItemModal(false);
      await loadInventory();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSavingItem(false);
    }
  };

  const handleDeleteItem = async (item: InventoryItem) => {
    if (
      !window.confirm(
        `Delete "${item.name}"? This will also remove any recipe links and movement history for it.`
      )
    ) {
      return;
    }
    try {
      const res = await fetch(`/api/inventory/${item.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Delete failed.");
      notify("success", `Deleted ${item.name}.`);
      await loadInventory();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Delete failed.");
    }
  };

  // Category filter options
  const allCategoryNames = Array.from(
    new Set([
      ...categories.map((c) => c.name),
      ...items.map((i) => i.category).filter((c): c is string => !!c),
    ])
  ).sort((a, b) => a.localeCompare(b));

  const filtered = items.filter((it) => {
    const matchesSearch =
      it.name.toLowerCase().includes(searchQ.trim().toLowerCase()) ||
      (it.category || "").toLowerCase().includes(searchQ.trim().toLowerCase());
    const matchesCat =
      activeCategory === "all" ||
      (activeCategory === "__none__" ? !it.category : it.category === activeCategory);
    return matchesSearch && matchesCat;
  });

  const isAddMode = entryAction === "manual_add";
  const isExistingMatch =
    !!selectedItem &&
    selectedItem.name.trim().toLowerCase() === entryName.trim().toLowerCase();

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-brand-dark">
            Inventory &amp; Stock
          </h2>
          <p className="text-sm text-ink-muted">
            {isOwner
              ? "Manually add/remove stock with optional categories & prices, or auto-deduct via Recipes + Sales Upload."
              : "Add deliveries, remove used stock, or log wastage. Start typing an item name for quick suggestions."}
          </p>
        </div>
        {isOwner && (
          <button type="button" onClick={openCreateModal} className="btn-secondary text-xs">
            <Plus className="h-4 w-4 text-brand" />
            Manage / Reorder Setup
          </button>
        )}
      </div>

      {/* Prominent Manual Add / Remove / Wastage Form — BOTH Staff & Owner */}
      <form onSubmit={handleEntrySubmit} className="card p-4 sm:p-5 space-y-4">
        {/* Mode Switch */}
        <div className="grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => setEntryAction("manual_add")}
            className={`flex items-center justify-center gap-1.5 rounded-xl border-2 px-3 py-2.5 text-xs sm:text-sm font-bold transition-all ${
              entryAction === "manual_add"
                ? "border-positive bg-positive/10 text-positive"
                : "border-line bg-surface text-ink-muted hover:border-brand-light"
            }`}
          >
            <ArrowDownCircle className="h-4 w-4 shrink-0" />
            Add Stock
          </button>
          <button
            type="button"
            onClick={() => {
              setEntryAction("manual_remove");
              setEntryPrice("");
            }}
            className={`flex items-center justify-center gap-1.5 rounded-xl border-2 px-3 py-2.5 text-xs sm:text-sm font-bold transition-all ${
              entryAction === "manual_remove"
                ? "border-brand bg-brand-soft text-brand"
                : "border-line bg-surface text-ink-muted hover:border-brand-light"
            }`}
          >
            <ArrowUpCircle className="h-4 w-4 shrink-0" />
            Remove Stock
          </button>
          <button
            type="button"
            onClick={() => {
              setEntryAction("wastage");
              setEntryPrice("");
            }}
            className={`flex items-center justify-center gap-1.5 rounded-xl border-2 px-3 py-2.5 text-xs sm:text-sm font-bold transition-all ${
              entryAction === "wastage"
                ? "border-alert bg-alert/10 text-alert"
                : "border-line bg-surface text-ink-muted hover:border-brand-light"
            }`}
          >
            <AlertTriangle className="h-4 w-4 shrink-0" />
            Wastage
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          {/* Date */}
          <div className="sm:col-span-3">
            <label className="field-label" htmlFor="inv-date">
              Date
            </label>
            <input
              id="inv-date"
              type="date"
              value={entryDate}
              max={today}
              onChange={(e) => setEntryDate(e.target.value)}
              className="field-input"
              required
            />
          </div>

          {/* Item Name (Live Autocomplete) */}
          <div className="relative sm:col-span-5" ref={suggestRef}>
            <label className="field-label" htmlFor="inv-item-name">
              Item Name
            </label>
            <input
              id="inv-item-name"
              type="text"
              autoComplete="off"
              placeholder="Search or enter new item (e.g., Milk, Momos)…"
              value={entryName}
              onFocus={() => setShowSuggest(true)}
              onChange={(e) => {
                setEntryName(e.target.value);
                setSelectedItem(null);
                setMatchedRecipeHint(null);
                setShowSuggest(true);
              }}
              className="field-input"
              required
            />
            {isExistingMatch && selectedItem && (
              <p className="mt-1 text-xs font-medium text-brand-light">
                Current: {formatQty(selectedItem.current_stock)} {selectedItem.unit}
                {selectedItem.category ? ` • ${selectedItem.category}` : ""}
                {isAddMode && selectedItem.last_price !== null
                  ? ` • Last price: ${formatINR(selectedItem.last_price)}`
                  : ""}
              </p>
            )}
            {!isExistingMatch && matchedRecipeHint && (
              <div className="mt-1.5 rounded-lg border border-brand-light/40 bg-brand-soft/70 p-2 text-xs text-brand-dark">
                <div className="flex items-start gap-1.5 font-semibold">
                  <Link2 className="h-3.5 w-3.5 shrink-0 text-brand mt-0.5" />
                  <span>
                    Used in recipe{matchedRecipeHint.usedIn.length > 1 ? "s" : ""}:{" "}
                    <strong>{matchedRecipeHint.usedIn.join(", ")}</strong>
                  </span>
                </div>
                <label className="mt-1 inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium">
                  <input
                    type="checkbox"
                    checked={autoLinkRecipes}
                    onChange={(e) => setAutoLinkRecipes(e.target.checked)}
                    className="h-3.5 w-3.5 accent-brand"
                  />
                  Same ingredient? Automatically link to these recipes when saved
                </label>
              </div>
            )}
            {!isExistingMatch && !matchedRecipeHint && entryName.trim() && (
              <p className="mt-1 text-xs font-medium text-positive">
                New item — will be added to inventory (auto-links matching recipes)
              </p>
            )}

            {showSuggest && suggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-[68px] z-20 max-h-64 overflow-y-auto rounded-xl border border-line bg-surface shadow-lg">
                {suggestions.map((s, idx) => (
                  <button
                    key={s.id !== null ? `inv-${s.id}` : `rec-${s.name}-${idx}`}
                    type="button"
                    onClick={() => handleSelectSuggestion(s)}
                    className={`flex w-full items-center justify-between border-b border-line/60 px-3 py-2.5 text-left text-sm transition-colors last:border-b-0 ${
                      s.source_kind === "recipe_untracked"
                        ? "bg-brand-soft/40 hover:bg-brand-soft"
                        : "hover:bg-brand-soft"
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-semibold text-ink">
                        <span className="truncate">{s.name}</span>
                        {s.source_kind === "recipe_untracked" && (
                          <span className="shrink-0 inline-flex items-center gap-0.5 rounded-full bg-brand px-1.5 py-0.5 text-[10px] font-bold text-white">
                            <Link2 className="h-2.5 w-2.5" />
                            In Recipe
                          </span>
                        )}
                      </div>
                      {s.source_kind === "recipe_untracked" && s.used_in_recipes?.length ? (
                        <div className="text-[11px] font-medium text-brand-light truncate">
                          Used in: {s.used_in_recipes.join(", ")} — tap to link
                        </div>
                      ) : s.category ? (
                        <div className="text-[11px] text-ink-muted">{s.category}</div>
                      ) : null}
                    </div>
                    <div className="ml-2 shrink-0 text-right text-xs text-ink-muted">
                      {s.source_kind === "recipe_untracked" ? (
                        <div className="font-bold text-brand">{s.unit}</div>
                      ) : (
                        <>
                          <div className="font-bold text-brand-dark">
                            {formatQty(s.current_stock)} {s.unit}
                          </div>
                          {isAddMode && s.last_price !== null && (
                            <div className="text-[11px]">Last: {formatINR(s.last_price)}</div>
                          )}
                        </>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Quantity */}
          <div className="sm:col-span-2">
            <label className="field-label" htmlFor="inv-qty">
              {isAddMode ? "Qty to Add" : "Qty to Deduct"}
            </label>
            <input
              id="inv-qty"
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0.01"
              placeholder="0"
              value={entryQty}
              onChange={(e) => setEntryQty(e.target.value)}
              className="field-input"
              required
            />
          </div>

          {/* Unit */}
          <div className="sm:col-span-2">
            <label className="field-label" htmlFor="inv-unit">
              Unit
            </label>
            <select
              id="inv-unit"
              value={entryUnit}
              disabled={isExistingMatch}
              onChange={(e) => setEntryUnit(e.target.value)}
              className="field-input disabled:bg-canvas disabled:text-ink-muted"
            >
              {UNITS.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Second Row: Category (Optional), Price (Optional — ONLY for Add), Note */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          {/* Category (Optional) with inline create */}
          <div className={isAddMode ? "sm:col-span-4" : "sm:col-span-5"}>
            <div className="mb-1.5 flex items-center justify-between">
              <label
                className="text-xs font-semibold uppercase tracking-wide text-ink-muted"
                htmlFor="inv-category"
              >
                Category <span className="font-normal normal-case">(optional)</span>
              </label>
              <button
                type="button"
                onClick={() => setShowNewCatInput((v) => !v)}
                className="inline-flex items-center gap-0.5 text-xs font-bold text-brand hover:text-brand-dark"
              >
                <Plus className="h-3 w-3" />
                New Category
              </button>
            </div>
            <select
              id="inv-category"
              value={entryCategory}
              onChange={(e) => setEntryCategory(e.target.value)}
              className="field-input"
            >
              <option value="">No category</option>
              {allCategoryNames.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            {showNewCatInput && (
              <div className="mt-2 flex gap-2">
                <input
                  type="text"
                  placeholder="e.g., Dairy, Momos, Packaging"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  className="field-input py-2 text-sm"
                />
                <button
                  type="button"
                  disabled={addingCat}
                  onClick={() => void handleCreateCategory()}
                  className="btn-primary shrink-0 px-3 py-2 text-xs"
                >
                  {addingCat ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Add"}
                </button>
              </div>
            )}
          </div>

          {/* Price (Optional) — STRICTLY SHOWN ONLY FOR ADD STOCK */}
          {isAddMode && (
            <div className="sm:col-span-3">
              <label className="field-label" htmlFor="inv-price">
                Price (₹) <span className="font-normal normal-case">(optional)</span>
              </label>
              <input
                id="inv-price"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                placeholder="Total paid"
                value={entryPrice}
                onChange={(e) => setEntryPrice(e.target.value)}
                className="field-input"
              />
            </div>
          )}

          {/* Note */}
          <div className={isAddMode ? "sm:col-span-3" : "sm:col-span-5"}>
            <label className="field-label" htmlFor="inv-note">
              Note <span className="font-normal normal-case">(optional)</span>
            </label>
            <input
              id="inv-note"
              type="text"
              placeholder={
                isAddMode
                  ? "e.g., Vendor delivery"
                  : entryAction === "wastage"
                    ? "e.g., Spoiled / spilled"
                    : "e.g., Used in kitchen"
              }
              value={entryNote}
              onChange={(e) => setEntryNote(e.target.value)}
              className="field-input"
            />
          </div>

          {/* Submit */}
          <div className="flex items-end sm:col-span-2">
            <button
              type="submit"
              disabled={submitting}
              className={`h-[46px] w-full ${
                entryAction === "wastage" ? "btn-danger" : "btn-primary"
              }`}
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : isAddMode ? (
                <Plus className="h-4 w-4" />
              ) : (
                <Minus className="h-4 w-4" />
              )}
              {isAddMode ? "Add" : entryAction === "wastage" ? "Log Waste" : "Deduct"}
            </button>
          </div>
        </div>
      </form>

      {/* Sub-tabs for Owner */}
      {isOwner && (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab("stock")}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
              tab === "stock"
                ? "bg-brand text-white"
                : "border border-line bg-surface text-ink-muted hover:bg-brand-soft"
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <Package className="h-4 w-4" />
              Current Stock ({items.length})
            </span>
          </button>
          <button
            type="button"
            onClick={() => setTab("audit")}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
              tab === "audit"
                ? "bg-brand text-white"
                : "border border-line bg-surface text-ink-muted hover:bg-brand-soft"
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <History className="h-4 w-4" />
              Movement Log
            </span>
          </button>
        </div>
      )}

      {tab === "stock" ? (
        <>
          {/* Search + Category Filter Pills */}
          <div className="space-y-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                type="text"
                placeholder="Search items or categories…"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                className="field-input pl-9"
              />
            </div>
            {allCategoryNames.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setActiveCategory("all")}
                  className={`rounded-full px-3 py-1 text-xs font-bold transition-colors ${
                    activeCategory === "all"
                      ? "bg-brand text-white"
                      : "border border-line bg-surface text-ink-muted hover:bg-brand-soft"
                  }`}
                >
                  All
                </button>
                {allCategoryNames.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setActiveCategory(cat)}
                    className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold transition-colors ${
                      activeCategory === cat
                        ? "bg-brand text-white"
                        : "border border-line bg-surface text-ink-muted hover:bg-brand-soft"
                    }`}
                  >
                    <Tag className="h-3 w-3" />
                    {cat}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setActiveCategory("__none__")}
                  className={`rounded-full px-3 py-1 text-xs font-bold transition-colors ${
                    activeCategory === "__none__"
                      ? "bg-brand text-white"
                      : "border border-line bg-surface text-ink-muted hover:bg-brand-soft"
                  }`}
                >
                  Uncategorized
                </button>
              </div>
            )}
          </div>

          {loading ? (
            <div className="card flex items-center justify-center gap-2 py-12 text-sm text-ink-muted">
              <Loader2 className="h-4 w-4 animate-spin text-brand" />
              Loading inventory…
            </div>
          ) : filtered.length === 0 ? (
            <div className="card py-12 text-center px-4">
              <Package className="mx-auto mb-2 h-8 w-8 text-brand-light" />
              <p className="text-sm font-semibold text-ink">
                {items.length === 0 ? "No items in inventory yet" : "No matching items"}
              </p>
              <p className="mt-1 text-xs text-ink-muted">
                Use the <strong>Add Stock</strong> form above to add your first item (with an
                optional category and price).
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {filtered.map((item) => {
                const isNeg = item.current_stock < 0;
                const isLow =
                  isOwner && item.reorder_level > 0 && item.current_stock <= item.reorder_level;
                return (
                  <div key={item.id} className="card p-4 flex flex-col justify-between gap-3">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-bold text-ink">{item.name}</h3>
                          {item.category && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-line bg-canvas px-2 py-0.5 text-[11px] font-semibold text-ink-muted">
                              <Tag className="h-2.5 w-2.5" />
                              {item.category}
                            </span>
                          )}
                          {isNeg && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-alert/10 px-2 py-0.5 text-[11px] font-bold text-alert">
                              <AlertTriangle className="h-3 w-3" />
                              Negative
                            </span>
                          )}
                          {!isNeg && isLow && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-bold text-brand">
                              Low Stock
                            </span>
                          )}
                        </div>
                        {isOwner && (
                          <p className="mt-0.5 text-xs text-ink-muted">
                            Reorder level: {formatQty(item.reorder_level)} {item.unit}
                          </p>
                        )}
                      </div>

                      <div className="text-right">
                        <div
                          className={`text-xl font-extrabold ${
                            isNeg ? "text-alert" : isLow ? "text-brand" : "text-positive"
                          }`}
                        >
                          {formatQty(item.current_stock)}{" "}
                          <span className="text-xs font-semibold text-ink-muted">
                            {item.unit}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => quickFillForCard(item, "manual_add")}
                          className="inline-flex items-center gap-1 rounded-lg bg-positive/10 px-2.5 py-1.5 text-xs font-bold text-positive hover:bg-positive/20"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          Add
                        </button>
                        <button
                          type="button"
                          onClick={() => quickFillForCard(item, "manual_remove")}
                          className="inline-flex items-center gap-1 rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-xs font-bold text-ink hover:bg-brand-soft"
                        >
                          <Minus className="h-3.5 w-3.5" />
                          Remove
                        </button>
                        <button
                          type="button"
                          onClick={() => quickFillForCard(item, "wastage")}
                          className="inline-flex items-center gap-1 rounded-lg bg-alert/10 px-2.5 py-1.5 text-xs font-bold text-alert hover:bg-alert/20"
                        >
                          <AlertTriangle className="h-3.5 w-3.5" />
                          Wastage
                        </button>
                      </div>

                      {isOwner && (
                        <div className="flex gap-1">
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            className="rounded-lg p-1.5 text-ink-muted hover:bg-brand-soft hover:text-brand"
                            aria-label="Edit ingredient"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteItem(item)}
                            className="rounded-lg p-1.5 text-ink-muted hover:bg-alert/10 hover:text-alert"
                            aria-label="Delete ingredient"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </>
      ) : (
        /* Audit Log (Owner Only) */
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-brand text-xs font-semibold uppercase tracking-wider text-white">
                <tr>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Item</th>
                  <th className="px-4 py-2.5">Category</th>
                  <th className="px-4 py-2.5">Change</th>
                  <th className="px-4 py-2.5 text-right">Price</th>
                  <th className="px-4 py-2.5">Reason</th>
                  <th className="px-4 py-2.5">By</th>
                  <th className="px-4 py-2.5">Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {movements.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-ink-muted">
                      No stock movements recorded yet.
                    </td>
                  </tr>
                ) : (
                  movements.map((m) => (
                    <tr key={m.id} className="even:bg-canvas/40">
                      <td className="whitespace-nowrap px-4 py-2.5 text-xs text-ink-muted">
                        {formatDateShort(m.movement_date)}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-ink">
                        {m.ingredient_name}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-xs text-ink-muted">
                        {m.category || "—"}
                      </td>
                      <td
                        className={`whitespace-nowrap px-4 py-2.5 font-bold ${
                          m.change_qty >= 0 ? "text-positive" : "text-alert"
                        }`}
                      >
                        {m.change_qty >= 0 ? "+" : ""}
                        {formatQty(m.change_qty)} {m.unit}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right text-xs font-semibold text-brand-dark">
                        {m.reason === "manual_add" && m.price !== null
                          ? formatINR(m.price)
                          : "—"}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-xs">
                        <span className="rounded-full bg-brand-soft px-2 py-0.5 font-semibold text-brand">
                          {REASON_LABELS[m.reason] || m.reason}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-xs text-ink-muted">
                        {m.actor}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-ink-muted">
                        {m.note || "—"}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Owner Create / Edit Master Ingredient Modal */}
      {showItemModal && isOwner && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-brand-dark/40 p-4 backdrop-blur-[1px]">
          <form onSubmit={handleSaveItem} className="card w-full max-w-md p-5 space-y-4">
            <div className="flex items-start justify-between">
              <h3 className="text-lg font-extrabold text-brand-dark">
                {editingItem ? "Edit Item Details" : "New Inventory Item"}
              </h3>
              <button
                type="button"
                onClick={() => setShowItemModal(false)}
                className="rounded-lg p-1 text-ink-muted hover:bg-canvas"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div>
              <label className="field-label" htmlFor="ing-name">
                Item Name
              </label>
              <input
                id="ing-name"
                type="text"
                placeholder="e.g., Veg Momos, Milk, Burger Bun"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                className="field-input"
                required
              />
            </div>

            <div>
              <label className="field-label" htmlFor="ing-cat">
                Category (optional — type a new one or pick)
              </label>
              <input
                id="ing-cat"
                type="text"
                list="cat-options"
                placeholder="e.g., Dairy, Momos, Packaging"
                value={formCategory}
                onChange={(e) => setFormCategory(e.target.value)}
                className="field-input"
              />
              <datalist id="cat-options">
                {allCategoryNames.map((cat) => (
                  <option key={cat} value={cat} />
                ))}
              </datalist>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="field-label" htmlFor="ing-unit">
                  Unit
                </label>
                <select
                  id="ing-unit"
                  value={formUnit}
                  onChange={(e) => setFormUnit(e.target.value)}
                  className="field-input"
                >
                  {UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="ing-reorder">
                  Reorder Level
                </label>
                <input
                  id="ing-reorder"
                  type="number"
                  step="0.01"
                  min="0"
                  value={formReorder}
                  onChange={(e) => setFormReorder(e.target.value)}
                  className="field-input"
                />
              </div>
            </div>

            {!editingItem && (
              <div>
                <label className="field-label" htmlFor="ing-opening">
                  Opening Stock ({formUnit})
                </label>
                <input
                  id="ing-opening"
                  type="number"
                  step="0.01"
                  value={formOpening}
                  onChange={(e) => setFormOpening(e.target.value)}
                  className="field-input"
                />
              </div>
            )}

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowItemModal(false)}
                className="btn-secondary flex-1"
              >
                Cancel
              </button>
              <button type="submit" disabled={savingItem} className="btn-primary flex-1">
                {savingItem && <Loader2 className="h-4 w-4 animate-spin" />}
                {editingItem ? "Save Changes" : "Create Item"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
