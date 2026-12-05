import {
  CheckCircle2,
  Copy,
  ExternalLink,
  GitPullRequestDraft,
  HelpCircle,
  AlertTriangle,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { useEffect, useRef } from "react";
import type { AnalysisResult } from "../types/brief";
import { formatAnalysisFindings } from "../utils/formatters";
import { StatusBadge } from "./StatusBadge";

interface AnalysisResultsProps {
  analysis: AnalysisResult;
  activeItemId: string | null;
  activeQuote: string | null;
  focusTriggerKey?: number;
  onSelectEvidenceItem: (itemId: string, quote: string) => void;
  onCopySection: (label: string, text: string) => void;
}

export function AnalysisResults({
  analysis,
  activeItemId,
  activeQuote,
  focusTriggerKey = 0,
  onSelectEvidenceItem,
  onCopySection,
}: AnalysisResultsProps) {
  const itemRefs = useRef<Map<string, HTMLLIElement>>(new Map());

  useEffect(() => {
    if (!activeItemId || focusTriggerKey === 0) return;
    const el = itemRefs.current.get(activeItemId);
    if (!el) return;
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollIntoView({
      behavior: reducedMotion ? "auto" : "smooth",
      block: "center",
    });
    el.focus({ preventScroll: true });
  }, [activeItemId, focusTriggerKey]);

  const setItemRef = (id: string) => (node: HTMLLIElement | null) => {
    if (node) itemRefs.current.set(id, node);
    else itemRefs.current.delete(id);
  };

  return (
    <section aria-labelledby="findings-heading" className="space-y-6 min-w-0">
      <div className="br-panel p-5 md:p-6 min-w-0">
        <div
          className="flex flex-wrap items-center justify-between gap-3 pb-4"
          style={{ borderBlockEnd: "1px solid var(--color-border)" }}
        >
          <div className="min-w-0">
            <h2 id="findings-heading" className="br-section-title">
              Requirement analysis
            </h2>
            <p className="text-sm mt-1 break-words" style={{ color: "var(--color-ink-secondary)" }}>
              Click any requirement or phrase chip to scroll to and highlight its position in the original request.
            </p>
          </div>
          <button
            type="button"
            className="br-btn br-btn-secondary shrink-0"
            onClick={() =>
              onCopySection("Analysis summary", formatAnalysisFindings(analysis))
            }
          >
            <Copy size={15} strokeWidth={1.5} aria-hidden="true" />
            <span>Copy Analysis</span>
          </button>
        </div>

        {/* 1. Confirmed Requirements */}
        <div className="pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3
              className="flex items-center gap-2 text-base font-semibold break-words"
              style={{ color: "var(--color-confirmed-ink)" }}
            >
              <CheckCircle2 size={18} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
              <span>Confirmed requirements ({analysis.confirmed_requirements.length})</span>
            </h3>
            <StatusBadge status="confirmed" />
          </div>

          {analysis.confirmed_requirements.length === 0 ? (
            <p className="text-sm py-3" style={{ color: "var(--color-ink-muted)" }}>
              No concrete requirements could be verified with direct evidence from the request.
            </p>
          ) : (
            <ul className="divide-y" style={{ borderColor: "var(--color-border)" }}>
              {analysis.confirmed_requirements.map((item) => {
                const isSelected =
                  activeItemId === item.id ||
                  (activeQuote !== null &&
                    activeQuote.trim().toLowerCase() ===
                      item.evidence_quote.trim().toLowerCase());
                const isVerified = item.evidence_verified === true;
                return (
                  <li
                    key={item.id}
                    ref={setItemRef(item.id)}
                    tabIndex={-1}
                    className={`py-3.5 first:pt-1 last:pb-1 br-finding-item ${
                      isSelected ? "br-finding-item-focused" : ""
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p
                        className="text-sm font-semibold br-prose break-words min-w-0 flex-1"
                        style={{ color: "var(--color-ink)" }}
                      >
                        {item.requirement}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge status={item.status ?? "confirmed"} compact />
                        {isVerified && (
                          <span className="br-tag br-tag-confirmed">
                            <ShieldCheck size={12} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
                            <span>Verified in request</span>
                          </span>
                        )}
                      </div>
                    </div>
                    <p
                      className="text-sm mt-1 br-prose break-words"
                      style={{ color: "var(--color-ink-secondary)" }}
                    >
                      {item.explanation}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectEvidenceItem(item.id, item.evidence_quote)}
                        aria-pressed={isSelected}
                        aria-label={`Highlight quotation for ${item.requirement}: ${item.evidence_quote}`}
                        className="inline-flex flex-wrap items-center gap-1.5 rounded px-2.5 py-1.5 text-xs br-mono text-start break-words max-w-full cursor-pointer"
                        style={{
                          backgroundColor: isSelected
                            ? "var(--royal-indigo)"
                            : "var(--lavender)",
                          color: isSelected
                            ? "var(--pure-white)"
                            : "var(--primary-indigo)",
                        }}
                      >
                        <span className="break-words">Evidence: “{item.evidence_quote}”</span>
                        {isVerified &&
                          typeof item.start_offset === "number" &&
                          typeof item.end_offset === "number" &&
                          item.start_offset >= 0 && (
                            <span className="opacity-80">
                              [{item.start_offset}:{item.end_offset}]
                            </span>
                          )}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* 2. Unclear Statements */}
        <div className="pt-6 mt-5 br-row-divider">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3
              className="flex items-center gap-2 text-base font-semibold break-words"
              style={{ color: "var(--color-unclear-ink)" }}
            >
              <HelpCircle size={18} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
              <span>Unclear statements ({analysis.unclear_statements.length})</span>
            </h3>
            <StatusBadge status="unclear" />
          </div>

          {analysis.unclear_statements.length === 0 ? (
            <p className="text-sm py-3" style={{ color: "var(--color-ink-muted)" }}>
              No ambiguous subjective phrases detected.
            </p>
          ) : (
            <ul className="divide-y" style={{ borderColor: "var(--color-border)" }}>
              {analysis.unclear_statements.map((item) => {
                const isSelected =
                  activeItemId === item.id ||
                  (activeQuote !== null &&
                    activeQuote.trim().toLowerCase() === item.phrase.trim().toLowerCase());
                const isVerified = item.evidence_verified === true;
                return (
                  <li
                    key={item.id}
                    ref={setItemRef(item.id)}
                    tabIndex={-1}
                    className={`py-3.5 first:pt-1 last:pb-1 br-finding-item ${
                      isSelected ? "br-finding-item-focused" : ""
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectEvidenceItem(item.id, item.phrase)}
                        aria-pressed={isSelected}
                        aria-label={`Highlight unclear phrase in original request: ${item.phrase}`}
                        className="text-sm font-semibold underline decoration-dotted text-start break-words min-w-0 cursor-pointer"
                        style={{ color: "var(--color-unclear-ink)" }}
                      >
                        “{item.phrase}”
                      </button>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusBadge status={item.status ?? "unclear"} compact />
                        {isVerified && (
                          <span className="br-tag br-tag-confirmed">
                            <ShieldCheck size={12} strokeWidth={1.75} className="shrink-0" aria-hidden="true" />
                            <span>Verified in request</span>
                          </span>
                        )}
                      </div>
                    </div>
                    <p
                      className="text-sm mt-1 br-prose break-words"
                      style={{ color: "var(--color-ink-secondary)" }}
                    >
                      <strong className="font-medium">Why ambiguous:</strong> {item.why_ambiguous}
                    </p>
                    <p className="text-sm mt-1 br-prose break-words" style={{ color: "var(--color-ink)" }}>
                      <strong className="font-medium">Clarification needed:</strong> {item.clarification_required}
                    </p>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {/* 3. Missing Information */}
        <div className="pt-6 mt-5 br-row-divider">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3
              className="flex items-center gap-2 text-base font-semibold break-words"
              style={{ color: "var(--color-missing-ink)" }}
            >
              <AlertTriangle size={18} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
              <span>Missing information ({analysis.missing_information.length})</span>
            </h3>
            <StatusBadge status="missing" />
          </div>

          {analysis.missing_information.length === 0 ? (
            <p className="text-sm py-3" style={{ color: "var(--color-ink-muted)" }}>
              No critical missing information detected for this project scope.
            </p>
          ) : (
            <ul className="divide-y" style={{ borderColor: "var(--color-border)" }}>
              {analysis.missing_information.map((item) => (
                <li key={item.id} className="py-3.5 first:pt-1 last:pb-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p
                      className="text-sm font-semibold break-words min-w-0 flex-1"
                      style={{ color: "var(--color-ink)" }}
                    >
                      {item.topic}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`br-tag ${
                          item.impact === "Critical"
                            ? "br-tag-missing"
                            : item.impact === "Important"
                              ? "br-tag-unclear"
                              : "br-tag-neutral"
                        }`}
                      >
                        {item.impact}
                      </span>
                      <StatusBadge status={item.status ?? "missing"} compact />
                    </div>
                  </div>
                  <p
                    className="text-sm mt-1 br-prose break-words"
                    style={{ color: "var(--color-ink-secondary)" }}
                  >
                    {item.why_needed}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* 4. Assumed / Pending Decisions */}
        <div className="pt-6 mt-5 br-row-divider">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3
              className="flex items-center gap-2 text-base font-semibold break-words"
              style={{ color: "var(--primary-indigo)" }}
            >
              <GitPullRequestDraft size={18} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
              <span>Assumed & pending decisions ({analysis.pending_decisions.length})</span>
            </h3>
            <StatusBadge status="assumed" />
          </div>

          {analysis.pending_decisions.length === 0 ? (
            <p className="text-sm py-3" style={{ color: "var(--color-ink-muted)" }}>
              No pending assumptions or approval decisions identified.
            </p>
          ) : (
            <ul className="divide-y" style={{ borderColor: "var(--color-border)" }}>
              {analysis.pending_decisions.map((item) => (
                <li key={item.id} className="py-3.5 first:pt-1 last:pb-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p
                      className="text-sm font-semibold break-words min-w-0 flex-1"
                      style={{ color: "var(--color-ink)" }}
                    >
                      {item.decision}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge status={item.status ?? "assumed"} compact />
                      <span className="br-tag br-tag-neutral">{item.owner}</span>
                    </div>
                  </div>
                  <p
                    className="text-sm mt-1 br-prose break-words"
                    style={{ color: "var(--color-ink-secondary)" }}
                  >
                    {item.options_or_context}
                  </p>
                  {item.evidence_quote && (
                    <p className="text-xs mt-1.5 break-words" style={{ color: "var(--color-ink-muted)" }}>
                      Unverified quotation: “{item.evidence_quote}”
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* 5. Potential Scope Risks */}
        <div className="pt-6 mt-5 br-row-divider">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3
              className="flex items-center gap-2 text-base font-semibold break-words"
              style={{ color: "var(--color-ink)" }}
            >
              <ShieldAlert size={18} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
              <span>Potential scope risks ({analysis.project_risks.length})</span>
            </h3>
            <span className="br-tag br-tag-neutral">AI Suggested</span>
          </div>

          {analysis.project_risks.length === 0 ? (
            <p className="text-sm py-3" style={{ color: "var(--color-ink-muted)" }}>
              No additional scope risks flagged.
            </p>
          ) : (
            <ul className="divide-y" style={{ borderColor: "var(--color-border)" }}>
              {analysis.project_risks.map((risk) => (
                <li key={risk.id} className="py-3.5 first:pt-1 last:pb-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p
                      className="text-sm font-semibold break-words min-w-0 flex-1"
                      style={{ color: "var(--color-ink)" }}
                    >
                      {risk.risk}
                    </p>
                    <span
                      className={`br-tag ${
                        risk.severity === "High"
                          ? "br-tag-missing"
                          : risk.severity === "Medium"
                            ? "br-tag-unclear"
                            : "br-tag-neutral"
                      }`}
                    >
                      {risk.severity} risk
                    </span>
                  </div>
                  <p
                    className="text-sm mt-1 br-prose break-words"
                    style={{ color: "var(--color-ink-secondary)" }}
                  >
                    {risk.reason}
                  </p>
                  <p className="text-sm mt-1 br-prose break-words" style={{ color: "var(--color-ink)" }}>
                    <strong className="font-medium">Mitigation:</strong> {risk.mitigation}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* 6. External References */}
        {analysis.external_references.length > 0 && (
          <div className="pt-6 mt-5 br-row-divider">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-base font-semibold" style={{ color: "var(--primary-indigo)" }}>
                External references ({analysis.external_references.length})
              </h3>
              <span className="br-tag br-tag-pending">External Reference</span>
            </div>
            <p className="text-xs mb-3 break-words" style={{ color: "var(--color-ink-muted)" }}>
              Retrieved externally during analysis. These references inform suggestions and require user approval before becoming project requirements.
            </p>
            <ul className="divide-y" style={{ borderColor: "var(--color-border)" }}>
              {analysis.external_references.map((ref, idx) => (
                <li key={`${ref.url}-${idx}`} className="py-3 first:pt-1 last:pb-1">
                  <a
                    href={ref.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-sm font-medium underline break-words"
                    style={{ color: "var(--royal-indigo)" }}
                  >
                    <span>{ref.title}</span>
                    <ExternalLink size={14} strokeWidth={1.5} className="shrink-0" aria-hidden="true" />
                  </a>
                  {ref.cited_text && (
                    <p
                      className="text-xs mt-1 br-prose break-words"
                      style={{ color: "var(--color-ink-secondary)" }}
                    >
                      {ref.cited_text}
                    </p>
                  )}
                  {ref.retrieved_at && (
                    <p className="text-xs br-mono mt-1" style={{ color: "var(--color-ink-muted)" }}>
                      Retrieved {new Date(ref.retrieved_at).toLocaleString()}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
