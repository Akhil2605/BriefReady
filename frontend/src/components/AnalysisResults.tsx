import {
  CheckCircle2,
  Copy,
  ExternalLink,
  GitPullRequestDraft,
  HelpCircle,
  AlertTriangle,
  ShieldAlert,
} from "lucide-react";
import type { AnalysisResult } from "../types/brief";
import { formatAnalysisFindings } from "../utils/formatters";

interface AnalysisResultsProps {
  analysis: AnalysisResult;
  activeQuote: string | null;
  onSelectQuote: (quote: string) => void;
  onCopySection: (label: string, text: string) => void;
}

export function AnalysisResults({
  analysis,
  activeQuote,
  onSelectQuote,
  onCopySection,
}: AnalysisResultsProps) {
  return (
    <section aria-labelledby="findings-heading" className="space-y-6">
      <div className="br-panel p-5 md:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4" style={{ borderBlockEnd: "1px solid var(--color-border)" }}>
          <div>
            <h2 id="findings-heading" className="br-section-title">
              Requirement analysis
            </h2>
            <p className="text-sm mt-1" style={{ color: "var(--color-ink-secondary)" }}>
              Click any quotation chip to highlight its exact position in the original request.
            </p>
          </div>
          <button
            type="button"
            className="br-btn br-btn-secondary"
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
            <h3 className="flex items-center gap-2 text-base font-semibold" style={{ color: "var(--color-confirmed-ink)" }}>
              <CheckCircle2 size={18} strokeWidth={1.5} aria-hidden="true" />
              <span>Confirmed requirements ({analysis.confirmed_requirements.length})</span>
            </h3>
            <span className="br-tag br-tag-confirmed">Client Provided</span>
          </div>

          {analysis.confirmed_requirements.length === 0 ? (
            <p className="text-sm py-3" style={{ color: "var(--color-ink-muted)" }}>
              No concrete requirements could be verified with direct evidence from the request.
            </p>
          ) : (
            <ul className="divide-y" style={{ borderColor: "var(--color-border)" }}>
              {analysis.confirmed_requirements.map((item) => {
                const isSelected =
                  activeQuote?.trim().toLowerCase() ===
                  item.evidence_quote.trim().toLowerCase();
                return (
                  <li key={item.id} className="py-3.5 first:pt-1 last:pb-1">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="text-sm font-semibold br-prose" style={{ color: "var(--color-ink)" }}>
                        {item.requirement}
                      </p>
                      <span className="br-tag br-tag-neutral">{item.source_label}</span>
                    </div>
                    <p className="text-sm mt-1 br-prose" style={{ color: "var(--color-ink-secondary)" }}>
                      {item.explanation}
                    </p>
                    <div className="mt-2">
                      <button
                        type="button"
                        onClick={() => onSelectQuote(item.evidence_quote)}
                        className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-xs br-mono text-start"
                        style={{
                          backgroundColor: isSelected
                            ? "var(--royal-indigo)"
                            : "var(--lavender)",
                          color: isSelected
                            ? "var(--pure-white)"
                            : "var(--primary-indigo)",
                        }}
                      >
                        <span>Evidence: “{item.evidence_quote}”</span>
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
            <h3 className="flex items-center gap-2 text-base font-semibold" style={{ color: "var(--color-unclear-ink)" }}>
              <HelpCircle size={18} strokeWidth={1.5} aria-hidden="true" />
              <span>Unclear statements ({analysis.unclear_statements.length})</span>
            </h3>
            <span className="br-tag br-tag-unclear">Needs clarification</span>
          </div>

          {analysis.unclear_statements.length === 0 ? (
            <p className="text-sm py-3" style={{ color: "var(--color-ink-muted)" }}>
              No ambiguous subjective phrases detected.
            </p>
          ) : (
            <ul className="divide-y" style={{ borderColor: "var(--color-border)" }}>
              {analysis.unclear_statements.map((item) => (
                <li key={item.id} className="py-3.5 first:pt-1 last:pb-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectQuote(item.phrase)}
                      className="text-sm font-semibold underline decoration-dotted text-start"
                      style={{ color: "var(--color-unclear-ink)" }}
                    >
                      “{item.phrase}”
                    </button>
                    <span className="br-tag br-tag-neutral">{item.source_label}</span>
                  </div>
                  <p className="text-sm mt-1 br-prose" style={{ color: "var(--color-ink-secondary)" }}>
                    <strong className="font-medium">Why ambiguous:</strong> {item.why_ambiguous}
                  </p>
                  <p className="text-sm mt-1 br-prose" style={{ color: "var(--color-ink)" }}>
                    <strong className="font-medium">Clarification needed:</strong> {item.clarification_required}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* 3. Missing Information */}
        <div className="pt-6 mt-5 br-row-divider">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="flex items-center gap-2 text-base font-semibold" style={{ color: "var(--color-missing-ink)" }}>
              <AlertTriangle size={18} strokeWidth={1.5} aria-hidden="true" />
              <span>Missing information ({analysis.missing_information.length})</span>
            </h3>
            <span className="br-tag br-tag-missing">AI Suggested gaps</span>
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
                    <p className="text-sm font-semibold" style={{ color: "var(--color-ink)" }}>
                      {item.topic}
                    </p>
                    <div className="flex items-center gap-2">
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
                      <span className="br-tag br-tag-neutral">{item.source_label}</span>
                    </div>
                  </div>
                  <p className="text-sm mt-1 br-prose" style={{ color: "var(--color-ink-secondary)" }}>
                    {item.why_needed}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* 4. Decisions Pending */}
        <div className="pt-6 mt-5 br-row-divider">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="flex items-center gap-2 text-base font-semibold" style={{ color: "var(--primary-indigo)" }}>
              <GitPullRequestDraft size={18} strokeWidth={1.5} aria-hidden="true" />
              <span>Decisions pending ({analysis.pending_decisions.length})</span>
            </h3>
            <span className="br-tag br-tag-pending">Awaiting Confirmation</span>
          </div>

          {analysis.pending_decisions.length === 0 ? (
            <p className="text-sm py-3" style={{ color: "var(--color-ink-muted)" }}>
              No pending approval decisions identified.
            </p>
          ) : (
            <ul className="divide-y" style={{ borderColor: "var(--color-border)" }}>
              {analysis.pending_decisions.map((item) => (
                <li key={item.id} className="py-3.5 first:pt-1 last:pb-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold" style={{ color: "var(--color-ink)" }}>
                      {item.decision}
                    </p>
                    <span className="br-tag br-tag-pending">{item.owner}</span>
                  </div>
                  <p className="text-sm mt-1 br-prose" style={{ color: "var(--color-ink-secondary)" }}>
                    {item.options_or_context}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* 5. Potential Scope Risks */}
        <div className="pt-6 mt-5 br-row-divider">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="flex items-center gap-2 text-base font-semibold" style={{ color: "var(--color-ink)" }}>
              <ShieldAlert size={18} strokeWidth={1.5} aria-hidden="true" />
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
                    <p className="text-sm font-semibold" style={{ color: "var(--color-ink)" }}>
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
                  <p className="text-sm mt-1 br-prose" style={{ color: "var(--color-ink-secondary)" }}>
                    {risk.reason}
                  </p>
                  <p className="text-sm mt-1 br-prose" style={{ color: "var(--color-ink)" }}>
                    <strong className="font-medium">Mitigation:</strong> {risk.mitigation}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* 6. External References (only when web research returned grounded citations) */}
        {analysis.external_references.length > 0 && (
          <div className="pt-6 mt-5 br-row-divider">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-base font-semibold" style={{ color: "var(--primary-indigo)" }}>
                External references ({analysis.external_references.length})
              </h3>
              <span className="br-tag br-tag-pending">External Reference</span>
            </div>
            <p className="text-xs mb-3" style={{ color: "var(--color-ink-muted)" }}>
              Retrieved externally during analysis. These references inform suggestions and require user approval before becoming project requirements.
            </p>
            <ul className="divide-y" style={{ borderColor: "var(--color-border)" }}>
              {analysis.external_references.map((ref, idx) => (
                <li key={`${ref.url}-${idx}`} className="py-3 first:pt-1 last:pb-1">
                  <a
                    href={ref.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-sm font-medium underline"
                    style={{ color: "var(--royal-indigo)" }}
                  >
                    <span>{ref.title}</span>
                    <ExternalLink size={14} strokeWidth={1.5} aria-hidden="true" />
                  </a>
                  {ref.cited_text && (
                    <p className="text-xs mt-1 br-prose" style={{ color: "var(--color-ink-secondary)" }}>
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
