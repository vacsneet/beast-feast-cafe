"use client";

import { useState, useEffect } from "react";
import { Loader2 } from "lucide-react";
import type { SessionUser } from "@/lib/types";
import { PinLogin } from "@/components/PinLogin";
import { AppShell } from "@/components/AppShell";

export default function HomePage() {
  const [user, setUser] = useState<SessionUser | null>(null);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/auth/me");
        if (res.ok) {
          const data = await res.json();
          if (active && data.authenticated) {
            setUser({ role: data.role, label: data.label });
          }
        }
      } catch {
        // show login
      } finally {
        if (active) setChecking(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <div className="flex items-center gap-2 text-sm font-semibold text-brand">
          <Loader2 className="h-5 w-5 animate-spin" />
          Loading Beast Feast Café…
        </div>
      </div>
    );
  }

  if (!user) {
    return <PinLogin onSuccess={setUser} />;
  }

  return <AppShell user={user} onLogout={() => setUser(null)} />;
}
