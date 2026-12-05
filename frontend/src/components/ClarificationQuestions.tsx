import { useMemo, useState } from "react";
import { Check, Copy, Pencil, Plus, Trash2, X } from "lucide-react";
import type { ClientQuestion, PriorityLevel } from "../types/brief";
import { formatClientQuestions } from "../utils/formatters";
import { rankAndDeduplicateQuestions } from "../utils/readiness";

interface ClarificationQuestionsProps {
  questions: ClientQuestion[];
  onChange: (next: ClientQuestion[]) => void;
  onCopySection: (label: string, text: string) => void;
}

const PRIORITY_GROUPS: PriorityLevel[] = ["Critical", "Important", "Optional"];

function priorityTagClass(priority: PriorityLevel): string {
  if (priority === "Critical") return "br-tag-missing";
  if (priority === "Important") return "br-tag-unclear";
  return "br-tag-neutral";
}

export function ClarificationQuestions({
  questions,
  onChange,
  onCopySection,
}: ClarificationQuestionsProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editQuestion, setEditQuestion] = useState("");
  const [editPriority, setEditPriority] = useState<PriorityLevel>("Important");
  const [editAddresses, setEditAddresses] = useState("");

  const [newQuestion, setNewQuestion] = useState("");
  const [newPriority, setNewPriority] = useState<PriorityLevel>("Important");
  const [newAddresses, setNewAddresses] = useState("");

  const rankedQuestions = useMemo(
    () => rankAndDeduplicateQuestions(questions),
    [questions]
  );

  const startEdit = (q: ClientQuestion) => {
    setEditingId(q.id);
    setEditQuestion(q.question);
    setEditPriority(q.priority);
    setEditAddresses(q.addresses);
  };

  const saveEdit = (id: string) => {
    const cleanQ = editQuestion.trim();
    if (!cleanQ) return;
    onChange(
      rankAndDeduplicateQuestions(
        questions.map((item) =>
          item.id === id
            ? {
                ...item,
                question: cleanQ,
                priority: editPriority,
                addresses: editAddresses.trim() || item.addresses,
              }
            : item
        )
      )
    );
    setEditingId(null);
  };

  const handleDelete = (id: string) => {
    onChange(questions.filter((q) => q.id !== id));
    if (editingId === id) setEditingId(null);
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanQ = newQuestion.trim();
    if (!cleanQ) return;
    const item: ClientQuestion = {
      id: `q-${Date.now()}`,
      question: cleanQ,
      priority: newPriority,
      addresses: newAddresses.trim() || "Scope clarification",
      source_label: "Awaiting Confirmation",
    };
    onChange(rankAndDeduplicateQuestions([...questions, item]));
    setNewQuestion("");
    setNewAddresses("");
  };

  return (
    <section aria-labelledby="questions-heading" className="br-panel p-5 md:p-6">
      <div
        className="flex flex-wrap items-center justify-between gap-3 pb-4"
        style={{ borderBlockEnd: "1px solid var(--color-border)" }}
      >
        <div>
          <h2 id="questions-heading" className="br-section-title">
            Client clarification questions
          </h2>
          <p className="text-sm mt-1" style={{ color: "var(--color-ink-secondary)" }}>
            Prioritized questions linked to missing scope or ambiguous wording. Edit, remove, or copy before sending.
          </p>
        </div>

        <button
          type="button"
          className="br-btn br-btn-secondary shrink-0"
          disabled={rankedQuestions.length === 0}
          onClick={() =>
            onCopySection("All client questions", formatClientQuestions(rankedQuestions))
          }
        >
          <Copy size={15} strokeWidth={1.5} aria-hidden="true" />
          <span>Copy All Questions</span>
        </button>
      </div>

      {rankedQuestions.length === 0 ? (
        <p className="text-sm py-5" style={{ color: "var(--color-ink-muted)" }}>
          No clarification questions currently listed. Add one below if needed.
        </p>
      ) : (
        <div className="mt-4 space-y-6">
          {PRIORITY_GROUPS.map((priority) => {
            const groupItems = rankedQuestions.filter((q) => q.priority === priority);
            if (groupItems.length === 0) return null;

            return (
              <div key={priority}>
                <div className="flex items-center gap-2 mb-2">
                  <span className={`br-tag ${priorityTagClass(priority)}`}>
                    {priority}
                  </span>
                  <span className="text-xs br-mono" style={{ color: "var(--color-ink-muted)" }}>
                    {groupItems.length} question{groupItems.length === 1 ? "" : "s"}
                  </span>
                </div>

                <ul className="divide-y" style={{ borderColor: "var(--color-border)" }}>
                  {groupItems.map((q) => {
                    const isEditing = editingId === q.id;
                    return (
                      <li key={q.id} className="py-3.5">
                        {isEditing ? (
                          <div className="space-y-2.5">
                            <div>
                              <label
                                htmlFor={`edit-q-${q.id}`}
                                className="text-xs font-medium block mb-1"
                              >
                                Question
                              </label>
                              <textarea
                                id={`edit-q-${q.id}`}
                                rows={2}
                                value={editQuestion}
                                onChange={(e) => setEditQuestion(e.target.value)}
                                className="br-field text-sm"
                              />
                            </div>
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                              <div>
                                <label
                                  htmlFor={`edit-prio-${q.id}`}
                                  className="text-xs font-medium block mb-1"
                                >
                                  Priority
                                </label>
                                <select
                                  id={`edit-prio-${q.id}`}
                                  value={editPriority}
                                  onChange={(e) =>
                                    setEditPriority(e.target.value as PriorityLevel)
                                  }
                                  className="br-field text-sm"
                                >
                                  <option value="Critical">Critical</option>
                                  <option value="Important">Important</option>
                                  <option value="Optional">Optional</option>
                                </select>
                              </div>
                              <div>
                                <label
                                  htmlFor={`edit-addr-${q.id}`}
                                  className="text-xs font-medium block mb-1"
                                >
                                  Gap or unclear phrase addressed
                                </label>
                                <input
                                  id={`edit-addr-${q.id}`}
                                  type="text"
                                  value={editAddresses}
                                  onChange={(e) => setEditAddresses(e.target.value)}
                                  className="br-field text-sm"
                                />
                              </div>
                            </div>
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                className="br-btn br-btn-primary text-xs"
                                onClick={() => saveEdit(q.id)}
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
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between min-w-0">
                            <div className="min-w-0 flex-1 space-y-1.5">
                              <p
                                className="text-sm font-medium br-prose break-words"
                                style={{ color: "var(--color-ink)" }}
                              >
                                {q.question}
                              </p>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                  className="br-tag br-tag-neutral br-status-tag break-words"
                                >
                                  Resolves gap: {q.addresses}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                className="br-btn br-btn-ghost"
                                onClick={() =>
                                  onCopySection("Client question", q.question)
                                }
                                aria-label={`Copy question: ${q.question}`}
                              >
                                <Copy size={15} strokeWidth={1.5} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                className="br-btn br-btn-ghost"
                                onClick={() => startEdit(q)}
                                aria-label={`Edit question: ${q.question}`}
                              >
                                <Pencil size={15} strokeWidth={1.5} aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                className="br-btn br-btn-danger-ghost"
                                onClick={() => handleDelete(q.id)}
                                aria-label={`Delete question: ${q.question}`}
                              >
                                <Trash2 size={15} strokeWidth={1.5} aria-hidden="true" />
                              </button>
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      )}

      {/* Add custom question */}
      <form
        onSubmit={handleAdd}
        className="mt-5 pt-4 br-row-divider grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1.4fr)_140px_minmax(0,1fr)_auto] md:items-end"
      >
        <div>
          <label
            htmlFor="new-question-text"
            className="text-xs font-medium block mb-1"
            style={{ color: "var(--color-ink)" }}
          >
            Add clarification question
          </label>
          <input
            id="new-question-text"
            type="text"
            value={newQuestion}
            onChange={(e) => setNewQuestion(e.target.value)}
            placeholder="e.g., Who approves design mockups?"
            className="br-field text-sm"
          />
        </div>

        <div>
          <label
            htmlFor="new-question-priority"
            className="text-xs font-medium block mb-1"
            style={{ color: "var(--color-ink)" }}
          >
            Priority
          </label>
          <select
            id="new-question-priority"
            value={newPriority}
            onChange={(e) => setNewPriority(e.target.value as PriorityLevel)}
            className="br-field text-sm"
          >
            <option value="Critical">Critical</option>
            <option value="Important">Important</option>
            <option value="Optional">Optional</option>
          </select>
        </div>

        <div>
          <label
            htmlFor="new-question-addresses"
            className="text-xs font-medium block mb-1"
            style={{ color: "var(--color-ink)" }}
          >
            Gap addressed
          </label>
          <input
            id="new-question-addresses"
            type="text"
            value={newAddresses}
            onChange={(e) => setNewAddresses(e.target.value)}
            placeholder="e.g., Approval ownership"
            className="br-field text-sm"
          />
        </div>

        <button
          type="submit"
          disabled={!newQuestion.trim()}
          className="br-btn br-btn-secondary"
        >
          <Plus size={16} strokeWidth={1.5} aria-hidden="true" />
          <span>Add Question</span>
        </button>
      </form>
    </section>
  );
}
