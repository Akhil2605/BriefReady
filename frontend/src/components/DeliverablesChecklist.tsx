import { useState } from "react";
import { Check, Copy, Pencil, Plus, Trash2, X } from "lucide-react";
import type { DeliverableItem } from "../types/brief";
import { formatDeliverablesChecklist } from "../utils/formatters";

interface DeliverablesChecklistProps {
  deliverables: DeliverableItem[];
  onChange: (next: DeliverableItem[]) => void;
  onCopySection: (label: string, text: string) => void;
}

export function DeliverablesChecklist({
  deliverables,
  onChange,
  onCopySection,
}: DeliverablesChecklistProps) {
  const [newTitle, setNewTitle] = useState("");
  const [newDescription, setNewDescription] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");

  const total = deliverables.length;
  const completedCount = deliverables.filter((d) => d.completed).length;
  const progressRatio = total > 0 ? completedCount / total : 0;
  const progressPct = Math.round(progressRatio * 100);

  const handleToggle = (id: string) => {
    onChange(
      deliverables.map((d) =>
        d.id === id ? { ...d, completed: !d.completed } : d
      )
    );
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = newTitle.trim();
    if (!cleanTitle) return;
    const item: DeliverableItem = {
      id: `del-${Date.now()}`,
      title: cleanTitle,
      description: newDescription.trim(),
      completed: false,
      source_label: "Client Provided",
    };
    onChange([...deliverables, item]);
    setNewTitle("");
    setNewDescription("");
  };

  const startEdit = (item: DeliverableItem) => {
    setEditingId(item.id);
    setEditTitle(item.title);
    setEditDescription(item.description);
  };

  const saveEdit = (id: string) => {
    const cleanTitle = editTitle.trim();
    if (!cleanTitle) return;
    onChange(
      deliverables.map((d) =>
        d.id === id
          ? { ...d, title: cleanTitle, description: editDescription.trim() }
          : d
      )
    );
    setEditingId(null);
  };

  const handleDelete = (id: string) => {
    onChange(deliverables.filter((d) => d.id !== id));
    if (editingId === id) setEditingId(null);
  };

  return (
    <section aria-labelledby="deliverables-heading" className="br-panel p-5 md:p-6">
      <div
        className="flex flex-wrap items-center justify-between gap-3 pb-4"
        style={{ borderBlockEnd: "1px solid var(--color-border)" }}
      >
        <div>
          <h2 id="deliverables-heading" className="br-section-title">
            Expected deliverables checklist
          </h2>
          <p className="text-sm mt-1" style={{ color: "var(--color-ink-secondary)" }}>
            Track agreed deliverables, edit wording, or add project-specific milestones.
          </p>
        </div>

        <button
          type="button"
          className="br-btn br-btn-secondary"
          onClick={() =>
            onCopySection(
              "Deliverables checklist",
              formatDeliverablesChecklist(deliverables)
            )
          }
        >
          <Copy size={15} strokeWidth={1.5} aria-hidden="true" />
          <span>Copy Checklist</span>
        </button>
      </div>

      {/* Progress */}
      <div className="mt-4">
        <div className="flex items-center justify-between text-sm mb-2">
          <span style={{ color: "var(--color-ink-secondary)" }}>
            Completion progress
          </span>
          <span className="br-mono font-medium" style={{ color: "var(--primary-indigo)" }}>
            {completedCount} of {total} ({progressPct}%)
          </span>
        </div>
        <div
          className="br-progress-track"
          role="progressbar"
          aria-valuenow={progressPct}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Deliverables completion progress"
        >
          <div
            className="br-progress-fill"
            style={{ transform: `scaleX(${progressRatio})` }}
          />
        </div>
      </div>

      {/* Checklist items */}
      {deliverables.length === 0 ? (
        <p className="text-sm py-5" style={{ color: "var(--color-ink-muted)" }}>
          No deliverables yet. Add an item below to build your checklist.
        </p>
      ) : (
        <div className="mt-4 divide-y" style={{ borderColor: "var(--color-border)" }}>
          {deliverables.map((item) => {
            const isEditing = editingId === item.id;
            const checkboxId = `deliverable-check-${item.id}`;

            return (
              <div key={item.id} className="py-3.5">
                {isEditing ? (
                  <div className="space-y-2.5">
                    <div>
                      <label
                        htmlFor={`edit-title-${item.id}`}
                        className="text-xs font-medium block mb-1"
                      >
                        Deliverable title
                      </label>
                      <input
                        id={`edit-title-${item.id}`}
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="br-field text-sm"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`edit-desc-${item.id}`}
                        className="text-xs font-medium block mb-1"
                      >
                        Notes (optional)
                      </label>
                      <input
                        id={`edit-desc-${item.id}`}
                        type="text"
                        value={editDescription}
                        onChange={(e) => setEditDescription(e.target.value)}
                        className="br-field text-sm"
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        className="br-btn br-btn-primary text-xs"
                        onClick={() => saveEdit(item.id)}
                      >
                        <Check size={14} strokeWidth={1.5} aria-hidden="true" />
                        <span>Save</span>
                      </button>
                      <button
                        type="button"
                        className="br-btn br-btn-secondary text-xs"
                        onClick={() => setEditingId(null)}
                      >
                        <X size={14} strokeWidth={1.5} aria-hidden="true" />
                        <span>Cancel</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <input
                        id={checkboxId}
                        type="checkbox"
                        checked={item.completed}
                        onChange={() => handleToggle(item.id)}
                        className="mt-1 h-4 w-4 rounded shrink-0"
                        style={{ accentColor: "var(--royal-indigo)" }}
                      />
                      <div className="min-w-0">
                        <label
                          htmlFor={checkboxId}
                          className={`text-sm font-medium cursor-pointer block ${
                            item.completed ? "line-through opacity-65" : ""
                          }`}
                          style={{ color: "var(--color-ink)" }}
                        >
                          {item.title}
                        </label>
                        {item.description && (
                          <p
                            className="text-xs mt-0.5 br-prose"
                            style={{ color: "var(--color-ink-muted)" }}
                          >
                            {item.description}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        className="br-btn br-btn-ghost"
                        onClick={() => startEdit(item)}
                        aria-label={`Edit deliverable ${item.title}`}
                      >
                        <Pencil size={15} strokeWidth={1.5} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="br-btn br-btn-danger-ghost"
                        onClick={() => handleDelete(item.id)}
                        aria-label={`Delete deliverable ${item.title}`}
                      >
                        <Trash2 size={15} strokeWidth={1.5} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Add item form */}
      <form
        onSubmit={handleAdd}
        className="mt-5 pt-4 br-row-divider grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] md:items-end"
      >
        <div>
          <label
            htmlFor="new-deliverable-title"
            className="text-xs font-medium block mb-1"
            style={{ color: "var(--color-ink)" }}
          >
            Add deliverable
          </label>
          <input
            id="new-deliverable-title"
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="e.g., Approve mobile navigation layout"
            className="br-field text-sm"
          />
        </div>

        <div>
          <label
            htmlFor="new-deliverable-desc"
            className="text-xs font-medium block mb-1"
            style={{ color: "var(--color-ink)" }}
          >
            Completion note (optional)
          </label>
          <input
            id="new-deliverable-desc"
            type="text"
            value={newDescription}
            onChange={(e) => setNewDescription(e.target.value)}
            placeholder="e.g., Signed off by client"
            className="br-field text-sm"
          />
        </div>

        <button
          type="submit"
          disabled={!newTitle.trim()}
          className="br-btn br-btn-secondary"
        >
          <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
          <span>Add Item</span>
        </button>
      </form>
    </section>
  );
}
