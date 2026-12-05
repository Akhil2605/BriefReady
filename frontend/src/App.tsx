import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Copy, Info, RotateCcw, Trash2 } from "lucide-react";
import {
  ApiClientError,
  analyzeClientRequest,
  fetchHealth,
  regenerateBriefSection,
} from "./api/client";
import { AnalysisResults } from "./components/AnalysisResults";
import { ClarificationQuestions } from "./components/ClarificationQuestions";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { DeliverablesChecklist } from "./components/DeliverablesChecklist";
import { EvidenceViewer } from "./components/EvidenceViewer";
import { Footer } from "./components/Footer";
import { Header } from "./components/Header";
import { LandingIntro } from "./components/LandingIntro";
import { ProjectBriefEditor } from "./components/ProjectBriefEditor";
import { RequestAnalyzer, SAMPLE_CLIENT_REQUEST } from "./components/RequestAnalyzer";
import { ToastRegion, type ToastItem } from "./components/ToastRegion";
import type {
  AnalysisResult,
  BriefSectionKey,
  ClientQuestion,
  DeliverableItem,
  HealthStatus,
  ProjectBrief,
} from "./types/brief";
import { formatCompleteBrief } from "./utils/formatters";

type WorkspaceTab = "all" | "findings" | "brief" | "deliverables" | "questions";

export function App() {
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [requestText, setRequestText] = useState("");
  const [useWebResearch, setUseWebResearch] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);

  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [brief, setBrief] = useState<ProjectBrief | null>(null);
  const [deliverables, setDeliverables] = useState<DeliverableItem[]>([]);
  const [questions, setQuestions] = useState<ClientQuestion[]>([]);
  const [activeQuote, setActiveQuote] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("all");
  const [regeneratingKey, setRegeneratingKey] = useState<BriefSectionKey | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [formResetKey, setFormResetKey] = useState(0);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  const pushToast = useCallback((message: string) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-2), { id, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    fetchHealth(controller.signal)
      .then((status) => setHealth(status))
      .catch(() => setHealth(null));
    return () => controller.abort();
  }, []);

  const scrollToAnalyzer = () => {
    const el = document.getElementById("analyzer");
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
    window.setTimeout(() => textareaRef.current?.focus(), 180);
  };

  const handleTrySample = () => {
    setRequestText(SAMPLE_CLIENT_REQUEST);
    setAnalysisError(null);
    scrollToAnalyzer();
  };

  const handleAnalyze = async () => {
    if (isAnalyzing) return;
    setIsAnalyzing(true);
    setAnalysisError(null);
    setActiveQuote(null);

    try {
      const result = await analyzeClientRequest(requestText, useWebResearch);
      setAnalysis(result);
      setBrief(result.project_brief);
      setDeliverables(result.deliverables);
      setQuestions(result.client_questions);
      setActiveTab("all");

      window.setTimeout(() => {
        resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 80);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setAnalysisError(err.message);
      } else {
        setAnalysisError("Unable to complete analysis. Check network connection and try again.");
      }
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleCopyText = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      pushToast(`Copied ${label}`);
    } catch {
      pushToast("Clipboard access blocked; copy directly from the text box");
    }
  };

  const handleCopyCompleteBrief = () => {
    if (!analysis || !brief) return;
    const text = formatCompleteBrief(analysis, brief, deliverables, questions);
    void handleCopyText("complete brief", text);
  };

  const handleUpdateBriefField = (key: BriefSectionKey, value: string) => {
    setBrief((prev) => {
      if (!prev) return prev;
      const lower = value.toLowerCase();
      const stillUnresolved =
        !value.trim() ||
        lower.includes("not specified") ||
        lower.includes("awaiting") ||
        lower.includes("pending");
      const nextUnresolved = stillUnresolved
        ? Array.from(new Set([...prev.unresolved_fields, key]))
        : prev.unresolved_fields.filter((f) => f !== key);

      return {
        ...prev,
        [key]: value,
        unresolved_fields: nextUnresolved,
      };
    });
  };

  const handleRegenerateSection = async (key: BriefSectionKey) => {
    if (!analysis || !brief || regeneratingKey) return;
    setRegeneratingKey(key);
    try {
      const updated = await regenerateBriefSection(key, analysis, brief);
      setBrief((prev) => {
        if (!prev) return prev;
        const nextUnresolved = updated.is_unresolved
          ? Array.from(new Set([...prev.unresolved_fields, key]))
          : prev.unresolved_fields.filter((f) => f !== key);
        return {
          ...prev,
          [key]: updated.content,
          unresolved_fields: nextUnresolved,
        };
      });
      pushToast(
        updated.engine === "fallback"
          ? "Section regenerated using fallback engine"
          : "Section regenerated"
      );
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : "Failed to regenerate section";
      pushToast(msg);
    } finally {
      setRegeneratingKey(null);
    }
  };

  const resetWorkspace = () => {
    setConfirmClearOpen(false);
    setRequestText("");
    setAnalysis(null);
    setBrief(null);
    setDeliverables([]);
    setQuestions([]);
    setActiveQuote(null);
    setAnalysisError(null);
    setActiveTab("all");
    setFormResetKey((k) => k + 1);
    window.scrollTo({ top: 0, behavior: "smooth" });
    window.setTimeout(() => textareaRef.current?.focus({ preventScroll: true }), 180);
  };

  const handleSelectQuote = (quote: string) => {
    setActiveQuote((prev) =>
      prev && prev.toLowerCase() === quote.toLowerCase() ? null : quote
    );
  };

  const webResearchAvailable = health?.web_research_available ?? false;

  return (
    <div id="top" className="min-h-dvh flex flex-col">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <Header
        health={health}
        hasResults={Boolean(analysis)}
        onStartReviewing={scrollToAnalyzer}
        onNewAnalysis={() => setConfirmClearOpen(true)}
      />

      <main id="main-content" className="flex-1">
        {!analysis && (
          <LandingIntro
            onStartReviewing={scrollToAnalyzer}
            onTrySample={handleTrySample}
          />
        )}

        <div className={analysis ? "pt-6" : ""}>
          <RequestAnalyzer
            key={formResetKey}
            formResetKey={formResetKey}
            value={requestText}
            onChange={setRequestText}
            useWebResearch={useWebResearch}
            onToggleWebResearch={setUseWebResearch}
            webResearchAvailable={webResearchAvailable}
            isAnalyzing={isAnalyzing}
            errorMessage={analysisError}
            hasExistingAnalysis={Boolean(analysis)}
            onAnalyze={handleAnalyze}
            onRequestClearWorkspace={() => setConfirmClearOpen(true)}
            textareaRef={textareaRef}
          />
        </div>

        {analysis && brief && (
          <div ref={resultsRef} className="br-container pb-12 space-y-6">
            {/* Engine & Validation Banner */}
            <div className="br-panel p-4 md:p-5">
              <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                <div className="flex items-start gap-3">
                  {analysis.metadata.engine === "gemini" ? (
                    <CheckCircle2
                      size={20}
                      strokeWidth={1.5}
                      className="shrink-0 mt-0.5"
                      style={{ color: "var(--color-confirmed-ink)" }}
                      aria-hidden="true"
                    />
                  ) : (
                    <AlertTriangle
                      size={20}
                      strokeWidth={1.5}
                      className="shrink-0 mt-0.5"
                      style={{ color: "var(--color-unclear-ink)" }}
                      aria-hidden="true"
                    />
                  )}
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-sm font-semibold" style={{ color: "var(--color-ink)" }}>
                        {analysis.metadata.engine === "gemini"
                          ? `Analyzed by Gemini AI (${analysis.metadata.model})`
                          : "Analyzed by deterministic fallback engine"}
                      </p>
                      <span
                        className={`br-tag ${
                          analysis.metadata.engine === "gemini"
                            ? "br-tag-confirmed"
                            : "br-tag-unclear"
                        }`}
                      >
                        {analysis.metadata.engine === "gemini"
                          ? "Gemini AI"
                          : "Fallback Engine"}
                      </span>
                      {analysis.metadata.web_research_used && (
                        <span className="br-tag br-tag-pending">
                          External web references included
                        </span>
                      )}
                    </div>

                    {analysis.metadata.fallback_reason && (
                      <p className="text-xs mt-1" style={{ color: "var(--color-unclear-ink)" }}>
                        {analysis.metadata.fallback_reason}
                      </p>
                    )}

                    {analysis.metadata.validation_notes.length > 0 && (
                      <div
                        className="mt-2 flex items-start gap-2 text-xs"
                        style={{ color: "var(--color-ink-secondary)" }}
                      >
                        <Info size={14} strokeWidth={1.5} className="shrink-0 mt-0.5" aria-hidden="true" />
                        <span>
                          Python validation enforced evidence rules:{" "}
                          {analysis.metadata.validation_notes.join(" ")}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    className="br-btn br-btn-primary"
                    onClick={handleCopyCompleteBrief}
                  >
                    <Copy size={15} strokeWidth={1.5} aria-hidden="true" />
                    <span>Copy Entire Brief</span>
                  </button>
                  <button
                    type="button"
                    className="br-btn br-btn-secondary"
                    onClick={() => setConfirmClearOpen(true)}
                  >
                    <Trash2 size={15} strokeWidth={1.5} aria-hidden="true" />
                    <span>Clear Workspace</span>
                  </button>
                </div>
              </div>

              {/* Section Filter Bar */}
              <div
                role="tablist"
                aria-label="Workspace sections"
                className="mt-4 pt-4 br-row-divider flex flex-wrap gap-2"
              >
                {(
                  [
                    { id: "all", label: "All sections" },
                    {
                      id: "findings",
                      label: `Analysis (${analysis.confirmed_requirements.length} confirmed, ${analysis.unclear_statements.length} unclear, ${analysis.missing_information.length} missing)`,
                    },
                    { id: "brief", label: "Project brief (13 fields)" },
                    { id: "deliverables", label: `Deliverables (${deliverables.length})` },
                    { id: "questions", label: `Client questions (${questions.length})` },
                  ] as Array<{ id: WorkspaceTab; label: string }>
                ).map((tab) => {
                  const selected = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setActiveTab(tab.id)}
                      className={`br-btn text-xs ${
                        selected ? "br-btn-primary" : "br-btn-secondary"
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Persistent Evidence + Active Sections */}
            <div className="br-workspace-grid">
              <EvidenceViewer
                originalRequest={analysis.original_request}
                projectType={analysis.project_type}
                evidence={analysis.evidence}
                activeQuote={activeQuote}
                onClearActiveQuote={() => setActiveQuote(null)}
              />

              <div className="space-y-6 min-w-0">
                {(activeTab === "all" || activeTab === "findings") && (
                  <AnalysisResults
                    analysis={analysis}
                    activeQuote={activeQuote}
                    onSelectQuote={handleSelectQuote}
                    onCopySection={handleCopyText}
                  />
                )}

                {(activeTab === "all" || activeTab === "brief") && (
                  <ProjectBriefEditor
                    brief={brief}
                    regeneratingKey={regeneratingKey}
                    onUpdateField={handleUpdateBriefField}
                    onRegenerateSection={handleRegenerateSection}
                    onCopySection={handleCopyText}
                    onCopyCompleteBrief={handleCopyCompleteBrief}
                  />
                )}

                {(activeTab === "all" || activeTab === "deliverables") && (
                  <DeliverablesChecklist
                    deliverables={deliverables}
                    onChange={setDeliverables}
                    onCopySection={handleCopyText}
                  />
                )}

                {(activeTab === "all" || activeTab === "questions") && (
                  <ClarificationQuestions
                    questions={questions}
                    onChange={setQuestions}
                    onCopySection={handleCopyText}
                  />
                )}

                <div className="flex justify-end">
                  <button
                    type="button"
                    className="br-btn br-btn-secondary"
                    onClick={() => setConfirmClearOpen(true)}
                  >
                    <RotateCcw size={15} strokeWidth={1.5} aria-hidden="true" />
                    <span>Start New Analysis</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      <ConfirmDialog
        open={confirmClearOpen}
        title="Clear current review workspace?"
        message="This removes the pasted client request, analysis results, and any edits you made to the project brief, checklist, and questions."
        confirmLabel="Clear workspace"
        cancelLabel="Keep reviewing"
        onConfirm={resetWorkspace}
        onCancel={() => setConfirmClearOpen(false)}
      />

      <ToastRegion toasts={toasts} onDismiss={dismissToast} />
      <Footer />
    </div>
  );
}

export default App;
