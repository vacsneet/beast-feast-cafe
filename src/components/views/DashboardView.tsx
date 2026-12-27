"use client";

import { useState, useEffect, useCallback } from "react";
import {
  AlertTriangle,
  Scale,
  Wallet,
  Package,
  Upload,
  ArrowUpRight,
  Loader2,
  ChefHat,
} from "lucide-react";
import { formatDateShort, formatINR, formatQty } from "@/lib/dates";

export type NavTab =
  | "dashboard"
  | "ledger"
  | "petty-cash"
  | "inventory"
  | "upload"
  | "recipes"
  | "settings";

interface AnalyticsData {
  today: string;
  ledger: {
    personal_to_cafe: number;
    cafe_to_personal: number;
    net_balance: number;
  };
  pettyCash: {
    today_total: number;
    week_total: number;
    month_total: number;
  };
  topPettyItems: Array<{ item_name: string; total_amount: number; count: number }>;
  lowStockItems: Array<{
    id: number;
    name: string;
    unit: string;
    current_stock: number;
    reorder_level: number;
  }>;
  inventoryStats: { total: number; negative_count: number };
  mappedRecipeCount: number;
  recentUploads: Array<{
    id: number;
    source: string;
    filename: string;
    date_range_label: string | null;
    allow_negative: boolean;
    uploaded_at: string;
  }>;
  recentMovements: Array<{
    id: number;
    ingredient_name: string;
    category: string | null;
    unit: string;
    movement_date: string;
    change_qty: number;
    price: number | null;
    reason: string;
    actor: string;
    note: string | null;
    created_at: string;
  }>;
}

export function DashboardView({
  onNavigate,
  notify,
}: {
  onNavigate: (tab: NavTab) => void;
  notify: (type: "success" | "error", text: string) => void;
}) {
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/analytics");
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Failed to load dashboard.");
      setData(json);
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Load failed.");
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 py-20 text-sm text-ink-muted">
        <Loader2 className="h-5 w-5 animate-spin text-brand" />
        Loading cafe overview…
      </div>
    );
  }

  if (!data) return null;

  const net = data.ledger.net_balance;
  const maxTopAmt = Math.max(
    1,
    ...data.topPettyItems.map((t) => Number(t.total_amount || 0))
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold text-brand-dark">
            Cafe Overview
          </h2>
          <p className="text-sm text-ink-muted">
            Live snapshot across ledger, petty cash, stock alerts, and sales uploads.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onNavigate("inventory")}
            className="btn-secondary"
          >
            <Package className="h-4 w-4 text-brand" />
            Add / Remove Stock
          </button>
          <button
            type="button"
            onClick={() => onNavigate("upload")}
            className="btn-primary"
          >
            <Upload className="h-4 w-4" />
            Upload Sales Report
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => onNavigate("ledger")}
          className="card p-4 text-left transition-colors hover:border-brand-light bg-brand text-white border-brand"
        >
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-white/80">
            <span>Net Ledger</span>
            <Scale className="h-4 w-4" />
          </div>
          <div className="mt-2 text-2xl font-extrabold">
            {formatINR(Math.abs(net))}
          </div>
          <div className="mt-1 text-xs text-white/85">
            {net > 0 ? "Cafe owes Owner" : net < 0 ? "Owner owes Cafe" : "Settled (₹0)"}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("petty-cash")}
          className="card p-4 text-left transition-colors hover:border-brand-light"
        >
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-ink-muted">
            <span>Petty Cash (Today)</span>
            <Wallet className="h-4 w-4 text-brand" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-brand-dark">
            {formatINR(data.pettyCash.today_total)}
          </div>
          <div className="mt-1 text-xs text-ink-muted">
            7d: {formatINR(data.pettyCash.week_total)} • Month:{" "}
            {formatINR(data.pettyCash.month_total)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("inventory")}
          className="card p-4 text-left transition-colors hover:border-brand-light"
        >
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-ink-muted">
            <span>Low-Stock Alerts</span>
            <AlertTriangle
              className={`h-4 w-4 ${
                data.lowStockItems.length > 0 ? "text-alert" : "text-positive"
              }`}
            />
          </div>
          <div
            className={`mt-2 text-2xl font-extrabold ${
              data.lowStockItems.length > 0 ? "text-alert" : "text-positive"
            }`}
          >
            {data.lowStockItems.length}
          </div>
          <div className="mt-1 text-xs text-ink-muted">
            {data.inventoryStats.total} ingredients tracked
            {data.inventoryStats.negative_count > 0
              ? ` • ${data.inventoryStats.negative_count} negative`
              : ""}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate("recipes")}
          className="card p-4 text-left transition-colors hover:border-brand-light"
        >
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-ink-muted">
            <span>Mapped Recipes</span>
            <ChefHat className="h-4 w-4 text-brand" />
          </div>
          <div className="mt-2 text-2xl font-extrabold text-brand-dark">
            {data.mappedRecipeCount}
          </div>
          <div className="mt-1 text-xs text-ink-muted">
            Active POS &amp; Zomato BOM links
          </div>
        </button>
      </div>

      {/* Middle 2-column grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Low Stock Alerts */}
        <div className="card p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-bold text-ink">
              <Package className="h-4 w-4 text-brand" />
              Low-Stock Alerts
            </h3>
            <button
              type="button"
              onClick={() => onNavigate("inventory")}
              className="inline-flex items-center gap-1 text-xs font-bold text-brand hover:underline"
            >
              Manage <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>
          {data.lowStockItems.length === 0 ? (
            <p className="rounded-lg bg-canvas px-4 py-6 text-center text-xs text-ink-muted">
              All tracked ingredients are above their reorder levels.
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {data.lowStockItems.slice(0, 8).map((item) => (
                <li key={item.id} className="flex items-center justify-between py-2.5 text-sm">
                  <div>
                    <div className="font-semibold text-ink">{item.name}</div>
                    <div className="text-xs text-ink-muted">
                      Reorder at {formatQty(item.reorder_level)} {item.unit}
                    </div>
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                      item.current_stock < 0
                        ? "bg-alert/10 text-alert"
                        : "bg-brand-soft text-brand"
                    }`}
                  >
                    {formatQty(item.current_stock)} {item.unit}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Top Petty Cash Items this month */}
        <div className="card p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-bold text-ink">
              <Wallet className="h-4 w-4 text-brand" />
              Top Petty Cash Items (This Month)
            </h3>
            <button
              type="button"
              onClick={() => onNavigate("petty-cash")}
              className="inline-flex items-center gap-1 text-xs font-bold text-brand hover:underline"
            >
              View all <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>
          {data.topPettyItems.length === 0 ? (
            <p className="rounded-lg bg-canvas px-4 py-6 text-center text-xs text-ink-muted">
              No petty cash expenses recorded this month yet.
            </p>
          ) : (
            <div className="space-y-3">
              {data.topPettyItems.map((it) => {
                const pct = Math.max(4, Math.round((it.total_amount / maxTopAmt) * 100));
                return (
                  <div key={it.item_name}>
                    <div className="mb-1 flex items-center justify-between text-xs">
                      <span className="font-semibold text-ink">
                        {it.item_name}{" "}
                        <span className="text-ink-muted">({it.count}×)</span>
                      </span>
                      <span className="font-bold text-brand-dark">
                        {formatINR(it.total_amount)}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-canvas">
                      <div
                        className="h-full rounded-full bg-brand"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Bottom 2-column grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Recent Uploads */}
        <div className="card p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold text-ink">Recent Sales Uploads</h3>
            <button
              type="button"
              onClick={() => onNavigate("upload")}
              className="inline-flex items-center gap-1 text-xs font-bold text-brand hover:underline"
            >
              History <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>
          {data.recentUploads.length === 0 ? (
            <p className="rounded-lg bg-canvas px-4 py-6 text-center text-xs text-ink-muted">
              No POS or Zomato reports uploaded yet.
            </p>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {data.recentUploads.map((u) => (
                <li key={u.id} className="flex items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-ink">{u.filename}</div>
                    <div className="text-xs text-ink-muted">
                      {u.date_range_label || "No date label"} •{" "}
                      {formatDateShort(u.uploaded_at)}
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-bold uppercase text-brand">
                    {u.source}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Recent Stock Movements */}
        <div className="card p-4 sm:p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold text-ink">Recent Stock Activity</h3>
            <button
              type="button"
              onClick={() => onNavigate("inventory")}
              className="inline-flex items-center gap-1 text-xs font-bold text-brand hover:underline"
            >
              Audit log <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>
          {data.recentMovements.length === 0 ? (
            <p className="rounded-lg bg-canvas px-4 py-6 text-center text-xs text-ink-muted">
              No stock movements logged yet.
            </p>
          ) : (
            <ul className="divide-y divide-line text-sm">
              {data.recentMovements.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-2 py-2.5">
                  <div>
                    <div className="font-semibold text-ink">
                      {m.ingredient_name}
                      {m.category && (
                        <span className="ml-1.5 text-[11px] font-normal text-ink-muted">
                          • {m.category}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-ink-muted">
                      {m.actor} • {formatDateShort(m.movement_date)}
                      {m.reason === "manual_add" && m.price !== null
                        ? ` • ${formatINR(m.price)}`
                        : ""}
                    </div>
                  </div>
                  <span
                    className={`font-bold ${
                      m.change_qty >= 0 ? "text-positive" : "text-alert"
                    }`}
                  >
                    {m.change_qty >= 0 ? "+" : ""}
                    {formatQty(m.change_qty)} {m.unit}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
