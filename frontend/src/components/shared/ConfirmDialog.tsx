import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

interface ConfirmOptions {
  title: string;
  // What will happen, in a sentence or two
  description?: React.ReactNode;
  // The button that goes ahead, e.g. "Delete"
  confirmLabel?: string;
  // Red button, for deletes and other changes that can't be undone
  destructive?: boolean;
}

type Confirm = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<Confirm | null>(null);

// Asks before a destructive action, in place of window.confirm:
//   const confirm = useConfirm();
//   if (!(await confirm({ title: "Delete ...?", destructive: true }))) return;
export function useConfirm(): Confirm {
  const confirm = useContext(ConfirmContext);
  if (!confirm) throw new Error("useConfirm needs <ConfirmProvider>");
  return confirm;
}

// One dialog for the whole app (the browser's <dialog>: modal, Esc closes it)
export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const answer = useRef<((ok: boolean) => void) | null>(null);
  const [options, setOptions] = useState<ConfirmOptions | null>(null);

  const confirm = useCallback<Confirm>((next) => {
    // A second question cancels one still open
    answer.current?.(false);
    setOptions(next);
    return new Promise((resolve) => (answer.current = resolve));
  }, []);

  useEffect(() => {
    if (options && !dialog.current?.open) dialog.current?.showModal();
  }, [options]);

  function close(ok: boolean) {
    dialog.current?.close();
    answer.current?.(ok);
    answer.current = null;
    setOptions(null);
  }

  return (
    <ConfirmContext value={confirm}>
      {children}
      <dialog
        ref={dialog}
        aria-labelledby="confirm-title"
        // Esc
        onCancel={(e) => {
          e.preventDefault();
          close(false);
        }}
        // A click on the backdrop (outside the panel)
        onClick={(e) => e.target === dialog.current && close(false)}
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-lg border border-border bg-card p-0 text-card-foreground shadow-lg backdrop:bg-black/40"
      >
        {options && (
          <div className="space-y-4 p-6">
            <h2 id="confirm-title" className="font-display text-lg font-bold text-foreground">
              {options.title}
            </h2>
            {options.description && (
              <div className="text-sm text-muted-foreground">{options.description}</div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              {/* Cancel has focus, so Enter doesn't delete by accident */}
              <Button variant="outline" autoFocus onClick={() => close(false)}>
                Cancel
              </Button>
              <Button
                variant={options.destructive ? "destructive" : "default"}
                onClick={() => close(true)}
              >
                {options.confirmLabel ?? "Confirm"}
              </Button>
            </div>
          </div>
        )}
      </dialog>
    </ConfirmContext>
  );
}
