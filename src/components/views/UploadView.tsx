"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import {
  UploadCloud,
  FileSpreadsheet,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Link2,
  History,
  X,
} from "lucide-react";
import { formatDateShort, formatDateTimeIST, formatQty } from "@/lib/dates";
import type {
  InventoryItem,
  SalesUploadRecord,
  UploadPreviewResponse,
} from "@/lib/types";

interface UploadViewProps {
  notify: (type: "success" | "error", text: string) => void;
}

interface CommitResult {
  uploadId: number;
  source: "pos" | "zomato";
  filename: string;
  dateRangeLabel: string | null;
  datesProcessed: string[];
  deductionsApplied: Array<{
    ingredientId: number;
    ingredientName: string;
    unit: string;
    deductionQty: number;
    projectedStock: number;
  }>;
  skippedUntrackedIngredients?: Array<{
    ingredientName: string;
    unit: string;
    neededQty: number;
    usedInItems: string[];
  }>;
  unmappedItems: Array<{ itemName: string; qty: number }>;
  mappedItemsCount: number;
  totalUnitsProcessed: number;
}

export function UploadView({ notify }: UploadViewProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  const [file, setFile] = useState<File | null>(null);
  const [dateRangeLabel, setDateRangeLabel] = useState("");
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [isDragging, setIsDragging] = useState(false);

  const [previewing, setPreviewing] = useState(false);
  const [preview, setPreview] = useState<UploadPreviewResponse | null>(null);

  const [committing, setCommitting] = useState(false);
  const [showNegModal, setShowNegModal] = useState(false);
  const [confirmDupPos, setConfirmDupPos] = useState(false);
  const [commitResult, setCommitResult] = useState<CommitResult | null>(null);

  // History + quick-link modal
  const [history, setHistory] = useState<SalesUploadRecord[]>([]);
  const [ingredients, setIngredients] = useState<InventoryItem[]>([]);
  const [linkingItem, setLinkingItem] = useState<{
    source: "pos" | "zomato";
    itemName: string;
  } | null>(null);
  const [linkIngId, setLinkIngId] = useState("");
  const [linkQty, setLinkQty] = useState("1");
  const [savingLink, setSavingLink] = useState(false);

  const loadHistoryAndIngredients = useCallback(async () => {
    try {
      const [hRes, iRes] = await Promise.all([
        fetch("/api/uploads/history"),
        fetch("/api/inventory"),
      ]);
      if (hRes.ok) {
        const hJson = await hRes.json();
        setHistory(hJson.uploads || []);
      }
      if (iRes.ok) {
        const iJson = await iRes.json();
        setIngredients(iJson.items || []);
      }
    } catch {
      // silent
    }
  }, []);

  useEffect(() => {
    void loadHistoryAndIngredients();
  }, [loadHistoryAndIngredients]);

  const runPreview = useCallback(
    async (
      targetFile: File,
      labelOverride?: string,
      skipDupOverride?: boolean
    ) => {
      setPreviewing(true);
      setPreview(null);
      setCommitResult(null);
      setConfirmDupPos(false);
      try {
        const fd = new FormData();
        fd.append("file", targetFile);
        fd.append("dateRangeLabel", labelOverride ?? dateRangeLabel);
        fd.append("skipDuplicates", String(skipDupOverride ?? skipDuplicates));

        const res = await fetch("/api/uploads/preview", {
          method: "POST",
          body: fd,
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Failed to analyze file.");
        setPreview(data);
      } catch (err) {
        notify("error", err instanceof Error ? err.message : "Preview failed.");
      } finally {
        setPreviewing(false);
      }
    },
    [dateRangeLabel, skipDuplicates, notify]
  );

  const handleFileChosen = (selected: File | null) => {
    if (!selected) return;
    setFile(selected);
    setCommitResult(null);
    void runPreview(selected, dateRangeLabel, skipDuplicates);
  };

  const resetUpload = () => {
    setFile(null);
    setPreview(null);
    setShowNegModal(false);
    setConfirmDupPos(false);
    setDateRangeLabel("");
    if (inputRef.current) inputRef.current.value = "";
  };

  const executeCommit = async (allowNegative: boolean) => {
    if (!file || !preview) return;

    if (preview.source === "pos" && preview.duplicateUpload && !confirmDupPos) {
      notify("error", "Please confirm re-processing this duplicate POS report first.");
      return;
    }

    setCommitting(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("dateRangeLabel", dateRangeLabel);
      fd.append("allowNegative", String(allowNegative));
      fd.append("skipDuplicates", String(skipDuplicates));
      fd.append("confirmDuplicatePos", String(confirmDupPos));

      const res = await fetch("/api/uploads/commit", {
        method: "POST",
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.code === "NEGATIVE_STOCK") {
          setShowNegModal(true);
          return;
        }
        throw new Error(data.error || "Failed to commit upload.");
      }

      setShowNegModal(false);
      setCommitResult(data);
      setPreview(null);
      setFile(null);
      if (inputRef.current) inputRef.current.value = "";
      notify("success", `Processed "${data.filename}" and updated stock.`);
      await loadHistoryAndIngredients();
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Commit failed.");
    } finally {
      setCommitting(false);
    }
  };

  const handleCommitClick = () => {
    if (!preview) return;
    if (preview.negativeStockItems.length > 0) {
      setShowNegModal(true);
      return;
    }
    void executeCommit(false);
  };

  const openQuickLink = (source: "pos" | "zomato", itemName: string) => {
    setLinkingItem({ source, itemName });
    setLinkIngId(ingredients[0] ? String(ingredients[0].id) : "");
    // Helpful default for Zomato Momos averaging rule
    const isZomatoMomo =
      source === "zomato" && itemName.toLowerCase().includes("momo");
    setLinkQty(isZomatoMomo ? "6.5" : "1");
  };

  const saveQuickLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkingItem || !linkIngId) return;
    setSavingLink(true);
    try {
      const res = await fetch("/api/recipes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          source: linkingItem.source,
          external_item_name: linkingItem.itemName,
          ingredient_id: Number(linkIngId),
          qty_per_unit: Number(linkQty),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to link recipe.");
      notify("success", `Linked "${linkingItem.itemName}" to recipe.`);
      setCommitResult((prev) =>
        prev
          ? {
              ...prev,
              unmappedItems: prev.unmappedItems.filter(
                (u) => u.itemName !== linkingItem.itemName
              ),
            }
          : prev
      );
      setLinkingItem(null);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Link failed.");
    } finally {
      setSavingLink(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-extrabold text-brand-dark">
          Sales Upload &amp; Stock Deduction
        </h2>
        <p className="text-sm text-ink-muted">
          Drop a POS (<code>item-report*</code> .xlsx/.csv) or Zomato (
          <code>Item Sales*</code> .csv) report. Auto-deduction runs <strong>only</strong>{" "}
          for items mapped in Recipes — manual stock updates always work independently.
        </p>
      </div>

      {/* Dropzone */}
      <div className="card p-5 space-y-4">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragging(false);
            const dropped = e.dataTransfer.files?.[0];
            handleFileChosen(dropped || null);
          }}
          onClick={() => inputRef.current?.click()}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-10 text-center transition-colors ${
            isDragging
              ? "border-brand bg-brand-soft"
              : "border-brand-light/50 bg-canvas/60 hover:border-brand hover:bg-brand-soft/60"
          }`}
        >
          <input
            ref={inputRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            className="hidden"
            onChange={(e) => handleFileChosen(e.target.files?.[0] || null)}
          />
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand/10 text-brand">
            {previewing ? (
              <Loader2 className="h-6 w-6 animate-spin" />
            ) : (
              <UploadCloud className="h-6 w-6" />
            )}
          </div>
          <p className="text-sm font-bold text-ink">
            {previewing
              ? "Analyzing report…"
              : file
                ? file.name
                : "Tap or drag POS / Zomato report here"}
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            Auto-detects <strong>item-report*</strong> (POS) and{" "}
            <strong>Item Sales*</strong> (Zomato)
          </p>
        </div>

        {/* Optional POS Date Label */}
        {preview?.source === "pos" && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12 rounded-xl border border-line bg-canvas/50 p-3.5">
            <div className="sm:col-span-8">
              <label className="field-label" htmlFor="pos-label">
                Confirm POS Report Date / Range (for duplicate check)
              </label>
              <input
                id="pos-label"
                type="text"
                placeholder="e.g., 2026-12-27 or 21-27 Dec 2026"
                value={dateRangeLabel}
                onChange={(e) => setDateRangeLabel(e.target.value)}
                className="field-input py-2"
              />
            </div>
            <div className="flex items-end sm:col-span-4">
              <button
                type="button"
                disabled={previewing || !file}
                onClick={() => file && void runPreview(file, dateRangeLabel, skipDuplicates)}
                className="btn-secondary w-full py-2"
              >
                Re-check Duplicates
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Preview Panel */}
      {preview && (
        <div className="card p-5 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-soft text-brand">
                <FileSpreadsheet className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-extrabold text-brand-dark">
                    {preview.filename}
                  </h3>
                  <span className="rounded-full bg-brand px-2.5 py-0.5 text-[11px] font-bold uppercase text-white">
                    {preview.source}
                  </span>
                </div>
                <p className="text-xs text-ink-muted">
                  Dry-run ready • {preview.mappedItemsCount} mapped items •{" "}
                  {preview.unmappedItems.length} unmapped items •{" "}
                  {formatQty(preview.totalUnitsProcessed)} net units
                </p>
              </div>
            </div>
            <button type="button" onClick={resetUpload} className="btn-secondary py-1.5 text-xs">
              Cancel
            </button>
          </div>

          {/* Warnings */}
          {preview.warnings.length > 0 && (
            <div className="rounded-xl border border-brand-light/40 bg-brand-soft p-3 text-xs text-brand-dark">
              {preview.warnings.map((w, i) => (
                <p key={i}>• {w}</p>
              ))}
            </div>
          )}

          {/* Duplicate POS Warning */}
          {preview.source === "pos" && preview.duplicateUpload && (
            <div className="rounded-xl border border-alert/40 bg-alert/5 p-4 text-sm">
              <div className="flex items-start gap-2.5 text-alert font-bold">
                <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" />
                <div>
                  <p>Duplicate POS Report Detected</p>
                  <p className="mt-1 text-xs font-normal text-ink">
                    Matches previous upload{" "}
                    <strong>{preview.duplicateUpload.filename}</strong> (
                    {formatDateTimeIST(preview.duplicateUpload.uploaded_at)}).
                  </p>
                  <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-ink">
                    <input
                      type="checkbox"
                      checked={confirmDupPos}
                      onChange={(e) => setConfirmDupPos(e.target.checked)}
                      className="h-4 w-4 accent-alert"
                    />
                    I understand — allow re-processing this report
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* Duplicate Zomato Dates Warning */}
          {preview.source === "zomato" && preview.duplicateDates.length > 0 && (
            <div className="rounded-xl border border-alert/40 bg-alert/5 p-4 text-sm">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="h-5 w-5 shrink-0 text-alert mt-0.5" />
                <div className="flex-1">
                  <p className="font-bold text-alert">
                    {preview.duplicateDates.length} date column(s) already processed
                  </p>
                  <p className="mt-1 text-xs text-ink">
                    Already processed:{" "}
                    {preview.duplicateDates.map((d) => formatDateShort(d)).join(", ")}
                  </p>
                  <label className="mt-2 inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-ink">
                    <input
                      type="checkbox"
                      checked={skipDuplicates}
                      onChange={(e) => {
                        const next = e.target.checked;
                        setSkipDuplicates(next);
                        if (file) void runPreview(file, dateRangeLabel, next);
                      }}
                      className="h-4 w-4 accent-brand"
                    />
                    Skip already processed dates (recommended)
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* Ingredient Deductions Preview Table */}
          <div>
            <h4 className="mb-2 text-sm font-bold text-ink">
              Planned Ingredient Deductions ({preview.deductions.length})
            </h4>
            {preview.deductions.length === 0 ? (
              <p className="rounded-lg bg-canvas px-4 py-5 text-center text-xs text-ink-muted">
                No mapped recipe deductions for this upload. You can still commit to record
                the file or map the unmapped items below in Recipes.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-line">
                <table className="w-full text-left text-sm">
                  <thead className="bg-brand text-xs font-semibold uppercase text-white">
                    <tr>
                      <th className="px-3 py-2">Ingredient</th>
                      <th className="px-3 py-2 text-right">Current</th>
                      <th className="px-3 py-2 text-right">Deduct</th>
                      <th className="px-3 py-2 text-right">Projected</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {preview.deductions.map((d) => (
                      <tr
                        key={d.ingredientId}
                        className={d.willGoNegative ? "bg-alert/5" : "even:bg-canvas/40"}
                      >
                        <td className="px-3 py-2 font-medium text-ink">
                          {d.ingredientName}
                          {d.willGoNegative && (
                            <span className="ml-2 inline-flex rounded-full bg-alert/15 px-1.5 py-0.5 text-[10px] font-bold text-alert">
                              Negative
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right text-ink-muted">
                          {formatQty(d.currentStock)} {d.unit}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold text-alert">
                          −{formatQty(d.deductionQty)} {d.unit}
                        </td>
                        <td
                          className={`px-3 py-2 text-right font-bold ${
                            d.willGoNegative ? "text-alert" : "text-positive"
                          }`}
                        >
                          {formatQty(d.projectedStock)} {d.unit}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Skipped Untracked Ingredients (gracefully ignored) */}
          {preview.skippedUntrackedIngredients?.length > 0 && (
            <div className="rounded-xl border border-brand-light/40 bg-brand-soft/60 p-3.5 text-xs text-brand-dark">
              <p className="font-bold">
                {preview.skippedUntrackedIngredients.length} recipe ingredient(s) not in
                Inventory yet — will be skipped (other available items still deduct):
              </p>
              <ul className="mt-1.5 space-y-0.5 text-ink-muted">
                {preview.skippedUntrackedIngredients.map((s) => (
                  <li key={s.ingredientName}>
                    • <strong className="text-ink">{s.ingredientName}</strong> (
                    {formatQty(s.neededQty)} {s.unit} used in {s.usedInItems.join(", ")})
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Unmapped Preview */}
          {preview.unmappedItems.length > 0 && (
            <div className="rounded-xl border border-line bg-canvas/60 p-3.5">
              <p className="text-xs font-bold text-ink">
                {preview.unmappedItems.length} item(s) have no recipe yet (will be listed for
                1-click linking after commit):
              </p>
              <p className="mt-1 text-xs text-ink-muted">
                {preview.unmappedItems
                  .slice(0, 8)
                  .map((u) => `${u.itemName} (${formatQty(u.qty)})`)
                  .join(" • ")}
                {preview.unmappedItems.length > 8
                  ? ` • +${preview.unmappedItems.length - 8} more`
                  : ""}
              </p>
            </div>
          )}

          {/* Action bar */}
          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line pt-3">
            <button type="button" onClick={resetUpload} className="btn-secondary">
              Cancel Upload
            </button>
            <button
              type="button"
              disabled={
                committing ||
                (preview.source === "zomato" && preview.datesToProcess.length === 0) ||
                (preview.source === "pos" &&
                  !!preview.duplicateUpload &&
                  !confirmDupPos)
              }
              onClick={handleCommitClick}
              className="btn-primary"
            >
              {committing && <Loader2 className="h-4 w-4 animate-spin" />}
              {preview.negativeStockItems.length > 0
                ? "Review Negative Stock & Commit"
                : "Commit & Deduct Stock"}
            </button>
          </div>
        </div>
      )}

      {/* Post-Commit Summary + Unmapped Items 1-Click Linking */}
      {commitResult && (
        <div className="card border-positive/40 p-5 space-y-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="h-6 w-6 shrink-0 text-positive" />
            <div>
              <h3 className="text-base font-extrabold text-brand-dark">
                Upload Committed Successfully
              </h3>
              <p className="text-xs text-ink-muted">
                {commitResult.filename} • {commitResult.deductionsApplied.length}{" "}
                ingredients updated • {formatQty(commitResult.totalUnitsProcessed)} net units
                processed.
              </p>
            </div>
          </div>

          {commitResult.skippedUntrackedIngredients &&
            commitResult.skippedUntrackedIngredients.length > 0 && (
              <div className="rounded-xl border border-brand-light/40 bg-brand-soft/60 p-3.5 text-xs text-brand-dark">
                <p className="font-bold">
                  Skipped (not in inventory yet):{" "}
                  {commitResult.skippedUntrackedIngredients
                    .map((s) => s.ingredientName)
                    .join(", ")}
                </p>
                <p className="mt-0.5 text-ink-muted">
                  When you add them to Inventory later, they&apos;ll automatically link to
                  your recipes.
                </p>
              </div>
            )}

          {commitResult.unmappedItems.length > 0 ? (
            <div className="rounded-xl border border-line bg-canvas/50 p-4 space-y-3">
              <div>
                <h4 className="text-sm font-bold text-ink">
                  Unmapped Items ({commitResult.unmappedItems.length})
                </h4>
                <p className="text-xs text-ink-muted">
                  Link these items to ingredients in one click so future uploads deduct them
                  automatically.
                </p>
              </div>
              <ul className="divide-y divide-line">
                {commitResult.unmappedItems.map((u) => (
                  <li
                    key={u.itemName}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm"
                  >
                    <div>
                      <span className="font-semibold text-ink">{u.itemName}</span>
                      <span className="ml-2 text-xs text-ink-muted">
                        ({formatQty(u.qty)} sold)
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => openQuickLink(commitResult.source, u.itemName)}
                      className="btn-secondary py-1.5 px-3 text-xs"
                    >
                      <Link2 className="h-3.5 w-3.5 text-brand" />
                      Link to Recipe
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-xs font-medium text-positive">
              All sold items in this report are mapped to recipes.
            </p>
          )}
        </div>
      )}

      {/* Upload History */}
      <div className="card overflow-hidden">
        <div className="flex items-center gap-2 border-b border-line bg-canvas/50 px-4 py-3 text-sm font-bold text-ink">
          <History className="h-4 w-4 text-brand" />
          Upload History
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line bg-brand text-xs font-semibold uppercase tracking-wider text-white">
              <tr>
                <th className="px-4 py-2.5">Source</th>
                <th className="px-4 py-2.5">File</th>
                <th className="px-4 py-2.5">Date / Range</th>
                <th className="px-4 py-2.5">Deductions</th>
                <th className="px-4 py-2.5">Uploaded</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {history.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-ink-muted">
                    No uploads recorded yet.
                  </td>
                </tr>
              ) : (
                history.map((h) => (
                  <tr key={h.id} className="even:bg-canvas/40">
                    <td className="px-4 py-2.5">
                      <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-bold uppercase text-brand">
                        {h.source}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 font-medium text-ink">
                      {h.filename}
                      {h.allow_negative && (
                        <span className="ml-2 rounded-full bg-alert/10 px-1.5 py-0.5 text-[10px] font-bold text-alert">
                          Neg allowed
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-ink-muted">
                      {h.date_range_label || "—"}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-ink-muted">
                      {h.movement_count} rows
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-xs text-ink-muted">
                      {formatDateTimeIST(h.uploaded_at)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Mandatory Negative Stock Confirmation Modal */}
      {showNegModal && preview && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-brand-dark/50 p-4 backdrop-blur-[1px]">
          <div className="card w-full max-w-lg border-alert/40 p-5 space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-alert/10 text-alert">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-lg font-extrabold text-alert">
                  Insufficient Stock Warning
                </h3>
                <p className="text-xs text-ink-muted">
                  Committing this upload will push{" "}
                  <strong>{preview.negativeStockItems.length}</strong> ingredient(s) below{" "}
                  <code>0</code>. Review before proceeding.
                </p>
              </div>
            </div>

            <div className="max-h-60 overflow-y-auto rounded-lg border border-alert/25">
              <table className="w-full text-left text-xs">
                <thead className="bg-alert text-white">
                  <tr>
                    <th className="px-3 py-2">Ingredient</th>
                    <th className="px-3 py-2 text-right">Current</th>
                    <th className="px-3 py-2 text-right">Needed</th>
                    <th className="px-3 py-2 text-right">Projected</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {preview.negativeStockItems.map((n) => (
                    <tr key={n.ingredientId} className="bg-surface">
                      <td className="px-3 py-2 font-semibold text-ink">
                        {n.ingredientName}
                      </td>
                      <td className="px-3 py-2 text-right text-ink-muted">
                        {formatQty(n.currentStock)} {n.unit}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-ink">
                        {formatQty(n.deductionQty)} {n.unit}
                      </td>
                      <td className="px-3 py-2 text-right font-bold text-alert">
                        {formatQty(n.projectedStock)} {n.unit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button
                type="button"
                onClick={() => setShowNegModal(false)}
                className="btn-secondary"
              >
                Cancel Upload
              </button>
              <button
                type="button"
                disabled={committing}
                onClick={() => void executeCommit(true)}
                className="btn-danger"
              >
                {committing && <Loader2 className="h-4 w-4 animate-spin" />}
                Proceed &amp; Allow Negative Stock
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 1-Click Link Unmapped Item to Recipe Modal */}
      {linkingItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-brand-dark/40 p-4 backdrop-blur-[1px]">
          <form onSubmit={saveQuickLink} className="card w-full max-w-md p-5 space-y-4">
            <div className="flex items-start justify-between">
              <div>
                <h3 className="text-lg font-extrabold text-brand-dark">
                  Link to Recipe
                </h3>
                <p className="text-xs text-ink-muted">
                  <span className="uppercase font-bold text-brand">
                    {linkingItem.source}
                  </span>{" "}
                  • {linkingItem.itemName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLinkingItem(null)}
                className="rounded-lg p-1 text-ink-muted hover:bg-canvas"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {ingredients.length === 0 ? (
              <p className="text-xs text-alert">
                Create at least one raw ingredient in Inventory first.
              </p>
            ) : (
              <>
                <div>
                  <label className="field-label" htmlFor="ql-ing">
                    Ingredient
                  </label>
                  <select
                    id="ql-ing"
                    value={linkIngId}
                    onChange={(e) => setLinkIngId(e.target.value)}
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
                <div>
                  <label className="field-label" htmlFor="ql-qty">
                    Qty per unit sold
                  </label>
                  <input
                    id="ql-qty"
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={linkQty}
                    onChange={(e) => setLinkQty(e.target.value)}
                    className="field-input"
                    required
                  />
                  {linkingItem.source === "zomato" &&
                    linkingItem.itemName.toLowerCase().includes("momo") && (
                      <p className="mt-1 text-xs text-brand-light">
                        Momos averaging rule applied: default 6.5 pcs/plate (editable).
                      </p>
                    )}
                </div>
              </>
            )}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setLinkingItem(null)}
                className="btn-secondary flex-1"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingLink || ingredients.length === 0}
                className="btn-primary flex-1"
              >
                {savingLink && <Loader2 className="h-4 w-4 animate-spin" />}
                Save Mapping
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
