import { useEffect, useRef } from "react";

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  cancelLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  cancelLabel = "Keep workspace",
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  const handleClose = () => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const action = dialog.returnValue;
    dialog.returnValue = "";
    if (action === "confirm") {
      onConfirm();
    } else {
      onCancel();
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="br-dialog"
      aria-labelledby="confirm-dialog-title"
      onClose={handleClose}
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
    >
      <h1 id="confirm-dialog-title" className="text-lg font-semibold mb-2">
        {title}
      </h1>
      <p className="text-sm mb-6" style={{ color: "var(--color-ink-secondary)" }}>
        {message}
      </p>
      <form method="dialog" className="flex flex-wrap justify-end gap-3">
        <button
          type="submit"
          value="cancel"
          autoFocus
          className="br-btn br-btn-secondary"
        >
          {cancelLabel}
        </button>
        <button
          type="submit"
          value="confirm"
          className="br-btn br-btn-primary"
        >
          {confirmLabel}
        </button>
      </form>
    </dialog>
  );
}
