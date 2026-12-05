import { useState } from "react";
import { Copy, Loader2, RefreshCw } from "lucide-react";
import type { BriefSectionKey, ProjectBrief } from "../types/brief";
import { BRIEF_SECTION_META, formatBriefSectionText } from "../utils/formatters";

interface ProjectBriefEditorProps {
  brief: ProjectBrief;
  regeneratingKey: BriefSectionKey | null;
  onUpdateField: (key: BriefSectionKey, value: string) => void;
  onRegenerateSection: (key: BriefSectionKey) => Promise<void>;
  onCopySection: (label: string, text: string) => void;
  onCopyCompleteBrief: () => void;
}

export function ProjectBriefEditor({
  brief,
  regeneratingKey,
  onUpdateField,
  onRegenerateSection,
  onCopySection,
  onCopyCompleteBrief,
}: ProjectBriefEditorProps) {
  const [editedFields, setEditedFields] = useState<Record<string, boolean>>({});

  return (
    <section aria-labelledby="brief-editor-heading" className="br-panel p-5 md:p-6">
      <div
        className="flex flex-wrap items-center justify-between gap-3 pb-4"
        style={{ borderBlockEnd: "1px solid var(--color-border)" }}
      >
        <div>
          <h2 id="brief-editor-heading" className="br-section-title">
            Editable project brief
          </h2>
          <p className="text-sm mt-1" style={{ color: "var(--color-ink-secondary)" }}>
            Edit any field directly. Regenerating one section preserves your edits in all other sections.
          </p>
        </div>

        <button
          type="button"
          className="br-btn br-btn-primary"
          onClick={onCopyCompleteBrief}
        >
          <Copy size={15} strokeWidth={1.5} aria-hidden="true" />
          <span>Copy Complete Brief</span>
        </button>
      </div>

      <div className="divide-y" style={{ borderColor: "var(--color-border)" }}>
        {BRIEF_SECTION_META.map((section) => {
          const val = brief[section.key] ?? "Not specified";
          const isUnresolved =
            brief.unresolved_fields.includes(section.key) ||
            val.toLowerCase().includes("not specified");
          const isRegenerating = regeneratingKey === section.key;
          const fieldId = `brief-field-${section.key}`;
          const isShortField = section.key === "project_title" || section.key === "timeline";

          return (
            <div key={section.key} className="py-5 first:pt-4 last:pb-1">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label
                    htmlFor={fieldId}
                    className="text-sm font-semibold"
                    style={{ color: "var(--color-ink)" }}
                  >
                    {section.number}. {section.label}
                  </label>

                  {isUnresolved && (
                    <span className="br-tag br-tag-unclear">Unresolved</span>
                  )}

                  {editedFields[section.key] && (
                    <span className="br-tag br-tag-neutral">Edited</span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    className="br-btn br-btn-ghost text-xs"
                    disabled={isRegenerating || regeneratingKey !== null}
                    onClick={() => {
                      setEditedFields((prev) => ({ ...prev, [section.key]: false }));
                      void onRegenerateSection(section.key);
                    }}
                    aria-label={`Regenerate ${section.label}`}
                  >
                    {isRegenerating ? (
                      <>
                        <Loader2 size={14} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />
                        <span>Regenerating…</span>
                      </>
                    ) : (
                      <>
                        <RefreshCw size={14} strokeWidth={1.5} aria-hidden="true" />
                        <span>Regenerate</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    className="br-btn br-btn-ghost text-xs"
                    onClick={() =>
                      onCopySection(
                        section.label,
                        formatBriefSectionText(section.label, val)
                      )
                    }
                    aria-label={`Copy ${section.label}`}
                  >
                    <Copy size={14} strokeWidth={1.5} aria-hidden="true" />
                    <span>Copy</span>
                  </button>
                </div>
              </div>

              <p className="text-xs mb-2" style={{ color: "var(--color-ink-muted)" }}>
                {section.helper}
              </p>

              {isShortField ? (
                <input
                  id={fieldId}
                  type="text"
                  value={val}
                  onChange={(e) => {
                    setEditedFields((prev) => ({ ...prev, [section.key]: true }));
                    onUpdateField(section.key, e.target.value);
                  }}
                  className="br-field text-sm"
                />
              ) : (
                <textarea
                  id={fieldId}
                  rows={val.includes("\n") || val.length > 120 ? 4 : 2}
                  value={val}
                  onChange={(e) => {
                    setEditedFields((prev) => ({ ...prev, [section.key]: true }));
                    onUpdateField(section.key, e.target.value);
                  }}
                  className="br-field text-sm resize-y"
                />
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
