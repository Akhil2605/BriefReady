import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Copy, Info, Loader2, RotateCcw, Trash2 } from "lucide-react";
import {
  ApiClientError,
  analyzeClientRequestStream,
  generateWorkflows,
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

const WorkflowPanel = lazy(() =>
  import("./components/WorkflowPanel").then((m) => ({ default: m.WorkflowPanel }))
);
import type {
  AnalysisResult,
  BriefSectionKey,
  ClientQuestion,
  DeliverableItem,
  ProjectBrief,
} from "./types/brief";
import type {
  StoredWorkflowBundle,
  WorkflowCategoryId,
  WorkflowDefinition,
} from "./types/workflow";
import { formatCompleteBrief } from "./utils/formatters";
import {
  buildWorkflowCacheKey,
  clearCachedWorkflowBundle,
  computeWorkflowLayout,
  loadCachedWorkflowBundle,
  mergeRegeneratedWorkflow,
  saveWorkflowBundle,
} from "./utils/workflowLayout";

type WorkspaceTab = "all" | "findings" | "workflow" | "brief" | "deliverables" | "questions";

export function App() {
  const [requestText, setRequestText] = useState("");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisProgress, setAnalysisProgress] = useState<string | null>(null);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [errorFallbackAvailable, setErrorFallbackAvailable] = useState(false);
  const [partialFindings, setPartialFindings] = useState<Partial<AnalysisResult> | null>(null);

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

  const [workflowBundle, setWorkflowBundle] = useState<StoredWorkflowBundle | null>(null);
  const [activeWorkflowCategory, setActiveWorkflowCategory] =
    useState<WorkflowCategoryId>("project_lifecycle");
  const [isGeneratingWorkflow, setIsGeneratingWorkflow] = useState(false);
  const [workflowError, setWorkflowError] = useState<string | null>(null);
  const [workflowDirty, setWorkflowDirty] = useState(false);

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

  const scrollToAnalyzer = () => {
    const el = document.getElementById("analyzer");
    el?.scrollIntoView({ behavior: "smooth", block: "start" });
    window.setTimeout(() => textareaRef.current?.focus(), 180);
  };

  const handleTrySample = () => {
    setRequestText(SAMPLE_CLIENT_REQUEST);
    setAnalysisError(null);
    setErrorFallbackAvailable(false);
    scrollToAnalyzer();
  };

  const runAnalysis = async (useFallback = false) => {
    if (isAnalyzing) return;
    setIsAnalyzing(true);
    setAnalysisError(null);
    setErrorFallbackAvailable(false);
    setAnalysisProgress(
      useFallback ? "Running basic offline review…" : "Starting requirement analysis…"
    );
    setPartialFindings(null);
    setActiveQuote(null);

    try {
      const result = await analyzeClientRequestStream(requestText, {
        useFallback,
        onStage: (_stage, message) => {
          setAnalysisProgress(message);
        },
        onPartial: (partial) => {
          setPartialFindings((prev) => ({ ...(prev ?? {}), ...partial }));
        },
      });
      setAnalysis(result);
      setBrief(result.project_brief);
      setDeliverables(result.deliverables);
      setQuestions(result.client_questions);
      setPartialFindings(null);
      setWorkflowError(null);
      setWorkflowDirty(false);
      const cachedWf = loadCachedWorkflowBundle(result.original_request);
      setWorkflowBundle(cachedWf);
      if (cachedWf?.workflows[0]) {
        setActiveWorkflowCategory(cachedWf.workflows[0].category);
      }
      setActiveTab("all");

      window.setTimeout(() => {
        resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 80);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setAnalysisError(err.message);
        setErrorFallbackAvailable(err.fallbackAvailable);
      } else {
        setAnalysisError("Unable to complete analysis. Check network connection and try again.");
        setErrorFallbackAvailable(true);
      }
    } finally {
      setIsAnalyzing(false);
      setAnalysisProgress(null);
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
          ? "Section regenerated in basic offline mode"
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
    if (analysis?.original_request) {
      clearCachedWorkflowBundle(analysis.original_request);
    }
    setRequestText("");
    setAnalysis(null);
    setPartialFindings(null);
    setBrief(null);
    setDeliverables([]);
    setQuestions([]);
    setWorkflowBundle(null);
    setWorkflowError(null);
    setWorkflowDirty(false);
    setActiveQuote(null);
    setAnalysisError(null);
    setErrorFallbackAvailable(false);
    setActiveTab("all");
    setFormResetKey((k) => k + 1);
    window.scrollTo({ top: 0, behavior: "smooth" });
    window.setTimeout(() => textareaRef.current?.focus({ preventScroll: true }), 180);
  };

  const ensureWorkflowsLoaded = useCallback(
    async (forceRegenerate = false, useFallbackOverride?: boolean) => {
      if (!analysis || !brief || isGeneratingWorkflow) return;

      if (!forceRegenerate) {
        if (workflowBundle && workflowBundle.workflows.length > 0) return;
        const cached = loadCachedWorkflowBundle(analysis.original_request);
        if (cached && cached.workflows.length > 0) {
          setWorkflowBundle(cached);
          setActiveWorkflowCategory(cached.workflows[0].category);
          return;
        }
      }

      setIsGeneratingWorkflow(true);
      setWorkflowError(null);
      try {
        const useFallback =
          useFallbackOverride ?? analysis.metadata.engine === "fallback";
        const resp = await generateWorkflows(analysis, brief, deliverables, {
          useFallback,
        });

        const existingMap = new Map(
          (workflowBundle?.workflows ?? []).map((w) => [w.category, w])
        );
        const mergedWorkflows = resp.workflows.map((wf) => {
          const positioned: WorkflowDefinition = {
            ...wf,
            nodes: computeWorkflowLayout(wf.nodes, wf.edges, false),
          };
          return forceRegenerate
            ? mergeRegeneratedWorkflow(existingMap.get(wf.category), positioned)
            : positioned;
        });

        const nextBundle: StoredWorkflowBundle = {
          cacheKey: buildWorkflowCacheKey(analysis.original_request),
          savedAt: new Date().toISOString(),
          engine: resp.engine,
          model: resp.model,
          workflows: mergedWorkflows,
          categories: resp.categories,
          validation_notes: resp.validation_notes,
        };
        setWorkflowBundle(nextBundle);
        setWorkflowDirty(false);
        saveWorkflowBundle(analysis.original_request, nextBundle);

        if (
          !mergedWorkflows.some((w) => w.category === activeWorkflowCategory) &&
          mergedWorkflows[0]
        ) {
          setActiveWorkflowCategory(mergedWorkflows[0].category);
        }
        if (forceRegenerate) {
          pushToast("Workflow regenerated (manual edits preserved)");
        }
      } catch (err) {
        const msg =
          err instanceof ApiClientError
            ? err.message
            : "Unable to generate workflows. Retry or build an offline workflow.";
        setWorkflowError(msg);
      } finally {
        setIsGeneratingWorkflow(false);
      }
    },
    [
      activeWorkflowCategory,
      analysis,
      brief,
      deliverables,
      isGeneratingWorkflow,
      pushToast,
      workflowBundle,
    ]
  );

  useEffect(() => {
    if (
      activeTab === "workflow" &&
      analysis &&
      brief &&
      !workflowBundle &&
      !isGeneratingWorkflow &&
      !workflowError
    ) {
      void ensureWorkflowsLoaded(false);
    }
  }, [
    activeTab,
    analysis,
    brief,
    workflowBundle,
    isGeneratingWorkflow,
    workflowError,
    ensureWorkflowsLoaded,
  ]);

  const handleUpdateWorkflow = useCallback(
    (updated: WorkflowDefinition) => {
      setWorkflowBundle((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          workflows: prev.workflows.map((w) =>
            w.category === updated.category ? updated : w
          ),
        };
      });
      setWorkflowDirty(true);
    },
    []
  );

  const handleSaveWorkflows = useCallback(() => {
    if (!analysis || !workflowBundle) return;
    const saved: StoredWorkflowBundle = {
      ...workflowBundle,
      savedAt: new Date().toISOString(),
    };
    setWorkflowBundle(saved);
    setWorkflowDirty(false);
    saveWorkflowBundle(analysis.original_request, saved);
    pushToast("Workflow changes saved");
  }, [analysis, pushToast, workflowBundle]);

  const handleSelectQuote = (quote: string) => {
    setActiveQuote((prev) =>
      prev && prev.toLowerCase() === quote.toLowerCase() ? null : quote
    );
  };

  return (
    <div id="top" className="min-h-dvh flex flex-col">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>

      <Header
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
            isAnalyzing={isAnalyzing}
            progressMessage={analysisProgress}
            errorMessage={analysisError}
            errorFallbackAvailable={errorFallbackAvailable}
            hasExistingAnalysis={Boolean(analysis)}
            onAnalyze={() => void runAnalysis(false)}
            onRetryAnalyze={() => void runAnalysis(false)}
            onRunFallback={() => void runAnalysis(true)}
            onRequestClearWorkspace={() => setConfirmClearOpen(true)}
            textareaRef={textareaRef}
          />
        </div>

        {isAnalyzing && partialFindings && (
          <div className="br-container pb-8" aria-live="polite">
            <div className="br-panel p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Loader2
                    size={16}
                    strokeWidth={1.75}
                    className="animate-spin"
                    style={{ color: "var(--royal-indigo)" }}
                    aria-hidden="true"
                  />
                  <span className="text-sm font-semibold" style={{ color: "var(--color-ink)" }}>
                    {analysisProgress || "Streaming requirement analysis…"}
                  </span>
                </div>
                {partialFindings.project_type && (
                  <span className="br-tag br-tag-confirmed">{partialFindings.project_type}</span>
                )}
              </div>

              {partialFindings.confirmed_requirements &&
                partialFindings.confirmed_requirements.length > 0 && (
                  <div className="pt-3 br-row-divider">
                    <p
                      className="text-xs font-semibold mb-2"
                      style={{ color: "var(--color-confirmed-ink)" }}
                    >
                      Confirmed Requirements ({partialFindings.confirmed_requirements.length})
                    </p>
                    <ul className="space-y-1.5 text-sm" style={{ color: "var(--color-ink-secondary)" }}>
                      {partialFindings.confirmed_requirements.map((item) => (
                        <li key={item.id}>
                          <span style={{ color: "var(--color-ink)" }}>{item.requirement}</span>{" "}
                          <span style={{ color: "var(--color-ink-muted)" }}>
                            ("{item.evidence_quote}")
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

              {partialFindings.unclear_statements &&
                partialFindings.unclear_statements.length > 0 && (
                  <div className="pt-3 br-row-divider">
                    <p
                      className="text-xs font-semibold mb-2"
                      style={{ color: "var(--color-unclear-ink)" }}
                    >
                      Unclear Statements ({partialFindings.unclear_statements.length})
                    </p>
                    <ul className="space-y-1 text-sm" style={{ color: "var(--color-ink-secondary)" }}>
                      {partialFindings.unclear_statements.map((item) => (
                        <li key={item.id}>
                          <span style={{ color: "var(--color-ink)" }}>"{item.phrase}"</span>:{" "}
                          {item.why_ambiguous}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

              {partialFindings.missing_information &&
                partialFindings.missing_information.length > 0 && (
                  <div className="pt-3 br-row-divider">
                    <p
                      className="text-xs font-semibold mb-2"
                      style={{ color: "var(--color-missing-ink)" }}
                    >
                      Missing Information ({partialFindings.missing_information.length})
                    </p>
                    <ul className="space-y-1 text-sm" style={{ color: "var(--color-ink-secondary)" }}>
                      {partialFindings.missing_information.map((item) => (
                        <li key={item.id}>
                          <span style={{ color: "var(--color-ink)" }}>{item.topic}</span>:{" "}
                          {item.why_needed}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
            </div>
          </div>
        )}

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
                          ? "Analysis complete"
                          : "Basic offline review"}
                      </p>
                      <span
                        className={`br-tag ${
                          analysis.metadata.engine === "gemini"
                            ? "br-tag-confirmed"
                            : "br-tag-unclear"
                        }`}
                      >
                        {analysis.metadata.engine === "gemini"
                          ? "Verified Extraction"
                          : "Offline Review"}
                      </span>
                      {analysis.metadata.web_research_used && (
                        <span className="br-tag br-tag-pending">
                          Google technical context included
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
                          Verification checks:{" "}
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
                      label: `Findings (${
                        analysis.confirmed_requirements.length +
                        analysis.unclear_statements.length +
                        analysis.missing_information.length
                      })`,
                    },
                    { id: "workflow", label: "Workflows" },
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
                      className={`br-btn br-btn-wrap text-xs ${
                        selected ? "br-btn-primary" : "br-btn-secondary"
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Persistent Evidence + Active Sections (Full width for interactive Workflow canvas) */}
            {activeTab === "workflow" ? (
              <div className="space-y-6">
                <Suspense
                  fallback={
                    <section className="br-panel p-6 flex items-center gap-3 text-sm">
                      <Loader2
                        size={18}
                        strokeWidth={1.75}
                        className="animate-spin"
                        style={{ color: "var(--royal-indigo)" }}
                        aria-hidden="true"
                      />
                      <span style={{ color: "var(--color-ink)" }}>
                        Loading interactive workflow canvas…
                      </span>
                    </section>
                  }
                >
                  <WorkflowPanel
                    workflows={workflowBundle?.workflows ?? []}
                    categories={workflowBundle?.categories ?? []}
                    activeCategory={activeWorkflowCategory}
                    onSelectCategory={setActiveWorkflowCategory}
                    onUpdateWorkflow={handleUpdateWorkflow}
                    onSaveWorkflows={handleSaveWorkflows}
                    onRegenerateWorkflows={() => void ensureWorkflowsLoaded(true)}
                    onRunFallbackWorkflows={() => void ensureWorkflowsLoaded(true, true)}
                    onNotify={pushToast}
                    onSelectEvidenceQuote={handleSelectQuote}
                    isGenerating={isGeneratingWorkflow}
                    errorMessage={workflowError}
                    engine={workflowBundle?.engine ?? null}
                    hasUnsavedChanges={workflowDirty}
                    savedAt={workflowBundle?.savedAt ?? null}
                  />
                </Suspense>

                {activeQuote && (
                  <EvidenceViewer
                    originalRequest={analysis.original_request}
                    projectType={analysis.project_type}
                    evidence={analysis.evidence}
                    activeQuote={activeQuote}
                    onClearActiveQuote={() => setActiveQuote(null)}
                  />
                )}
              </div>
            ) : (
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
            )}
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
