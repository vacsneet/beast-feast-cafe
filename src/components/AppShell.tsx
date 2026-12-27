"use client";

import { useState, useCallback } from "react";
import {
  LayoutDashboard,
  Scale,
  Wallet,
  Package,
  UploadCloud,
  ChefHat,
  Settings,
  LogOut,
} from "lucide-react";
import type { SessionUser } from "@/lib/types";
import { Toast, ToastMessage } from "@/components/Toast";
import { DashboardView, NavTab } from "@/components/views/DashboardView";
import { LedgerView } from "@/components/views/LedgerView";
import { PettyCashView } from "@/components/views/PettyCashView";
import { InventoryView } from "@/components/views/InventoryView";
import { UploadView } from "@/components/views/UploadView";
import { RecipesView } from "@/components/views/RecipesView";
import { SettingsView } from "@/components/views/SettingsView";

interface NavItem {
  id: NavTab;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
  ownerOnly: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: "dashboard", label: "Overview", shortLabel: "Home", icon: LayoutDashboard, ownerOnly: true },
  { id: "ledger", label: "Owner Ledger", shortLabel: "Ledger", icon: Scale, ownerOnly: true },
  { id: "petty-cash", label: "Petty Cash", shortLabel: "Cash", icon: Wallet, ownerOnly: false },
  { id: "inventory", label: "Inventory", shortLabel: "Stock", icon: Package, ownerOnly: false },
  { id: "upload", label: "Upload Sales", shortLabel: "Upload", icon: UploadCloud, ownerOnly: true },
  { id: "recipes", label: "Recipes", shortLabel: "Recipes", icon: ChefHat, ownerOnly: true },
  { id: "settings", label: "Settings", shortLabel: "PINs", icon: Settings, ownerOnly: true },
];

export function AppShell({
  user,
  onLogout,
}: {
  user: SessionUser;
  onLogout: () => void;
}) {
  const isOwner = user.role === "owner";
  const visibleNav = NAV_ITEMS.filter((n) => !n.ownerOnly || isOwner);
  const [activeTab, setActiveTab] = useState<NavTab>(
    isOwner ? "dashboard" : "petty-cash"
  );
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const notify = useCallback((type: "success" | "error", text: string) => {
    setToast({ id: Date.now(), type, text });
  }, []);

  const handleLogout = async () => {
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      onLogout();
    }
  };

  return (
    <div className="min-h-screen bg-canvas md:flex">
      {/* Desktop Left Sidebar */}
      <aside className="hidden md:flex md:w-60 md:shrink-0 md:flex-col border-r border-line bg-surface">
        <div className="border-b border-line px-5 py-4">
          <img
            src="/logo.png"
            alt="Beast Feast Café"
            className="h-11 w-auto object-contain"
          />
          <div className="mt-1.5 inline-flex items-center rounded-full bg-brand-soft px-2.5 py-0.5 text-[11px] font-bold text-brand">
            {user.label}
          </div>
        </div>

        <nav className="flex-1 space-y-1 p-3">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-colors ${
                  active
                    ? "bg-brand text-white shadow-sm"
                    : "text-ink-muted hover:bg-brand-soft hover:text-brand-dark"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-line p-3">
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-ink-muted transition-colors hover:bg-alert/10 hover:text-alert"
          >
            <LogOut className="h-4 w-4" />
            Lock / Sign Out
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-h-screen flex-1 flex-col">
        {/* Mobile Sticky Top Header */}
        <header className="sticky top-0 z-30 flex items-center justify-between border-b border-line bg-surface px-4 py-3 md:hidden">
          <div className="flex items-center gap-2.5">
            <img
              src="/logo.png"
              alt="Beast Feast Café"
              className="h-8 w-auto object-contain"
            />
            <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[10px] font-bold text-brand">
              {user.label}
            </span>
          </div>
          <button
            type="button"
            onClick={() => void handleLogout()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-line px-2.5 py-1.5 text-xs font-semibold text-ink-muted hover:bg-alert/10 hover:text-alert"
          >
            <LogOut className="h-3.5 w-3.5" />
            Lock
          </button>
        </header>

        {/* Active View Content */}
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-5 pb-24 md:px-8 md:py-7 md:pb-8">
          {activeTab === "dashboard" && isOwner && (
            <DashboardView onNavigate={setActiveTab} notify={notify} />
          )}
          {activeTab === "ledger" && isOwner && <LedgerView notify={notify} />}
          {activeTab === "petty-cash" && (
            <PettyCashView role={user.role} notify={notify} />
          )}
          {activeTab === "inventory" && (
            <InventoryView role={user.role} notify={notify} />
          )}
          {activeTab === "upload" && isOwner && <UploadView notify={notify} />}
          {activeTab === "recipes" && isOwner && <RecipesView notify={notify} />}
          {activeTab === "settings" && isOwner && <SettingsView notify={notify} />}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 border-t border-line bg-surface pb-safe md:hidden">
        <div
          className={`flex items-stretch ${
            visibleNav.length > 4 ? "overflow-x-auto" : "justify-around"
          }`}
        >
          {visibleNav.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex min-w-[64px] flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-bold transition-colors ${
                  active ? "text-brand" : "text-ink-muted"
                }`}
              >
                <span
                  className={`flex h-7 w-10 items-center justify-center rounded-full ${
                    active ? "bg-brand-soft" : ""
                  }`}
                >
                  <Icon className="h-4 w-4" />
                </span>
                <span className="truncate">{item.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
