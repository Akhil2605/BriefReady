import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Copy, Info, Loader2, RotateCcw, Trash2 } from "lucide-react";
import {
  ApiClientError,
  analyzeClientRequestStream,
  applyClientReply,
  generateWorkflows,
  regenerateBriefSection,
} from "./api/client";
import { AnalysisResults } from "./components/AnalysisResults";
import { ClarificationQuestions } from "./components/ClarificationQuestions";
import { ClientReplyPanel } from "./components/ClientReplyPanel";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { DeliverablesChecklist } from "./components/DeliverablesChecklist";
import { EvidenceViewer } from "./components/EvidenceViewer";
import { Footer } from "./components/Footer";
import { Header } from "./components/Header";
import { HowBriefReadyWorks } from "./components/HowBriefReadyWorks";
import { LandingIntro } from "./components/LandingIntro";
import { ProjectBriefEditor } from "./components/ProjectBriefEditor";
import { ReadinessScoreBar } from "./components/ReadinessScoreBar";
import { RequestAnalyzer, SAMPLE_CLIENT_REQUEST } from "./components/RequestAnalyzer";
import { TechnicalArchitectureSection } from "./components/TechnicalArchitectureSection";
import { ToastRegion, type ToastItem } from "./components/ToastRegion";

const WorkflowPanel = lazy(() =>
  import("./components/WorkflowPanel").then((m) => ({ default: m.WorkflowPanel }))
);
import type {
  AnalysisResult,
  ApplyReplyResponse,
  BriefSectionKey,
  ClientQuestion,
  ConfirmedRequirement,
  DeliverableItem,
  ProjectBrief,
  ReplyProposalItem,
  UnclearStatement,
} from "./types/brief";
import type {
  StoredWorkflowBundle,
  WorkflowCategoryId,
  WorkflowDefinition,
  WorkflowNodeStatus,
} from "./types/workflow";
import { exportBriefDocx, exportBriefPdf } from "./utils/briefExport";
import { formatCompleteBrief } from "./utils/formatters";
import {
  computeReadinessScore,
  propagateStatusToWorkflowBundle,
  rankAndDeduplicateQuestions,
} from "./utils/readiness";
import { scrollToElementAndFocus } from "./utils/scrollNavigation";
import { deriveWorkflowStageStates, type WorkflowStageId } from "./utils/workflowStages";
import {
  buildWorkflowCacheKey,
  clearCachedWorkflowBundle,
  clearSavedWorkspaceSnapshot,
  computeWorkflowLayout,
  loadCachedWorkflowBundle,
  loadSavedWorkspaceSnapshot,
  mergeRegeneratedWorkflow,
  saveWorkflowBundle,
  saveWorkspaceSnapshot,
} from "./utils/workflowLayout";

type WorkspaceTab =
  | "all"
  | "journey"
  | "findings"
  | "brief"
  | "deliverables"
  | "questions"
  | "workflow";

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
  const [activeEvidenceItemId, setActiveEvidenceItemId] = useState<string | null>(null);
  const [evidenceScrollKey, setEvidenceScrollKey] = useState(0);
  const [findingFocusKey, setFindingFocusKey] = useState(0);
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

  const [replyText, setReplyText] = useState("");
  const [isApplyingReply, setIsApplyingReply] = useState(false);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [replyErrorFallbackAvailable, setReplyErrorFallbackAvailable] = useState(false);
  const [replyEvaluation, setReplyEvaluation] = useState<ApplyReplyResponse | null>(null);
  const [acceptedReplyIds, setAcceptedReplyIds] = useState<Set<string>>(new Set());
  const [handoffCompleted, setHandoffCompleted] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const resultsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const savedSnap = loadSavedWorkspaceSnapshot();
    if (!savedSnap) return;
    setAnalysis(savedSnap.analysis);
    setBrief(savedSnap.brief);
    setDeliverables(savedSnap.deliverables);
    setQuestions(savedSnap.questions);
    const cachedWf = loadCachedWorkflowBundle(savedSnap.analysis);
    setWorkflowBundle(cachedWf);
    if (cachedWf?.workflows[0]) {
      setActiveWorkflowCategory(cachedWf.workflows[0].category);
    }
  }, []);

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
      setQuestions(rankAndDeduplicateQuestions(result.client_questions));
      setPartialFindings(null);
      setWorkflowError(null);
      setWorkflowDirty(false);
      setActiveEvidenceItemId(null);
      setReplyText("");
      setReplyError(null);
      setReplyErrorFallbackAvailable(false);
      setReplyEvaluation(null);
      setAcceptedReplyIds(new Set());
      setHandoffCompleted(false);
      const cachedWf = loadCachedWorkflowBundle(result);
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
    setHandoffCompleted(true);
  };

  const handleDownloadBriefPdf = () => {
    if (!analysis || !brief) return;
    exportBriefPdf(analysis, brief, deliverables, questions);
    setHandoffCompleted(true);
    pushToast("Downloaded project brief PDF");
  };

  const handleDownloadBriefDocx = () => {
    if (!analysis || !brief) return;
    exportBriefDocx(analysis, brief, deliverables, questions);
    setHandoffCompleted(true);
    pushToast("Downloaded Word (.docx) specification");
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
    clearSavedWorkspaceSnapshot();
    setRequestText("");
    setAnalysis(null);
    setPartialFindings(null);
    setBrief(null);
    setDeliverables([]);
    setQuestions([]);
    setWorkflowBundle(null);
    setWorkflowError(null);
    setWorkflowDirty(false);
    setReplyText("");
    setReplyError(null);
    setReplyErrorFallbackAvailable(false);
    setReplyEvaluation(null);
    setAcceptedReplyIds(new Set());
    setHandoffCompleted(false);
    setActiveQuote(null);
    setActiveEvidenceItemId(null);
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
        const cached = loadCachedWorkflowBundle(analysis);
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
          cacheKey: buildWorkflowCacheKey(analysis),
          savedAt: new Date().toISOString(),
          engine: resp.engine,
          model: resp.model,
          workflows: mergedWorkflows,
          categories: resp.categories,
          validation_notes: resp.validation_notes,
        };
        setWorkflowBundle(nextBundle);
        setWorkflowDirty(false);
        saveWorkflowBundle(analysis, nextBundle);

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
    if (activeTab === "workflow" && analysis && !workflowBundle) {
      const cached = loadCachedWorkflowBundle(analysis);
      if (cached && cached.workflows.length > 0) {
        setWorkflowBundle(cached);
        setActiveWorkflowCategory(cached.workflows[0].category);
      }
    }
  }, [activeTab, analysis, workflowBundle]);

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
    if (!analysis || !brief || !workflowBundle) return;
    const saved: StoredWorkflowBundle = {
      ...workflowBundle,
      cacheKey: buildWorkflowCacheKey(analysis),
      savedAt: new Date().toISOString(),
    };
    setWorkflowBundle(saved);
    setWorkflowDirty(false);
    saveWorkflowBundle(analysis, saved);
    saveWorkspaceSnapshot({
      cacheKey: saved.cacheKey,
      savedAt: saved.savedAt,
      analysis,
      brief,
      deliverables,
      questions,
    });
    pushToast("Workflow changes saved to browser storage");
  }, [analysis, brief, deliverables, pushToast, questions, workflowBundle]);

  const handleDeleteSavedWorkflows = useCallback(() => {
    if (analysis) {
      clearCachedWorkflowBundle(analysis);
    }
    clearSavedWorkspaceSnapshot();
    setWorkflowBundle(null);
    setWorkflowDirty(false);
    setWorkflowError(null);
    pushToast("Saved workflow deleted from browser storage");
  }, [analysis, pushToast]);

  const analysisItemsById = useMemo(() => {
    const map: Record<string, { label: string; status: WorkflowNodeStatus; quote?: string }> = {};
    if (!analysis) return map;
    for (const item of analysis.confirmed_requirements) {
      map[item.id] = {
        label: item.requirement,
        status: item.evidence_verified === false ? "assumed" : "confirmed",
        quote: item.evidence_verified === false ? undefined : item.evidence_quote,
      };
    }
    for (const item of analysis.unclear_statements) {
      map[item.id] = {
        label: `${item.phrase}: ${item.clarification_required}`,
        status: "unclear",
        quote: item.phrase,
      };
    }
    for (const item of analysis.missing_information) {
      map[item.id] = {
        label: `${item.topic}: ${item.why_needed}`,
        status: "missing",
      };
    }
    for (const item of analysis.pending_decisions) {
      map[item.id] = {
        label: item.decision,
        status: "assumed",
      };
    }
    return map;
  }, [analysis]);

  const handleSelectQuote = (quote: string, itemId?: string) => {
    setActiveEvidenceItemId(itemId ?? null);
    setActiveQuote(quote);
    setEvidenceScrollKey((k) => k + 1);
  };

  const handleSelectEvidenceItem = (itemId: string, quote: string) => {
    setActiveEvidenceItemId((prev) => {
      const next = prev === itemId ? null : itemId;
      setActiveQuote(next ? quote : null);
      return next;
    });
    setEvidenceScrollKey((k) => k + 1);
  };

  const handleFocusItemFromHighlight = (itemId: string, quote: string) => {
    setActiveEvidenceItemId(itemId);
    setActiveQuote(quote);
    if (activeTab !== "all" && activeTab !== "findings") {
      setActiveTab("findings");
    }
    setFindingFocusKey((k) => k + 1);
  };

  const currentReadiness = useMemo(() => {
    if (!analysis) return null;
    return computeReadinessScore(
      analysis.confirmed_requirements,
      analysis.unclear_statements,
      analysis.missing_information,
      analysis.pending_decisions,
      questions
    );
  }, [analysis, questions]);

  const journeyState = useMemo(
    () =>
      deriveWorkflowStageStates({
        requestText,
        isAnalyzing,
        analysis,
        brief,
        deliverables,
        questions,
        replyText,
        replyEvaluation,
        acceptedReplyCount: acceptedReplyIds.size,
        readiness: currentReadiness,
        handoffCompleted,
      }),
    [
      acceptedReplyIds.size,
      analysis,
      brief,
      currentReadiness,
      deliverables,
      handoffCompleted,
      isAnalyzing,
      questions,
      replyEvaluation,
      replyText,
      requestText,
    ]
  );

  const handleNavigateStage = useCallback(
    (stageId: WorkflowStageId) => {
      if (!analysis) {
        void scrollToElementAndFocus("analyzer", "textarea");
        return;
      }
      if (stageId === "submit") {
        void scrollToElementAndFocus("analyzer", "textarea");
        return;
      }
      if (stageId === "understand" || stageId === "review") {
        setActiveTab("findings");
        requestAnimationFrame(() =>
          requestAnimationFrame(() => void scrollToElementAndFocus("findings-panel"))
        );
        return;
      }
      if (stageId === "clarify") {
        setActiveTab("questions");
        requestAnimationFrame(() =>
          requestAnimationFrame(() => void scrollToElementAndFocus("questions-panel"))
        );
        return;
      }
      if (stageId === "refine") {
        setActiveTab("questions");
        requestAnimationFrame(() =>
          requestAnimationFrame(() => void scrollToElementAndFocus("reply-panel", "textarea"))
        );
        return;
      }
      if (stageId === "brief") {
        setActiveTab("brief");
        requestAnimationFrame(() =>
          requestAnimationFrame(() => void scrollToElementAndFocus("brief-panel"))
        );
        return;
      }
      setActiveTab("journey");
      requestAnimationFrame(() =>
        requestAnimationFrame(() => void scrollToElementAndFocus("wf-stage-7-title"))
      );
    },
    [analysis]
  );

  const handleApplyReply = useCallback(
    async (useFallback = false) => {
      if (!analysis || isApplyingReply || !replyText.trim()) return;
      setIsApplyingReply(true);
      setReplyError(null);
      setReplyErrorFallbackAvailable(false);
      try {
        const res = await applyClientReply(replyText, analysis, questions, {
          useFallback,
        });
        setReplyEvaluation(res);
        setAcceptedReplyIds(new Set());
      } catch (err) {
        if (err instanceof ApiClientError) {
          setReplyError(err.message);
          setReplyErrorFallbackAvailable(err.fallbackAvailable);
        } else {
          setReplyError("Unable to evaluate client reply right now.");
          setReplyErrorFallbackAvailable(true);
        }
      } finally {
        setIsApplyingReply(false);
      }
    },
    [analysis, isApplyingReply, questions, replyText]
  );

  const acceptReplyProposals = useCallback(
    (toAccept: ReplyProposalItem[]) => {
      if (!analysis || toAccept.length === 0) return;

      const freshAccepted = toAccept.filter(
        (p) => p.can_accept && p.quote_verified && !acceptedReplyIds.has(p.item_id)
      );
      if (freshAccepted.length === 0) return;

      const confirmedSet = new Map<string, ReplyProposalItem>();
      const unclearSet = new Map<string, ReplyProposalItem>();
      for (const p of freshAccepted) {
        if (p.new_status === "confirmed") confirmedSet.set(p.item_id, p);
        else if (p.new_status === "unclear") unclearSet.set(p.item_id, p);
      }

      const nextConfirmed: ConfirmedRequirement[] = [...analysis.confirmed_requirements];
      const existingConfirmedIds = new Set(nextConfirmed.map((c) => c.id));
      for (const [pid, prop] of confirmedSet.entries()) {
        if (!existingConfirmedIds.has(pid)) {
          nextConfirmed.push({
            id: pid,
            requirement: prop.item_label,
            evidence_quote: prop.reply_quote,
            explanation: prop.reason || "Confirmed via verified client reply.",
            source_label: "Client Provided",
            status: "confirmed",
            start_offset: null,
            end_offset: null,
            evidence_verified: true,
          });
        }
      }

      const nextUnclear: UnclearStatement[] = [];
      for (const u of analysis.unclear_statements) {
        if (confirmedSet.has(u.id)) continue;
        if (unclearSet.has(u.id)) {
          const p = unclearSet.get(u.id)!;
          nextUnclear.push({
            ...u,
            why_ambiguous: p.reason || u.why_ambiguous,
            status: "unclear",
          });
        } else {
          nextUnclear.push(u);
        }
      }

      const nextMissing = analysis.missing_information.filter((m) => {
        if (confirmedSet.has(m.id)) return false;
        if (unclearSet.has(m.id)) {
          const p = unclearSet.get(m.id)!;
          nextUnclear.push({
            id: m.id,
            phrase: p.reply_quote || m.topic,
            why_ambiguous: p.reason,
            clarification_required: m.why_needed,
            source_label: "Client Provided",
            status: "unclear",
            evidence_verified: false,
          });
          return false;
        }
        return true;
      });

      const nextPending = analysis.pending_decisions.filter((d) => {
        if (confirmedSet.has(d.id)) return false;
        if (unclearSet.has(d.id)) {
          const p = unclearSet.get(d.id)!;
          nextUnclear.push({
            id: d.id,
            phrase: p.reply_quote || d.decision,
            why_ambiguous: p.reason,
            clarification_required: d.options_or_context,
            source_label: "Client Provided",
            status: "unclear",
            evidence_verified: false,
          });
          return false;
        }
        return true;
      });

      const nextReadiness = computeReadinessScore(
        nextConfirmed,
        nextUnclear,
        nextMissing,
        nextPending,
        questions
      );

      setAnalysis((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          confirmed_requirements: nextConfirmed,
          unclear_statements: nextUnclear,
          missing_information: nextMissing,
          pending_decisions: nextPending,
          readiness: nextReadiness,
        };
      });

      setAcceptedReplyIds((prev) => {
        const next = new Set(prev);
        for (const p of freshAccepted) next.add(p.item_id);
        return next;
      });

      // Propagate status upgrades directly into live & cached workflows without extra AI calls.
      const wfChanges = freshAccepted.map((p) => ({
        itemId: p.item_id,
        label: p.item_label,
        newStatus: p.new_status as WorkflowNodeStatus,
        replyQuote: p.reply_quote,
      }));
      setWorkflowBundle((prev) => {
        const targetBundle = prev ?? loadCachedWorkflowBundle(analysis);
        const itemStatuses: Record<string, WorkflowNodeStatus> = {};
        for (const [k, v] of Object.entries(analysisItemsById)) {
          itemStatuses[k] = v.status;
        }
        const updated = propagateStatusToWorkflowBundle(
          targetBundle,
          wfChanges,
          itemStatuses
        );
        if (updated) {
          saveWorkflowBundle(analysis, updated);
        }
        return updated;
      });

      pushToast(
        freshAccepted.length === 1
          ? "Accepted 1 scope update"
          : `Accepted ${freshAccepted.length} verified updates`
      );
    },
    [acceptedReplyIds, analysis, pushToast, questions]
  );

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

        {!analysis && (
          <div className="br-container pb-8">
            <HowBriefReadyWorks
              journey={journeyState}
              analysis={null}
              hasAnalysis={false}
              onNavigateStage={handleNavigateStage}
              onLoadSampleRequest={handleTrySample}
              onDownloadBriefPdf={handleDownloadBriefPdf}
              onDownloadBriefDocx={handleDownloadBriefDocx}
              onCopyHandoff={handleCopyCompleteBrief}
            />
          </div>
        )}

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
                    { id: "journey", label: "How BriefReady Works" },
                    {
                      id: "findings",
                      label: `Findings (${
                        analysis.confirmed_requirements.length +
                        analysis.unclear_statements.length +
                        analysis.missing_information.length
                      })`,
                    },
                    { id: "brief", label: "Project brief (13 fields)" },
                    { id: "deliverables", label: `Deliverables (${deliverables.length})` },
                    { id: "questions", label: `Client questions (${questions.length})` },
                    { id: "workflow", label: "Project Flow Diagrams" },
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

            {/* Deterministic Specification Readiness Score */}
            {currentReadiness && <ReadinessScoreBar readiness={currentReadiness} />}

            {/* Persistent Evidence + Active Sections */}
            {activeTab === "journey" ? (
              <div className="space-y-6">
                <HowBriefReadyWorks
                  journey={journeyState}
                  analysis={analysis}
                  hasAnalysis
                  onNavigateStage={handleNavigateStage}
                  onDownloadBriefPdf={handleDownloadBriefPdf}
                  onDownloadBriefDocx={handleDownloadBriefDocx}
                  onCopyHandoff={handleCopyCompleteBrief}
                  onOpenScopeDiagrams={() => setActiveTab("workflow")}
                />
              </div>
            ) : activeTab === "workflow" ? (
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
                    onDeleteSavedWorkflows={handleDeleteSavedWorkflows}
                    onGenerateWorkflows={() => void ensureWorkflowsLoaded(false)}
                    onRegenerateWorkflows={() => void ensureWorkflowsLoaded(true)}
                    onRunFallbackWorkflows={() => void ensureWorkflowsLoaded(true, true)}
                    onNotify={pushToast}
                    onSelectEvidenceQuote={handleSelectQuote}
                    analysisItemsById={analysisItemsById}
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
                    activeItemId={activeEvidenceItemId}
                    activeQuote={activeQuote}
                    scrollTriggerKey={evidenceScrollKey}
                    onFocusItemFromHighlight={handleFocusItemFromHighlight}
                    onClearActiveQuote={() => {
                      setActiveQuote(null);
                      setActiveEvidenceItemId(null);
                    }}
                  />
                )}
              </div>
            ) : (
              <div className="br-workspace-grid">
                <EvidenceViewer
                  originalRequest={analysis.original_request}
                  projectType={analysis.project_type}
                  evidence={analysis.evidence}
                  activeItemId={activeEvidenceItemId}
                  activeQuote={activeQuote}
                  scrollTriggerKey={evidenceScrollKey}
                  onFocusItemFromHighlight={handleFocusItemFromHighlight}
                  onClearActiveQuote={() => {
                    setActiveQuote(null);
                    setActiveEvidenceItemId(null);
                  }}
                />

                <div className="space-y-6 min-w-0">
                  {(activeTab === "all" || activeTab === "findings") && (
                    <div id="findings-panel">
                      <AnalysisResults
                        analysis={analysis}
                        activeItemId={activeEvidenceItemId}
                        activeQuote={activeQuote}
                        focusTriggerKey={findingFocusKey}
                        onSelectEvidenceItem={handleSelectEvidenceItem}
                        onCopySection={handleCopyText}
                      />
                    </div>
                  )}

                  {(activeTab === "all" || activeTab === "brief") && (
                    <div id="brief-panel">
                      <ProjectBriefEditor
                        brief={brief}
                        regeneratingKey={regeneratingKey}
                        onUpdateField={handleUpdateBriefField}
                        onRegenerateSection={handleRegenerateSection}
                        onCopySection={handleCopyText}
                        onCopyCompleteBrief={handleCopyCompleteBrief}
                      />
                    </div>
                  )}

                  {(activeTab === "all" || activeTab === "deliverables") && (
                    <div id="deliverables-panel">
                      <DeliverablesChecklist
                        deliverables={deliverables}
                        onChange={setDeliverables}
                        onCopySection={handleCopyText}
                      />
                    </div>
                  )}

                  {(activeTab === "all" || activeTab === "questions") && (
                    <div id="questions-panel" className="space-y-6">
                      <ClarificationQuestions
                        questions={questions}
                        onChange={(next) => setQuestions(rankAndDeduplicateQuestions(next))}
                        onCopySection={handleCopyText}
                      />

                      {currentReadiness && (
                        <div id="reply-panel">
                          <ClientReplyPanel
                            replyText={replyText}
                            onChangeReplyText={setReplyText}
                            isApplying={isApplyingReply}
                            errorMessage={replyError}
                            errorFallbackAvailable={replyErrorFallbackAvailable}
                            evaluation={replyEvaluation}
                            acceptedIds={acceptedReplyIds}
                            currentReadiness={currentReadiness}
                            onApplyReply={(useFallback) => void handleApplyReply(useFallback)}
                            onAcceptProposal={(prop) => acceptReplyProposals([prop])}
                            onAcceptAllVerified={() => {
                              if (replyEvaluation) {
                                acceptReplyProposals(replyEvaluation.proposals);
                              }
                            }}
                          />
                        </div>
                      )}
                    </div>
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

            {activeTab === "all" && (
              <div className="pt-2">
                <HowBriefReadyWorks
                  journey={journeyState}
                  analysis={analysis}
                  hasAnalysis
                  onNavigateStage={handleNavigateStage}
                  onDownloadBriefPdf={handleDownloadBriefPdf}
                  onDownloadBriefDocx={handleDownloadBriefDocx}
                  onCopyHandoff={handleCopyCompleteBrief}
                  onOpenScopeDiagrams={() => setActiveTab("workflow")}
                />
              </div>
            )}
          </div>
        )}

        <TechnicalArchitectureSection />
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
