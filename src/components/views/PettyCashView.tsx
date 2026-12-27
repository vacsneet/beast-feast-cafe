"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import {
  Wallet,
  Calendar,
  Plus,
  Search,
  Trash2,
  Pencil,
  Check,
  X,
  Loader2,
  History,
} from "lucide-react";
import { formatDateShort, formatINR, getTodayIST } from "@/lib/dates";
import type { PettyCashEntry, PettyCashSuggestion, UserRole } from "@/lib/types";

interface PettyCashViewProps {
  role: UserRole;
  notify: (type: "success" | "error", text: string) => void;
}

export function PettyCashView({ role, notify }: PettyCashViewProps) {
  const isOwner = role === "owner";
  const today = getTodayIST();

  const [entries, setEntries] = useState<PettyCashEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  // Entry form state
  const [itemName, setItemName] = useState("");
  const [amount, setAmount] = useState("");
  const [entryDate, setEntryDate] = useState(today);
  const [submitting, setSubmitting] = useState(false);

  // Autocomplete state
  const [suggestions, setSuggestions] = useState<PettyCashSuggestion[]>([]);
  const [showSuggest, setShowSuggest] = useState(false);
  const [lastPriceHint, setLastPriceHint] = useState<number | null>(null);
  const suggestWrapRef = useRef<HTMLDivElement>(null);

  // Owner filters
  const [searchQ, setSearchQ] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  // Inline edit (Owner only)
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editItem, setEditItem] = useState("");
  const [editAmount, setEditAmount] = useState("");
  const [editDate, setEditDate] = useState("");

  const loadEntries = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (isOwner) {
        if (searchQ.trim()) params.set("q", searchQ.trim());
        if (fromDate) params.set("from", fromDate);
        if (toDate) params.set("to", toDate);
      }
      const res = await fetch(`/api/petty-cash?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load entries.");
      setEntries(data.entries || []);
      setTotal(Number(data.total || 0));
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Could not load petty cash.");
    } finally {
      setLoading(false);
    }
  }, [isOwner, searchQ, fromDate, toDate, notify]);

  useEffect(() => {
    void loadEntries();
  }, [loadEntries]);

  // Fetch live autocomplete suggestions
  useEffect(() => {
    if (!showSuggest) return;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/petty-cash/suggest?q=${encodeURIComponent(itemName.trim())}`
        );
        if (!res.ok) return;
        const data = await res.json();
        setSuggestions(data.suggestions || []);
      } catch {
        // silent fail for autocomplete hints
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [itemName, showSuggest]);

  // Close dropdown on outside click
  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (
        suggestWrapRef.current &&
        !suggestWrapRef.current.contains(e.target as Node)
      ) {
        setShowSuggest(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  const handleSelectSuggestion = (s: PettyCashSuggestion) => {
    setItemName(s.item_name);
    setLastPriceHint(s.last_amount);
    setShowSuggest(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = itemName.trim();
    const numAmt = Number(amount);
    if (!trimmed) {
      notify("error", "Please enter an item or expense name.");
      return;
    }
    if (!Number.isFinite(numAmt) || numAmt <= 0) {
      notify("error", "Please enter a valid amount greater than ₹0.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/petty-cash", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          item_name: trimmed,
          amount: numAmt,
          entry_date: entryDate,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save entry.");
      setItemName("");
      setAmount("");
      setLastPriceHint(null);
      setEntryDate(today);
      notify("success", `Saved ${trimmed} — ${formatINR(numAmt)}`);
      await loadEntries();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Could not save entry.");
    } finally {
      setSubmitting(false);
    }
  };

  const startEdit = (row: PettyCashEntry) => {
    setEditingId(row.id);
    setEditItem(row.item_name);
    setEditAmount(String(row.amount));
    setEditDate(row.entry_date);
  };

  const saveEdit = async (id: number) => {
    try {
      const res = await fetch(`/api/petty-cash/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          item_name: editItem.trim(),
          amount: Number(editAmount),
          entry_date: editDate,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update.");
      setEditingId(null);
      notify("success", "Petty cash entry updated.");
      await loadEntries();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Update failed.");
    }
  };

  const deleteEntry = async (id: number, label: string) => {
    if (!window.confirm(`Delete petty cash entry "${label}"?`)) return;
    try {
      const res = await fetch(`/api/petty-cash/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Failed to delete entry.");
      notify("success", "Entry deleted.");
      await loadEntries();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Delete failed.");
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-brand-dark">
            Daily Petty Cash
          </h2>
          <p className="text-sm text-ink-muted">
            {isOwner
              ? "Fast local expense logging with full history and controls."
              : `Log daily cafe purchases. Showing today's entries (${formatDateShort(today)}).`}
          </p>
        </div>
        <div className="rounded-xl border border-line bg-surface px-4 py-2 text-right">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">
            {isOwner ? "Filtered Total" : "Today's Total"}
          </div>
          <div className="text-lg font-extrabold text-brand-dark">
            {formatINR(total)}
          </div>
        </div>
      </div>

      {/* Quick Entry Form */}
      <form onSubmit={handleSubmit} className="card p-4 sm:p-5">
        <div className="mb-3 flex items-center gap-2">
          <Wallet className="h-4 w-4 text-brand" />
          <h3 className="text-sm font-bold text-ink">Add Petty Cash Expense</h3>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          {/* Autocomplete Item Name */}
          <div className="relative sm:col-span-5" ref={suggestWrapRef}>
            <label className="field-label" htmlFor="pc-item">
              Item / Expense Name
            </label>
            <input
              id="pc-item"
              type="text"
              autoComplete="off"
              placeholder="e.g., Onion, Milk, Ice..."
              value={itemName}
              onFocus={() => setShowSuggest(true)}
              onChange={(e) => {
                setItemName(e.target.value);
                setLastPriceHint(null);
                setShowSuggest(true);
              }}
              className="field-input"
              required
            />
            {lastPriceHint !== null && (
              <p className="mt-1 text-xs font-medium text-brand-light">
                Last paid: {formatINR(lastPriceHint)}
              </p>
            )}

            {showSuggest && suggestions.length > 0 && (
              <div className="absolute left-0 right-0 top-[68px] z-20 max-h-56 overflow-y-auto rounded-xl border border-line bg-surface shadow-lg">
                {suggestions.map((s) => (
                  <button
                    key={s.item_name}
                    type="button"
                    onClick={() => handleSelectSuggestion(s)}
                    className="flex w-full items-center justify-between border-b border-line/60 px-3 py-2.5 text-left text-sm transition-colors last:border-b-0 hover:bg-brand-soft"
                  >
                    <span className="font-medium text-ink">{s.item_name}</span>
                    <span className="ml-2 shrink-0 text-xs text-ink-muted">
                      Last: <strong className="text-brand">{formatINR(s.last_amount)}</strong>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Amount */}
          <div className="sm:col-span-3">
            <label className="field-label" htmlFor="pc-amount">
              Amount (₹)
            </label>
            <input
              id="pc-amount"
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0.01"
              placeholder="0.00"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="field-input"
              required
            />
          </div>

          {/* Date Picker */}
          <div className="sm:col-span-2">
            <label className="field-label" htmlFor="pc-date">
              Date
            </label>
            <div className="relative">
              <input
                id="pc-date"
                type="date"
                value={entryDate}
                max={today}
                onChange={(e) => setEntryDate(e.target.value)}
                className="field-input"
                required
              />
            </div>
          </div>

          {/* Submit */}
          <div className="flex items-end sm:col-span-2">
            <button
              type="submit"
              disabled={submitting}
              className="btn-primary h-[46px] w-full"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              Save
            </button>
          </div>
        </div>
      </form>

      {/* Owner Filters */}
      {isOwner && (
        <div className="card p-3 sm:p-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <div className="relative sm:col-span-5">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                type="text"
                placeholder="Search item name…"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                className="field-input pl-9 py-2"
              />
            </div>
            <div className="sm:col-span-3">
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                aria-label="From date"
                className="field-input py-2"
              />
            </div>
            <div className="sm:col-span-3">
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                aria-label="To date"
                className="field-input py-2"
              />
            </div>
            <div className="sm:col-span-1 flex items-center">
              {(searchQ || fromDate || toDate) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQ("");
                    setFromDate("");
                    setToDate("");
                  }}
                  className="btn-secondary w-full px-2 py-2 text-xs"
                >
                  Reset
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Entries List */}
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-line bg-canvas/50 px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-bold text-ink">
            {isOwner ? (
              <History className="h-4 w-4 text-brand" />
            ) : (
              <Calendar className="h-4 w-4 text-brand" />
            )}
            <span>{isOwner ? "Expense History" : "Today's Entries"}</span>
          </div>
          <span className="rounded-full bg-brand-soft px-2.5 py-0.5 text-xs font-semibold text-brand">
            {entries.length} {entries.length === 1 ? "item" : "items"}
          </span>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-ink-muted">
            <Loader2 className="h-4 w-4 animate-spin text-brand" />
            Loading expenses…
          </div>
        ) : entries.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-sm font-semibold text-ink">No expenses logged yet</p>
            <p className="mt-1 text-xs text-ink-muted">
              Use the form above to add daily purchases like vegetables, milk, or packaging.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-brand text-xs font-semibold uppercase tracking-wider text-white">
                <tr>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Item</th>
                  <th className="px-4 py-2.5">Entered By</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  {isOwner && <th className="px-4 py-2.5 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {entries.map((row) => {
                  const isEditing = editingId === row.id;
                  return (
                    <tr key={row.id} className="even:bg-canvas/40">
                      <td className="whitespace-nowrap px-4 py-3 text-ink-muted">
                        {isEditing ? (
                          <input
                            type="date"
                            value={editDate}
                            onChange={(e) => setEditDate(e.target.value)}
                            className="field-input py-1 text-xs"
                          />
                        ) : (
                          formatDateShort(row.entry_date)
                        )}
                      </td>
                      <td className="px-4 py-3 font-medium text-ink">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editItem}
                            onChange={(e) => setEditItem(e.target.value)}
                            className="field-input py-1 text-xs"
                          />
                        ) : (
                          row.item_name
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            row.entered_by_role === "Owner"
                              ? "bg-brand-soft text-brand"
                              : "bg-canvas text-ink-muted border border-line"
                          }`}
                        >
                          {row.entered_by_role}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-bold text-ink">
                        {isEditing ? (
                          <input
                            type="number"
                            step="0.01"
                            value={editAmount}
                            onChange={(e) => setEditAmount(e.target.value)}
                            className="field-input w-28 py-1 text-right text-xs"
                          />
                        ) : (
                          formatINR(row.amount)
                        )}
                      </td>
                      {isOwner && (
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          {isEditing ? (
                            <div className="inline-flex gap-1">
                              <button
                                type="button"
                                onClick={() => saveEdit(row.id)}
                                className="rounded-lg bg-positive p-1.5 text-white hover:opacity-90"
                                aria-label="Save"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingId(null)}
                                className="rounded-lg border border-line p-1.5 text-ink-muted hover:bg-canvas"
                                aria-label="Cancel"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex gap-1">
                              <button
                                type="button"
                                onClick={() => startEdit(row)}
                                className="rounded-lg p-1.5 text-ink-muted hover:bg-brand-soft hover:text-brand"
                                aria-label="Edit entry"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteEntry(row.id, row.item_name)}
                                className="rounded-lg p-1.5 text-ink-muted hover:bg-alert/10 hover:text-alert"
                                aria-label="Delete entry"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
