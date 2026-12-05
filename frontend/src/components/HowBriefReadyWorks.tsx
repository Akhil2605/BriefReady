import {
  AlertCircle,
  ArrowDown,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Copy,
  CornerUpLeft,
  Download,
  FileCheck,
  FileText,
  HelpCircle,
  Loader2,
  MessageSquare,
  MessagesSquare,
  RefreshCw,
  ScanSearch,
  Send,
} from "lucide-react";
import type { AnalysisResult } from "../types/brief";
import type {
  DerivedJourneyState,
  StageHealthStatus,
  WorkflowStageId,
} from "../utils/workflowStages";

interface HowBriefReadyWorksProps {
  journey: DerivedJourneyState;
  analysis: AnalysisResult | null;
  hasAnalysis: boolean;
  onNavigateStage: (stage: WorkflowStageId) => void;
  onLoadSampleRequest?: () => void;
  onDownloadBriefPdf: () => void;
  onDownloadBriefDocx: () => void;
  onCopyHandoff: () => void;
  onOpenScopeDiagrams?: () => void;
}

function StageStatusPill({ status }: { status: StageHealthStatus }) {
  if (status === "Completed") {
    return (
      <span className="br-tag br-tag-confirmed br-stage-status-pill">
        <CheckCircle2 size={13} strokeWidth={1.75} aria-hidden="true" />
        <span>Completed</span>
      </span>
    );
  }
  if (status === "In Progress") {
    return (
      <span className="br-tag br-tag-inprogress br-stage-status-pill">
        <Loader2 size={13} strokeWidth={1.75} aria-hidden="true" />
        <span>In Progress</span>
      </span>
    );
  }
  if (status === "Awaiting Information") {
    return (
      <span className="br-tag br-tag-unclear br-stage-status-pill">
        <Clock size={13} strokeWidth={1.75} aria-hidden="true" />
        <span>Awaiting Information</span>
      </span>
    );
  }
  if (status === "Needs Attention") {
    return (
      <span className="br-tag br-tag-missing br-stage-status-pill">
        <AlertCircle size={13} strokeWidth={1.75} aria-hidden="true" />
        <span>Needs Attention</span>
      </span>
    );
  }
  return (
    <span className="br-tag br-tag-neutral br-stage-status-pill">
      <HelpCircle size={13} strokeWidth={1.75} aria-hidden="true" />
      <span>Not Started</span>
    </span>
  );
}

function VerticalStageArrow({ completed }: { completed: boolean }) {
  return (
    <div className="br-journey-connector" aria-hidden="true">
      <svg
        width="32"
        height="36"
        viewBox="0 0 32 36"
        fill="none"
        className="br-journey-arrow-svg"
      >
        <line
          x1="16"
          y1="2"
          x2="16"
          y2="27"
          stroke={completed ? "var(--royal-indigo)" : "var(--soft-violet)"}
          strokeWidth="2.25"
          strokeLinecap="round"
        />
        <path
          d="M9 22L16 32L23 22"
          stroke={completed ? "var(--royal-indigo)" : "var(--soft-violet)"}
          strokeWidth="2.25"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

export function HowBriefReadyWorks({
  journey,
  analysis,
  hasAnalysis,
  onNavigateStage,
  onLoadSampleRequest,
  onDownloadBriefPdf,
  onDownloadBriefDocx,
  onCopyHandoff,
  onOpenScopeDiagrams,
}: HowBriefReadyWorksProps) {
  const { stages } = journey;

  const summaryItems: Array<{ id: WorkflowStageId; shortLabel: string }> = [
    { id: "submit", shortLabel: "1. Submit Idea" },
    { id: "understand", shortLabel: "2. Understand Requirements" },
    { id: "review", shortLabel: "3. Review Requirements" },
    { id: "clarify", shortLabel: "4. Answer Questions" },
    { id: "refine", shortLabel: "5. Refine Project Plan" },
    { id: "brief", shortLabel: "6. Get Project Brief" },
    { id: "share", shortLabel: "7. Share With Developers" },
  ];

  const isCardDone = (id: WorkflowStageId) => stages[id].status === "Completed";
  const isCardActive = (id: WorkflowStageId) =>
    stages[id].status === "In Progress" ||
    stages[id].status === "Needs Attention";

  return (
    <section
      id="how-briefready-works"
      aria-labelledby="how-briefready-works-heading"
      className="br-panel p-5 md:p-7 space-y-6"
    >
      {/* Header */}
      <div
        className="flex flex-wrap items-start justify-between gap-4 pb-4"
        style={{ borderBlockEnd: "1px solid var(--color-border)" }}
      >
        <div className="space-y-1 max-w-2xl">
          <h2 id="how-briefready-works-heading" className="br-section-title">
            How BriefReady Works
          </h2>
          <p className="text-sm md:text-base" style={{ color: "var(--color-ink-secondary)" }}>
            From vague project ideas to clear, development-ready specifications.
          </p>
        </div>

        {journey.readinessScore !== null && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="br-tag br-tag-pending">
              Plan clarity: {journey.readinessScore}%
              {journey.readinessBand ? ` (${journey.readinessBand})` : ""}
            </span>
          </div>
        )}
      </div>

      {/* Clickable Overview Journey Strip */}
      <nav aria-label="Project clarity journey steps" className="br-journey-strip">
        {summaryItems.map((item, idx) => {
          const st = stages[item.id];
          const done = st.status === "Completed";
          const active = st.status === "In Progress" || st.status === "Needs Attention";
          return (
            <div key={item.id} className="br-journey-strip-item">
              <button
                type="button"
                onClick={() => onNavigateStage(item.id)}
                className={`br-journey-chip ${
                  done
                    ? "br-journey-chip-done"
                    : active
                      ? "br-journey-chip-active"
                      : ""
                }`}
              >
                <span className="br-journey-chip-title">{item.shortLabel}</span>
                <span className="br-journey-chip-state">{st.status}</span>
              </button>
              {idx < summaryItems.length - 1 && (
                <ArrowRight
                  size={14}
                  strokeWidth={2}
                  className="shrink-0 hidden sm:inline"
                  style={{ color: "var(--soft-violet)" }}
                  aria-hidden="true"
                />
              )}
            </div>
          );
        })}
      </nav>

      {/* Vertically Connected 7-Stage Flowchart */}
      <div className="br-journey-flow">
        {/* Stage 1 – Submit Your Project Idea */}
        <article
          aria-labelledby="wf-stage-1-title"
          className={`br-journey-stage ${
            isCardDone("submit")
              ? "br-journey-stage-done"
              : isCardActive("submit")
                ? "br-journey-stage-active"
                : ""
          }`}
        >
          <div className="br-journey-stage-head">
            <div className="flex items-start gap-3 min-w-0">
              <span className="br-stage-icon-box" aria-hidden="true">
                <MessageSquare size={18} strokeWidth={1.75} />
              </span>
              <div className="min-w-0">
                <p className="br-stage-step-label">Stage 1 of 7</p>
                <h3 id="wf-stage-1-title" className="text-base font-semibold">
                  Submit Your Project Idea
                </h3>
              </div>
            </div>
            <StageStatusPill status={stages.submit.status} />
          </div>

          <p className="text-xs font-medium mt-2" style={{ color: "var(--color-ink-secondary)" }}>
            {stages.submit.summaryNote}
          </p>

          <ul className="br-stage-bullets">
            <li>Describe your project in your own words.</li>
            <li>Paste a client request or project description.</li>
            <li>Preserve the original message as reference.</li>
          </ul>

          <div className="br-journey-stage-footer">
            <button
              type="button"
              className="br-btn br-btn-secondary text-xs"
              onClick={() => onNavigateStage("submit")}
            >
              <span>{stages.submit.actionLabel}</span>
              <ArrowRight size={14} strokeWidth={1.75} aria-hidden="true" />
            </button>
            {!hasAnalysis && onLoadSampleRequest && (
              <button
                type="button"
                className="br-btn br-btn-ghost text-xs"
                onClick={onLoadSampleRequest}
              >
                <span>Load Sample Request</span>
              </button>
            )}
          </div>
        </article>

        <VerticalStageArrow completed={isCardDone("submit")} />

        {/* Stage 2 – Understand Your Requirements */}
        <article
          aria-labelledby="wf-stage-2-title"
          className={`br-journey-stage ${
            isCardDone("understand")
              ? "br-journey-stage-done"
              : isCardActive("understand")
                ? "br-journey-stage-active"
                : ""
          }`}
        >
          <div className="br-journey-stage-head">
            <div className="flex items-start gap-3 min-w-0">
              <span className="br-stage-icon-box" aria-hidden="true">
                <ScanSearch size={18} strokeWidth={1.75} />
              </span>
              <div className="min-w-0">
                <p className="br-stage-step-label">Stage 2 of 7</p>
                <h3 id="wf-stage-2-title" className="text-base font-semibold">
                  Understand Your Requirements
                </h3>
              </div>
            </div>
            <StageStatusPill status={stages.understand.status} />
          </div>

          <p className="text-xs font-medium mt-2" style={{ color: "var(--color-ink-secondary)" }}>
            {stages.understand.summaryNote}
          </p>

          <ul className="br-stage-bullets">
            <li>Identify project requirements.</li>
            <li>Understand the client&apos;s expectations.</li>
            <li>Detect unclear information.</li>
            <li>Identify missing details.</li>
            <li>Highlight potential project risks.</li>
          </ul>

          <div className="br-journey-stage-footer">
            <button
              type="button"
              className="br-btn br-btn-secondary text-xs"
              onClick={() => onNavigateStage("understand")}
            >
              <span>{stages.understand.actionLabel}</span>
              <ArrowRight size={14} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </article>

        <VerticalStageArrow completed={isCardDone("understand")} />

        {/* Stage 3 – Review Your Requirements (Three Status Cards) */}
        <article
          aria-labelledby="wf-stage-3-title"
          className={`br-journey-stage ${
            isCardDone("review")
              ? "br-journey-stage-done"
              : isCardActive("review")
                ? "br-journey-stage-active"
                : ""
          }`}
        >
          <div className="br-journey-stage-head">
            <div className="flex items-start gap-3 min-w-0">
              <span className="br-stage-icon-box" aria-hidden="true">
                <ClipboardCheck size={18} strokeWidth={1.75} />
              </span>
              <div className="min-w-0">
                <p className="br-stage-step-label">Stage 3 of 7</p>
                <h3 id="wf-stage-3-title" className="text-base font-semibold">
                  Review Your Requirements
                </h3>
              </div>
            </div>
            <StageStatusPill status={stages.review.status} />
          </div>

          <p className="text-xs font-medium mt-2" style={{ color: "var(--color-ink-secondary)" }}>
            {stages.review.summaryNote}
          </p>

          <div className="br-stage3-grid mt-3">
            <article className="br-stage3-card br-stage3-confirmed">
              <div className="flex items-center justify-between gap-2">
                <span className="br-stage3-badge br-stage3-badge-confirmed">
                  <CheckCircle2 size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span>Confirmed</span>
                </span>
                {hasAnalysis && (
                  <span className="br-stage3-count">{journey.confirmedCount}</span>
                )}
              </div>
              <p className="text-xs mt-2 leading-relaxed">
                Information clearly provided by the client.
              </p>
              {analysis?.confirmed_requirements[0] && (
                <p className="br-stage3-sample">
                  Example: {analysis.confirmed_requirements[0].requirement}
                </p>
              )}
              <button
                type="button"
                onClick={() => onNavigateStage("review")}
                className="br-btn br-btn-ghost text-xs mt-2 self-start px-0 py-1 whitespace-nowrap"
              >
                <span>View Confirmed</span>
                <ArrowRight size={13} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </article>

            <article className="br-stage3-card br-stage3-unclear">
              <div className="flex items-center justify-between gap-2">
                <span className="br-stage3-badge br-stage3-badge-unclear">
                  <HelpCircle size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span>Unclear</span>
                </span>
                {hasAnalysis && (
                  <span className="br-stage3-count">{journey.unclearCount}</span>
                )}
              </div>
              <p className="text-xs mt-2 leading-relaxed">
                Information requiring clarification.
              </p>
              {analysis?.unclear_statements[0] && (
                <p className="br-stage3-sample">
                  Needs clarity: &ldquo;{analysis.unclear_statements[0].phrase}&rdquo;
                </p>
              )}
              <button
                type="button"
                onClick={() => onNavigateStage("review")}
                className="br-btn br-btn-ghost text-xs mt-2 self-start px-0 py-1 whitespace-nowrap"
              >
                <span>View Unclear</span>
                <ArrowRight size={13} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </article>

            <article className="br-stage3-card br-stage3-missing">
              <div className="flex items-center justify-between gap-2">
                <span className="br-stage3-badge br-stage3-badge-missing">
                  <AlertCircle size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span>Missing</span>
                </span>
                {hasAnalysis && (
                  <span className="br-stage3-count">{journey.missingCount}</span>
                )}
              </div>
              <p className="text-xs mt-2 leading-relaxed">
                Information not provided by the client.
              </p>
              {analysis?.missing_information[0] && (
                <p className="br-stage3-sample">
                  Gap: {analysis.missing_information[0].topic}
                </p>
              )}
              <button
                type="button"
                onClick={() => onNavigateStage("review")}
                className="br-btn br-btn-ghost text-xs mt-2 self-start px-0 py-1 whitespace-nowrap"
              >
                <span>View Missing</span>
                <ArrowRight size={13} strokeWidth={1.75} aria-hidden="true" />
              </button>
            </article>
          </div>

          <div className="br-journey-stage-footer">
            <button
              type="button"
              className="br-btn br-btn-secondary text-xs"
              onClick={() => onNavigateStage("review")}
            >
              <span>{stages.review.actionLabel}</span>
              <ArrowRight size={14} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </article>

        <VerticalStageArrow completed={isCardDone("review")} />

        {/* Stage 4 – Answer Clarification Questions */}
        <article
          id="wf-stage-clarify"
          aria-labelledby="wf-stage-4-title"
          className={`br-journey-stage ${
            isCardDone("clarify")
              ? "br-journey-stage-done"
              : isCardActive("clarify")
                ? "br-journey-stage-active"
                : ""
          }`}
        >
          <div className="br-journey-stage-head">
            <div className="flex items-start gap-3 min-w-0">
              <span className="br-stage-icon-box" aria-hidden="true">
                <MessagesSquare size={18} strokeWidth={1.75} />
              </span>
              <div className="min-w-0">
                <p className="br-stage-step-label">Stage 4 of 7</p>
                <h3 id="wf-stage-4-title" className="text-base font-semibold">
                  Answer Clarification Questions
                </h3>
              </div>
            </div>
            <StageStatusPill status={stages.clarify.status} />
          </div>

          <p className="text-xs font-medium mt-2" style={{ color: "var(--color-ink-secondary)" }}>
            {stages.clarify.summaryNote}
          </p>

          <ul className="br-stage-bullets">
            <li>Review automatically generated questions.</li>
            <li>Answer questions about missing information.</li>
            <li>Clarify project expectations.</li>
            <li>Resolve uncertain requirements.</li>
          </ul>

          <div className="br-journey-stage-footer">
            <button
              type="button"
              className="br-btn br-btn-secondary text-xs"
              onClick={() => onNavigateStage("clarify")}
            >
              <span>{stages.clarify.actionLabel}</span>
              <ArrowRight size={14} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </article>

        <VerticalStageArrow completed={isCardDone("clarify")} />

        {/* Stage 5 – Refine Your Project Plan (With Clarification Feedback Loop) */}
        <article
          aria-labelledby="wf-stage-5-title"
          className={`br-journey-stage ${
            isCardDone("refine")
              ? "br-journey-stage-done"
              : isCardActive("refine")
                ? "br-journey-stage-active"
                : ""
          }`}
        >
          <div className="br-journey-stage-head">
            <div className="flex items-start gap-3 min-w-0">
              <span className="br-stage-icon-box" aria-hidden="true">
                <RefreshCw size={18} strokeWidth={1.75} />
              </span>
              <div className="min-w-0">
                <p className="br-stage-step-label">Stage 5 of 7</p>
                <h3 id="wf-stage-5-title" className="text-base font-semibold">
                  Refine Your Project Plan
                </h3>
              </div>
            </div>
            <StageStatusPill status={stages.refine.status} />
          </div>

          <p className="text-xs font-medium mt-2" style={{ color: "var(--color-ink-secondary)" }}>
            {stages.refine.summaryNote}
          </p>

          <ul className="br-stage-bullets">
            <li>Update requirements using client answers.</li>
            <li>Re-evaluate missing information.</li>
            <li>Recalculate completeness and risk scores.</li>
            <li>Re-analyse the updated project request.</li>
          </ul>

          {/* Visual Clarification Loop */}
          <div className="br-feedback-loop mt-3" aria-label="Clarification refinement loop">
            <p className="text-xs font-semibold mb-2" style={{ color: "var(--primary-indigo)" }}>
              Continuous clarification loop
            </p>
            <div className="br-feedback-chain">
              <span className="br-loop-step">Client Answers</span>
              <ArrowRight size={14} strokeWidth={2} className="br-loop-arrow" aria-hidden="true" />
              <span className="br-loop-step">Updated Requirements</span>
              <ArrowRight size={14} strokeWidth={2} className="br-loop-arrow" aria-hidden="true" />
              <span className="br-loop-step">Re-analysis</span>
              <ArrowRight size={14} strokeWidth={2} className="br-loop-arrow" aria-hidden="true" />
              <span className="br-loop-step br-loop-step-end">Updated Project Plan</span>
            </div>

            {journey.hasUnclearLoop ? (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-2.5 br-row-divider">
                <span className="text-xs font-medium" style={{ color: "var(--color-unclear-ink)" }}>
                  {journey.openGapsCount} item(s) still unclear or pending confirmation: loop back to clarify.
                </span>
                <button
                  type="button"
                  className="br-btn br-btn-secondary text-xs whitespace-nowrap"
                  onClick={() => onNavigateStage("clarify")}
                >
                  <CornerUpLeft size={13} strokeWidth={1.75} aria-hidden="true" />
                  <span>Clarify Open Items</span>
                </button>
              </div>
            ) : (
              <p className="text-xs mt-2.5" style={{ color: "var(--color-ink-muted)" }}>
                If any details remain unclear after answers arrive, return directly to the clarification questions above.
              </p>
            )}
          </div>

          <div className="br-journey-stage-footer">
            <button
              type="button"
              className="br-btn br-btn-secondary text-xs"
              onClick={() => onNavigateStage("refine")}
            >
              <span>{stages.refine.actionLabel}</span>
              <ArrowRight size={14} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </article>

        <VerticalStageArrow completed={isCardDone("refine")} />

        {/* Stage 6 – Get Your Development-Ready Project Brief (Highlighted Final Output Stage) */}
        <article
          aria-labelledby="wf-stage-6-title"
          className={`br-journey-stage br-journey-stage-highlight ${
            isCardDone("brief")
              ? "br-journey-stage-done"
              : isCardActive("brief")
                ? "br-journey-stage-active"
                : ""
          }`}
        >
          <div className="br-journey-stage-head">
            <div className="flex items-start gap-3 min-w-0">
              <span className="br-stage-icon-box br-stage-icon-highlight" aria-hidden="true">
                <FileCheck size={18} strokeWidth={1.75} />
              </span>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="br-stage-step-label">Stage 6 of 7</p>
                  <span className="br-tag br-tag-confirmed">Key Milestone Output</span>
                </div>
                <h3 id="wf-stage-6-title" className="text-base font-semibold mt-0.5">
                  Get Your Development-Ready Project Brief
                </h3>
              </div>
            </div>
            <StageStatusPill status={stages.brief.status} />
          </div>

          <p className="text-xs font-medium mt-2" style={{ color: "var(--color-ink-secondary)" }}>
            {stages.brief.summaryNote}
          </p>

          <div className="br-stage6-grid mt-3">
            {journey.briefSections.map((item) => (
              <div key={item.label} className="br-stage6-item">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold" style={{ color: "var(--primary-indigo)" }}>
                    {item.label}
                  </span>
                  {item.isPending ? (
                    <span className="br-tag br-tag-unclear text-[11px]">Pending</span>
                  ) : (
                    <span className="br-tag br-tag-confirmed text-[11px]">Ready</span>
                  )}
                </div>
                <p
                  className="text-xs mt-1 leading-relaxed line-clamp-2"
                  style={{
                    color: item.isPending ? "var(--color-ink-muted)" : "var(--color-ink)",
                  }}
                >
                  {item.value}
                </p>
              </div>
            ))}
          </div>

          <div className="br-journey-stage-footer">
            <button
              type="button"
              className="br-btn br-btn-primary text-xs"
              onClick={() => onNavigateStage("brief")}
            >
              <span>{stages.brief.actionLabel}</span>
              <ArrowRight size={14} strokeWidth={1.75} aria-hidden="true" />
            </button>
            {onOpenScopeDiagrams && hasAnalysis && (
              <button
                type="button"
                className="br-btn br-btn-secondary text-xs whitespace-nowrap"
                onClick={onOpenScopeDiagrams}
              >
                <span>Open Flow Diagrams</span>
              </button>
            )}
          </div>
        </article>

        <VerticalStageArrow completed={isCardDone("brief")} />

        {/* Stage 7 – Share With Your Development Team */}
        <article
          aria-labelledby="wf-stage-7-title"
          className={`br-journey-stage ${
            isCardDone("share")
              ? "br-journey-stage-done"
              : isCardActive("share")
                ? "br-journey-stage-active"
                : ""
          }`}
        >
          <div className="br-journey-stage-head">
            <div className="flex items-start gap-3 min-w-0">
              <span className="br-stage-icon-box" aria-hidden="true">
                <Send size={18} strokeWidth={1.75} />
              </span>
              <div className="min-w-0">
                <p className="br-stage-step-label">Stage 7 of 7</p>
                <h3 id="wf-stage-7-title" className="text-base font-semibold">
                  Share With Your Development Team
                </h3>
              </div>
            </div>
            <StageStatusPill status={stages.share.status} />
          </div>

          <p className="text-xs font-medium mt-2" style={{ color: "var(--color-ink-secondary)" }}>
            {stages.share.summaryNote}
          </p>

          <ul className="br-stage-bullets">
            <li>Export the project specification.</li>
            <li>Download PDF/DOCX documents.</li>
            <li>Share the project brief.</li>
            <li>Prepare a structured developer handoff.</li>
          </ul>

          <div className="br-journey-stage-footer">
            {hasAnalysis ? (
              <>
                <button
                  type="button"
                  className="br-btn br-btn-primary text-xs"
                  onClick={onDownloadBriefPdf}
                >
                  <Download size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span>Download PDF</span>
                </button>
                <button
                  type="button"
                  className="br-btn br-btn-secondary text-xs"
                  onClick={onDownloadBriefDocx}
                >
                  <FileText size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span>Download Word (.docx)</span>
                </button>
                <button
                  type="button"
                  className="br-btn br-btn-secondary text-xs"
                  onClick={onCopyHandoff}
                >
                  <Copy size={14} strokeWidth={1.75} aria-hidden="true" />
                  <span>Copy Developer Handoff</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                className="br-btn br-btn-secondary text-xs whitespace-nowrap"
                onClick={() => onNavigateStage("submit")}
              >
                <ArrowDown size={14} strokeWidth={1.75} aria-hidden="true" />
                <span>Start Step 1</span>
              </button>
            )}
          </div>
        </article>
      </div>
    </section>
  );
}
