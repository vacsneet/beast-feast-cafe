"use client";

import { useState, useEffect, useCallback } from "react";
import {
  Scale,
  ArrowRight,
  Plus,
  Trash2,
  Pencil,
  Check,
  X,
  Loader2,
  Building2,
} from "lucide-react";
import { formatDateShort, formatINR, getTodayIST } from "@/lib/dates";
import type { LedgerAccount, LedgerEntry } from "@/lib/types";

interface LedgerViewProps {
  notify: (type: "success" | "error", text: string) => void;
}

export function LedgerView({ notify }: LedgerViewProps) {
  const today = getTodayIST();

  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [accounts, setAccounts] = useState<LedgerAccount[]>([]);
  const [summary, setSummary] = useState({
    personal_to_cafe: 0,
    cafe_to_personal: 0,
    net_balance: 0,
  });
  const [loading, setLoading] = useState(true);

  // Entry form
  const [direction, setDirection] = useState<"personal_to_cafe" | "cafe_to_personal">(
    "personal_to_cafe"
  );
  const [accountId, setAccountId] = useState<string>("");
  const [amount, setAmount] = useState("");
  const [entryDate, setEntryDate] = useState(today);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Inline + Add Account
  const [showAddAccount, setShowAddAccount] = useState(false);
  const [newAccountName, setNewAccountName] = useState("");
  const [addingAccount, setAddingAccount] = useState(false);

  // Filters
  const [filterDir, setFilterDir] = useState("");
  const [filterAcc, setFilterAcc] = useState("");

  // Edit entry
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editAmount, setEditAmount] = useState("");
  const [editNote, setEditNote] = useState("");
  const [editDate, setEditDate] = useState("");

  const loadLedger = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filterDir) params.set("direction", filterDir);
      if (filterAcc) params.set("account_id", filterAcc);

      const res = await fetch(`/api/ledger?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to load ledger.");

      setEntries(data.entries || []);
      setSummary(
        data.summary || { personal_to_cafe: 0, cafe_to_personal: 0, net_balance: 0 }
      );
      const accs: LedgerAccount[] = data.accounts || [];
      setAccounts(accs);
      if (!accountId && accs.length > 0) {
        setAccountId(String(accs[0].id));
      }
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Could not load ledger.");
    } finally {
      setLoading(false);
    }
  }, [filterDir, filterAcc, accountId, notify]);

  useEffect(() => {
    void loadLedger();
  }, [loadLedger]);

  const handleAddAccount = async () => {
    const trimmed = newAccountName.trim();
    if (!trimmed) {
      notify("error", "Enter a name for the new account.");
      return;
    }
    setAddingAccount(true);
    try {
      const res = await fetch("/api/ledger/accounts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to add account.");
      const created: LedgerAccount = data.account;
      setAccounts((prev) => [...prev, created]);
      setAccountId(String(created.id));
      setNewAccountName("");
      setShowAddAccount(false);
      notify("success", `Account "${created.name}" added.`);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Could not add account.");
    } finally {
      setAddingAccount(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numAmt = Number(amount);
    if (!accountId) {
      notify("error", "Please select an account.");
      return;
    }
    if (!Number.isFinite(numAmt) || numAmt <= 0) {
      notify("error", "Amount must be greater than ₹0.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/ledger", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          direction,
          account_id: Number(accountId),
          amount: numAmt,
          entry_date: entryDate,
          note: note.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to save entry.");
      setAmount("");
      setNote("");
      setEntryDate(today);
      notify("success", `Recorded ${formatINR(numAmt)} in offset ledger.`);
      await loadLedger();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const saveEdit = async (id: number) => {
    try {
      const res = await fetch(`/api/ledger/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: Number(editAmount),
          note: editNote.trim() || null,
          entry_date: editDate,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Update failed.");
      setEditingId(null);
      notify("success", "Ledger entry updated.");
      await loadLedger();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Update failed.");
    }
  };

  const deleteEntry = async (id: number) => {
    if (!window.confirm("Delete this ledger entry? Net balance will recalculate.")) return;
    try {
      const res = await fetch(`/api/ledger/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("Delete failed.");
      notify("success", "Ledger entry deleted.");
      await loadLedger();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Delete failed.");
    }
  };

  const net = summary.net_balance;
  const netStatusLabel =
    net > 0
      ? "Cafe owes Owner"
      : net < 0
        ? "Owner owes Cafe"
        : "Settled";

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-extrabold text-brand-dark">
          Owner ↔ Cafe Offset Ledger
        </h2>
        <p className="text-sm text-ink-muted">
          Track personal payments for cafe expenses vs cafe payments for personal expenses.
        </p>
      </div>

      {/* Hero Net Balance Card */}
      <div className="card overflow-hidden border-brand/25">
        <div className="grid grid-cols-1 divide-y divide-line md:grid-cols-3 md:divide-x md:divide-y-0">
          <div className="bg-brand p-5 text-white md:col-span-1">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-white/80">
              <Scale className="h-4 w-4" />
              Net Balance
            </div>
            <div className="mt-2 text-3xl font-extrabold tracking-tight">
              {formatINR(Math.abs(net))}
            </div>
            <div className="mt-1 inline-flex rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-semibold text-white">
              {net === 0 ? "Settled (₹0)" : netStatusLabel}
            </div>
          </div>

          <div className="flex flex-col justify-center p-5">
            <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
              Personal → Cafe
            </span>
            <span className="mt-1 text-2xl font-extrabold text-positive">
              {formatINR(summary.personal_to_cafe)}
            </span>
            <span className="mt-0.5 text-xs text-ink-muted">
              Paid personally for cafe
            </span>
          </div>

          <div className="flex flex-col justify-center p-5">
            <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
              Cafe → Personal
            </span>
            <span className="mt-1 text-2xl font-extrabold text-alert">
              {formatINR(summary.cafe_to_personal)}
            </span>
            <span className="mt-0.5 text-xs text-ink-muted">
              Paid from cafe for personal
            </span>
          </div>
        </div>
      </div>

      {/* Add Ledger Entry Form */}
      <form onSubmit={handleSubmit} className="card p-4 sm:p-5 space-y-4">
        <h3 className="text-sm font-bold text-ink">Record Offset Entry</h3>

        {/* Direction Toggle */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => setDirection("personal_to_cafe")}
            className={`flex items-center justify-center gap-2 rounded-xl border-2 px-4 py-3 text-sm font-bold transition-all ${
              direction === "personal_to_cafe"
                ? "border-positive bg-positive/10 text-positive"
                : "border-line bg-surface text-ink-muted hover:border-brand-light"
            }`}
          >
            <span>Personal</span>
            <ArrowRight className="h-4 w-4" />
            <span>Cafe</span>
          </button>
          <button
            type="button"
            onClick={() => setDirection("cafe_to_personal")}
            className={`flex items-center justify-center gap-2 rounded-xl border-2 px-4 py-3 text-sm font-bold transition-all ${
              direction === "cafe_to_personal"
                ? "border-alert bg-alert/10 text-alert"
                : "border-line bg-surface text-ink-muted hover:border-brand-light"
            }`}
          >
            <span>Cafe</span>
            <ArrowRight className="h-4 w-4" />
            <span>Personal</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
          {/* Account + inline + Add Account */}
          <div className="sm:col-span-4">
            <div className="mb-1.5 flex items-center justify-between">
              <label className="text-xs font-semibold uppercase tracking-wide text-ink-muted" htmlFor="ld-account">
                Account
              </label>
              <button
                type="button"
                onClick={() => setShowAddAccount((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-bold text-brand hover:text-brand-dark"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Account
              </button>
            </div>
            <select
              id="ld-account"
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className="field-input"
              required
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>

            {showAddAccount && (
              <div className="mt-2 flex gap-2">
                <input
                  type="text"
                  placeholder="e.g., HDFC Credit Card"
                  value={newAccountName}
                  onChange={(e) => setNewAccountName(e.target.value)}
                  className="field-input py-2 text-sm"
                />
                <button
                  type="button"
                  disabled={addingAccount}
                  onClick={handleAddAccount}
                  className="btn-primary shrink-0 px-3 py-2 text-xs"
                >
                  {addingAccount ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Add"}
                </button>
              </div>
            )}
          </div>

          <div className="sm:col-span-3">
            <label className="field-label" htmlFor="ld-amount">
              Amount (₹)
            </label>
            <input
              id="ld-amount"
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

          <div className="sm:col-span-3">
            <label className="field-label" htmlFor="ld-date">
              Date
            </label>
            <input
              id="ld-date"
              type="date"
              value={entryDate}
              max={today}
              onChange={(e) => setEntryDate(e.target.value)}
              className="field-input"
              required
            />
          </div>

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

        <div>
          <label className="field-label" htmlFor="ld-note">
            Note (Optional)
          </label>
          <input
            id="ld-note"
            type="text"
            placeholder="e.g., Paid gas cylinder bill via personal card"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="field-input"
          />
        </div>
      </form>

      {/* Filters + Table */}
      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-canvas/50 px-4 py-3">
          <div className="flex items-center gap-2 text-sm font-bold text-ink">
            <Building2 className="h-4 w-4 text-brand" />
            <span>Ledger History</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              value={filterDir}
              onChange={(e) => setFilterDir(e.target.value)}
              className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink focus:border-brand focus:outline-none"
            >
              <option value="">All directions</option>
              <option value="personal_to_cafe">Personal → Cafe</option>
              <option value="cafe_to_personal">Cafe → Personal</option>
            </select>
            <select
              value={filterAcc}
              onChange={(e) => setFilterAcc(e.target.value)}
              className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-medium text-ink focus:border-brand focus:outline-none"
            >
              <option value="">All accounts</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-ink-muted">
            <Loader2 className="h-4 w-4 animate-spin text-brand" />
            Loading ledger…
          </div>
        ) : entries.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-sm font-semibold text-ink">No ledger entries yet</p>
            <p className="mt-1 text-xs text-ink-muted">
              Entries you add above will automatically update the live net balance.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-line bg-brand text-xs font-semibold uppercase tracking-wider text-white">
                <tr>
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-4 py-2.5">Direction</th>
                  <th className="px-4 py-2.5">Account</th>
                  <th className="px-4 py-2.5">Note</th>
                  <th className="px-4 py-2.5 text-right">Amount</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {entries.map((row) => {
                  const isEditing = editingId === row.id;
                  const isPos = row.direction === "personal_to_cafe";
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
                      <td className="whitespace-nowrap px-4 py-3">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                            isPos
                              ? "bg-positive/10 text-positive"
                              : "bg-alert/10 text-alert"
                          }`}
                        >
                          {isPos ? "Personal → Cafe" : "Cafe → Personal"}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 font-medium text-ink">
                        {row.account_name}
                      </td>
                      <td className="px-4 py-3 text-ink-muted">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editNote}
                            onChange={(e) => setEditNote(e.target.value)}
                            className="field-input py-1 text-xs"
                          />
                        ) : (
                          row.note || "—"
                        )}
                      </td>
                      <td
                        className={`whitespace-nowrap px-4 py-3 text-right font-bold ${
                          isPos ? "text-positive" : "text-alert"
                        }`}
                      >
                        {isEditing ? (
                          <input
                            type="number"
                            step="0.01"
                            value={editAmount}
                            onChange={(e) => setEditAmount(e.target.value)}
                            className="field-input w-28 py-1 text-right text-xs"
                          />
                        ) : (
                          `${isPos ? "+" : "-"}${formatINR(row.amount)}`
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        {isEditing ? (
                          <div className="inline-flex gap-1">
                            <button
                              type="button"
                              onClick={() => saveEdit(row.id)}
                              className="rounded-lg bg-positive p-1.5 text-white"
                              aria-label="Save"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="rounded-lg border border-line p-1.5 text-ink-muted"
                              aria-label="Cancel"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(row.id);
                                setEditAmount(String(row.amount));
                                setEditNote(row.note || "");
                                setEditDate(row.entry_date);
                              }}
                              className="rounded-lg p-1.5 text-ink-muted hover:bg-brand-soft hover:text-brand"
                              aria-label="Edit"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteEntry(row.id)}
                              className="rounded-lg p-1.5 text-ink-muted hover:bg-alert/10 hover:text-alert"
                              aria-label="Delete"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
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
