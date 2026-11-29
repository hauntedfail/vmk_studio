import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AlertTriangle, X } from "lucide-react";

export type DialogTone = "default" | "warning" | "danger";

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description?: ReactNode;
  bullets?: string[];
  warning?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: DialogTone;
  onConfirm: () => void;
  onCancel: () => void;
}

const CONFIRM_BTN_CLS: Record<DialogTone, string> = {
  default: "bg-[#FC4C01] text-white hover:opacity-90",
  warning: "bg-amber-500 text-black hover:bg-amber-400",
  danger: "bg-red-600 text-white hover:bg-red-500",
};

export const ConfirmDialog = ({
  open,
  title,
  description,
  bullets,
  warning,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  tone = "default",
  onConfirm,
  onCancel,
}: ConfirmDialogProps) => {
  const confirmBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    confirmBtnRef.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onCancel]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[2px] p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="vmk-confirm-dialog-title"
        className="w-full max-w-md rounded-2xl bg-surface border border-border shadow-2xl overflow-hidden"
      >
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {tone !== "default" && (
              <AlertTriangle
                className={`w-4 h-4 shrink-0 ${
                  tone === "danger" ? "text-red-400" : "text-amber-400"
                }`}
              />
            )}
            <h3
              id="vmk-confirm-dialog-title"
              className="text-sm font-semibold text-foreground leading-snug"
            >
              {title}
            </h3>
          </div>
          <button
            type="button"
            aria-label="Close dialog"
            onClick={onCancel}
            className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pb-5 space-y-3 text-xs text-muted-foreground">
          {description && <div className="leading-relaxed">{description}</div>}

          {warning && (
            <div className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/35 text-amber-300 leading-relaxed">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>{warning}</div>
            </div>
          )}

          {bullets && bullets.length > 0 && (
            <ul className="space-y-1.5 rounded-xl bg-recess border border-border p-3 text-foreground/85">
              {bullets.map((item) => (
                <li key={item} className="flex items-start gap-2 leading-relaxed">
                  <span className="text-[#FC4C01] select-none">•</span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onCancel}
              className="h-8 px-3.5 rounded-lg bg-recess border border-border text-xs font-medium text-foreground hover:bg-muted"
            >
              {cancelLabel}
            </button>
            <button
              ref={confirmBtnRef}
              type="button"
              onClick={onConfirm}
              className={`h-8 px-4 rounded-lg text-xs font-medium transition-opacity ${CONFIRM_BTN_CLS[tone]}`}
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

export interface PromptDialogProps {
  open: boolean;
  title: string;
  description?: string;
  defaultValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onSubmit: (value: string) => void;
  onCancel: () => void;
}

export const PromptDialog = ({
  open,
  title,
  description,
  defaultValue = "",
  placeholder,
  confirmLabel = "Save",
  cancelLabel = "Cancel",
  onSubmit,
  onCancel,
}: PromptDialogProps) => {
  const [value, setValue] = useState(defaultValue);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setValue(defaultValue);
    const id = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, defaultValue, onCancel]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[2px] p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby="vmk-prompt-dialog-title"
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(value);
        }}
        className="w-full max-w-md rounded-2xl bg-surface border border-border shadow-2xl overflow-hidden"
      >
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
          <h3
            id="vmk-prompt-dialog-title"
            className="text-sm font-semibold text-foreground leading-snug"
          >
            {title}
          </h3>
          <button
            type="button"
            aria-label="Close dialog"
            onClick={onCancel}
            className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-5 pb-5 space-y-3 text-xs text-muted-foreground">
          {description && <p className="leading-relaxed">{description}</p>}
          <input
            ref={inputRef}
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={placeholder}
            className="w-full h-9 px-3 rounded-lg bg-recess border border-border text-xs font-mono text-foreground focus:outline-none focus:border-[#FC4C01]"
          />
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onCancel}
              className="h-8 px-3.5 rounded-lg bg-recess border border-border text-xs font-medium text-foreground hover:bg-muted"
            >
              {cancelLabel}
            </button>
            <button
              type="submit"
              className="h-8 px-4 rounded-lg bg-[#FC4C01] text-white text-xs font-medium hover:opacity-90"
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </form>
    </div>,
    document.body
  );
};
