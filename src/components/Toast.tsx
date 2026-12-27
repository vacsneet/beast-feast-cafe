"use client";

import { useEffect } from "react";
import { CheckCircle2, AlertCircle, X } from "lucide-react";

export interface ToastMessage {
  id: number;
  type: "success" | "error";
  text: string;
}

export function Toast({
  toast,
  onDismiss,
}: {
  toast: ToastMessage | null;
  onDismiss: () => void;
}) {
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(onDismiss, 3600);
    return () => clearTimeout(t);
  }, [toast, onDismiss]);

  if (!toast) return null;

  const isSuccess = toast.type === "success";
  return (
    <div className="fixed bottom-20 left-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 md:bottom-6">
      <div
        className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-sm font-medium shadow-lg ${
          isSuccess
            ? "border-positive/30 bg-surface text-ink"
            : "border-alert/30 bg-surface text-ink"
        }`}
        role="status"
      >
        {isSuccess ? (
          <CheckCircle2 className="h-5 w-5 shrink-0 text-positive" />
        ) : (
          <AlertCircle className="h-5 w-5 shrink-0 text-alert" />
        )}
        <span className="flex-1">{toast.text}</span>
        <button
          type="button"
          onClick={onDismiss}
          className="rounded-md p-1 text-ink-muted hover:bg-canvas"
          aria-label="Dismiss notification"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
