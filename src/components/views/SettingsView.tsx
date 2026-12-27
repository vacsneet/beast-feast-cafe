"use client";

import { useState } from "react";
import { KeyRound, ShieldCheck, Loader2, Database } from "lucide-react";

interface SettingsViewProps {
  notify: (type: "success" | "error", text: string) => void;
}

export function SettingsView({ notify }: SettingsViewProps) {
  const [ownerPin, setOwnerPin] = useState("");
  const [staffPin, setStaffPin] = useState("");
  const [savingRole, setSavingRole] = useState<"owner" | "staff" | null>(null);

  const updatePin = async (targetRole: "owner" | "staff", value: string) => {
    if (!/^\d{4}$/.test(value)) {
      notify("error", "PIN must be exactly 4 digits.");
      return;
    }
    setSavingRole(targetRole);
    try {
      const res = await fetch("/api/auth/pin", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetRole, newPin: value }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to update PIN.");
      notify("success", data.message || "PIN updated.");
      if (targetRole === "owner") setOwnerPin("");
      else setStaffPin("");
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Update failed.");
    } finally {
      setSavingRole(null);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-xl font-extrabold text-brand-dark">Settings</h2>
        <p className="text-sm text-ink-muted">
          Manage 4-digit login PINs for Owner and Cafe Associate roles.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {/* Owner PIN */}
        <div className="card p-5 space-y-3">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-brand" />
            <h3 className="text-sm font-bold text-ink">Owner Master PIN</h3>
          </div>
          <p className="text-xs text-ink-muted">
            Grants full access to Ledger, Analytics, Uploads, Recipes, Inventory, and Settings.
          </p>
          <div className="flex gap-2">
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              placeholder="New 4-digit PIN"
              value={ownerPin}
              onChange={(e) => setOwnerPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
              className="field-input tracking-widest"
            />
            <button
              type="button"
              disabled={savingRole !== null || ownerPin.length !== 4}
              onClick={() => void updatePin("owner", ownerPin)}
              className="btn-primary shrink-0"
            >
              {savingRole === "owner" && <Loader2 className="h-4 w-4 animate-spin" />}
              Update
            </button>
          </div>
        </div>

        {/* Staff PIN */}
        <div className="card p-5 space-y-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-brand" />
            <h3 className="text-sm font-bold text-ink">Cafe Associate (Staff) PIN</h3>
          </div>
          <p className="text-xs text-ink-muted">
            Shared PIN for staff. Restricted to today&apos;s Petty Cash and Manual Stock
            adjustments.
          </p>
          <div className="flex gap-2">
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              placeholder="New 4-digit PIN"
              value={staffPin}
              onChange={(e) => setStaffPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
              className="field-input tracking-widest"
            />
            <button
              type="button"
              disabled={savingRole !== null || staffPin.length !== 4}
              onClick={() => void updatePin("staff", staffPin)}
              className="btn-primary shrink-0"
            >
              {savingRole === "staff" && <Loader2 className="h-4 w-4 animate-spin" />}
              Update
            </button>
          </div>
        </div>
      </div>

      {/* Info card */}
      <div className="card p-5 space-y-2">
        <div className="flex items-center gap-2 text-sm font-bold text-ink">
          <Database className="h-4 w-4 text-brand" />
          Security &amp; Deployment Notes
        </div>
        <ul className="list-disc pl-5 text-xs text-ink-muted space-y-1">
          <li>
            All PINs are hashed with salted <code>scrypt</code> and verified server-side
            against Neon PostgreSQL (<code>app_users</code>).
          </li>
          <li>
            When deploying to Vercel, add <code>DATABASE_URL</code> (with{" "}
            <code>?sslmode=require</code>) and <code>SESSION_SECRET</code> in Project
            Settings → Environment Variables.
          </li>
          <li>
            Never commit <code>.env.local</code> or <code>neon.env</code> to GitHub (both
            are already excluded in <code>.gitignore</code>).
          </li>
        </ul>
      </div>
    </div>
  );
}
