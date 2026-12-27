"use client";

import { useState, useCallback, useEffect } from "react";
import { Delete, ShieldCheck, Loader2 } from "lucide-react";
import type { SessionUser } from "@/lib/types";

interface PinLoginProps {
  onSuccess: (user: SessionUser) => void;
}

export function PinLogin({ onSuccess }: PinLoginProps) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [shakeKey, setShakeKey] = useState(0);

  const submitPin = useCallback(
    async (value: string) => {
      if (value.length !== 4 || loading) return;
      setLoading(true);
      setError(null);
      try {
        const res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pin: value }),
        });
        const data = await res.json();
        if (!res.ok) {
          setError(data.error || "Incorrect PIN.");
          setPin("");
          setShakeKey((k) => k + 1);
          return;
        }
        onSuccess({ role: data.role, label: data.label });
      } catch {
        setError("Network error. Please try again.");
        setPin("");
        setShakeKey((k) => k + 1);
      } finally {
        setLoading(false);
      }
    },
    [loading, onSuccess]
  );

  const handleDigit = useCallback(
    (d: string) => {
      if (loading || pin.length >= 4) return;
      setError(null);
      const next = pin + d;
      setPin(next);
      if (next.length === 4) {
        void submitPin(next);
      }
    },
    [loading, pin, submitPin]
  );

  const handleBackspace = useCallback(() => {
    if (loading) return;
    setError(null);
    setPin((p) => p.slice(0, -1));
  }, [loading]);

  const handleClear = useCallback(() => {
    if (loading) return;
    setError(null);
    setPin("");
  }, [loading]);

  // Allow keyboard typing on desktop
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= "0" && e.key <= "9") {
        handleDigit(e.key);
      } else if (e.key === "Backspace") {
        handleBackspace();
      } else if (e.key === "Escape") {
        handleClear();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleDigit, handleBackspace, handleClear]);

  const digits = ["1", "2", "3", "4", "5", "6", "7", "8", "9"];

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="card overflow-hidden">
          {/* Top Brand Strip */}
          <div className="border-b-4 border-brand bg-white px-6 py-7 text-center">
            <img
              src="/logo.png"
              alt="Beast Feast Café"
              className="mx-auto h-20 w-auto object-contain"
            />
            <p className="mt-2.5 text-[11px] font-bold uppercase tracking-[0.14em] text-brand-light">
              Operations • Ledger • Inventory
            </p>
          </div>

          {/* PIN Pad Body */}
          <div className="px-6 py-7">
            <p className="text-center text-sm font-semibold text-ink">
              Enter 4-digit PIN
            </p>
            <p className="mt-0.5 text-center text-xs text-ink-muted">
              Owner or Cafe Associate access
            </p>

            {/* Indicator Dots */}
            <div
              key={shakeKey}
              className={`mt-5 flex items-center justify-center gap-4 ${
                error ? "animate-shake" : ""
              }`}
            >
              {[0, 1, 2, 3].map((i) => {
                const filled = i < pin.length;
                return (
                  <span
                    key={i}
                    className={`h-4 w-4 rounded-full border-2 transition-all duration-150 ${
                      filled
                        ? "scale-110 border-brand bg-brand"
                        : error
                          ? "border-alert bg-alert/10"
                          : "border-line bg-canvas"
                    }`}
                  />
                );
              })}
            </div>

            {/* Status / Error Line */}
            <div className="mt-4 flex min-h-[24px] items-center justify-center text-center text-xs font-semibold">
              {loading ? (
                <span className="inline-flex items-center gap-1.5 text-brand">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Verifying PIN…
                </span>
              ) : error ? (
                <span className="text-alert">{error}</span>
              ) : (
                <span className="inline-flex items-center gap-1 text-ink-muted/80">
                  <ShieldCheck className="h-3.5 w-3.5 text-brand-light" />
                  Server-verified PIN access
                </span>
              )}
            </div>

            {/* Tactile 3x4 Keypad */}
            <div className="mt-5 grid grid-cols-3 gap-3">
              {digits.map((d) => (
                <button
                  key={d}
                  type="button"
                  disabled={loading}
                  onClick={() => handleDigit(d)}
                  className="flex h-16 items-center justify-center rounded-2xl border border-line bg-canvas/70 text-2xl font-bold text-ink transition-all hover:border-brand-light hover:bg-brand-soft active:scale-95 active:bg-brand active:text-white disabled:opacity-50"
                >
                  {d}
                </button>
              ))}
              <button
                type="button"
                disabled={loading || pin.length === 0}
                onClick={handleClear}
                className="flex h-16 items-center justify-center rounded-2xl border border-transparent text-xs font-bold uppercase tracking-wider text-ink-muted transition-colors hover:bg-canvas active:scale-95 disabled:opacity-40"
              >
                Clear
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => handleDigit("0")}
                className="flex h-16 items-center justify-center rounded-2xl border border-line bg-canvas/70 text-2xl font-bold text-ink transition-all hover:border-brand-light hover:bg-brand-soft active:scale-95 active:bg-brand active:text-white disabled:opacity-50"
              >
                0
              </button>
              <button
                type="button"
                disabled={loading || pin.length === 0}
                onClick={handleBackspace}
                aria-label="Delete last digit"
                className="flex h-16 items-center justify-center rounded-2xl border border-transparent text-ink-muted transition-colors hover:bg-canvas active:scale-95 disabled:opacity-40"
              >
                <Delete className="h-6 w-6" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
