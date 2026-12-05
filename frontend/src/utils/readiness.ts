import type {
  ClientQuestion,
  ConfirmedRequirement,
  MissingInformation,
  PendingDecision,
  PriorityLevel,
  ReadinessSummary,
  UnclearStatement,
} from "../types/brief";
import type { StoredWorkflowBundle, WorkflowNodeStatus } from "../types/workflow";

const PRIORITY_WEIGHTS: Record<PriorityLevel, number> = {
  Critical: 3,
  Important: 2,
  Optional: 1,
};

const PRIORITY_RANK: Record<PriorityLevel, number> = {
  Critical: 0,
  Important: 1,
  Optional: 2,
};

const STOPWORDS = new Set([
  "the", "a", "an", "is", "are", "was", "were", "be", "to", "of", "in",
  "on", "for", "and", "or", "with", "that", "this", "what", "which", "who",
  "when", "where", "how", "should", "must", "need", "needs", "client",
  "project", "required", "missing", "clarify", "confirm", "specify",
]);

function meaningfulTokens(text: string): Set<string> {
  const matches = text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return new Set(matches.filter((t) => t.length > 2 && !STOPWORDS.has(t)));
}

function findLinkedQuestion(
  itemId: string,
  itemText: string,
  questions: ClientQuestion[]
): ClientQuestion | undefined {
  const direct = questions.find((q) => q.linked_item_id && q.linked_item_id === itemId);
  if (direct) return direct;

  const itemTokens = meaningfulTokens(itemText);
  if (itemTokens.size === 0) return undefined;

  let best: ClientQuestion | undefined;
  let bestScore = 0;

  for (const q of questions) {
    const qTokens = meaningfulTokens(`${q.addresses} ${q.question}`);
    if (qTokens.size === 0) continue;
    let overlap = 0;
    for (const tok of itemTokens) {
      if (qTokens.has(tok)) overlap++;
    }
    if (overlap === 0) continue;
    const sim = overlap / Math.max(1, Math.min(itemTokens.size, qTokens.size));
    if ((overlap >= 2 || sim >= 0.4) && sim > bestScore) {
      bestScore = sim;
      best = q;
    }
  }
  return best;
}

/**
 * Deterministic mirror of backend compute_readiness_score so client-side acceptances
 * update the score identically without calling any AI API.
 */
export function computeReadinessScore(
  confirmed: ConfirmedRequirement[],
  unclear: UnclearStatement[],
  missing: MissingInformation[],
  pending: PendingDecision[],
  questions: ClientQuestion[]
): ReadinessSummary {
  let confirmedWeight = 0;
  for (const c of confirmed) {
    const q = findLinkedQuestion(c.id, `${c.requirement} ${c.evidence_quote}`, questions);
    confirmedWeight += q ? PRIORITY_WEIGHTS[q.priority] ?? 2 : 2;
  }

  let openWeight = 0;
  for (const u of unclear) {
    const q = findLinkedQuestion(u.id, `${u.phrase} ${u.clarification_required}`, questions);
    openWeight += q ? PRIORITY_WEIGHTS[q.priority] ?? 2 : 2;
  }
  for (const m of missing) {
    const q = findLinkedQuestion(m.id, `${m.topic} ${m.why_needed}`, questions);
    const fallbackW = PRIORITY_WEIGHTS[m.impact] ?? 2;
    openWeight += q ? PRIORITY_WEIGHTS[q.priority] ?? fallbackW : fallbackW;
  }
  for (const p of pending) {
    const q = findLinkedQuestion(p.id, `${p.decision} ${p.options_or_context}`, questions);
    openWeight += q ? PRIORITY_WEIGHTS[q.priority] ?? 2 : 2;
  }

  const totalWeight = confirmedWeight + openWeight;
  const confirmedCount = confirmed.length;
  const totalCount =
    confirmedCount + unclear.length + missing.length + pending.length;

  const score =
    totalWeight === 0 || totalCount === 0
      ? 0
      : Math.max(0, Math.min(100, Math.round((confirmedWeight / totalWeight) * 100)));

  const band: ReadinessSummary["band"] =
    score <= 39 ? "Not ready" : score <= 74 ? "Needs clarification" : "Ready to plan";

  return {
    score,
    band,
    confirmed_count: confirmedCount,
    total_count: totalCount,
    confirmed_weight: confirmedWeight,
    total_weight: totalWeight,
    label: `${confirmedCount} of ${totalCount} details confirmed`,
  };
}

export function rankAndDeduplicateQuestions(questions: ClientQuestion[]): ClientQuestion[] {
  const sorted = [...questions].sort(
    (a, b) => (PRIORITY_RANK[a.priority] ?? 1) - (PRIORITY_RANK[b.priority] ?? 1)
  );
  const kept: ClientQuestion[] = [];
  for (const q of sorted) {
    const tokens = meaningfulTokens(q.question);
    const isDup = kept.some((prev) => {
      if (prev.question.trim().toLowerCase() === q.question.trim().toLowerCase()) {
        return true;
      }
      const prevTok = meaningfulTokens(prev.question);
      if (tokens.size === 0 || prevTok.size === 0) return false;
      let shared = 0;
      for (const t of tokens) {
        if (prevTok.has(t)) shared++;
      }
      const union = tokens.size + prevTok.size - shared;
      return union > 0 && shared / union >= 0.72;
    });
    if (!isDup) kept.push(q);
  }
  return kept;
}

function resolveInheritedStatus(
  statuses: WorkflowNodeStatus[]
): WorkflowNodeStatus {
  if (statuses.some((s) => s === "missing")) return "missing";
  if (statuses.some((s) => s === "unclear")) return "unclear";
  if (statuses.some((s) => s === "assumed" || s === "pending")) return "assumed";
  return "confirmed";
}

export function propagateStatusToWorkflowBundle(
  bundle: StoredWorkflowBundle | null,
  acceptedChanges: Array<{
    itemId: string;
    label: string;
    newStatus: WorkflowNodeStatus;
    replyQuote: string;
  }>,
  allItemStatuses?: Record<string, WorkflowNodeStatus>
): StoredWorkflowBundle | null {
  if (!bundle || acceptedChanges.length === 0) return bundle;

  const byId = new Map(acceptedChanges.map((c) => [c.itemId, c]));
  const combinedStatusMap = new Map<string, WorkflowNodeStatus>(
    Object.entries(allItemStatuses ?? {})
  );
  for (const c of acceptedChanges) {
    combinedStatusMap.set(c.itemId, c.newStatus);
  }

  const updatedWorkflows = bundle.workflows.map((wf) => ({
    ...wf,
    nodes: wf.nodes.map((node) => {
      if (node.source === "user" || node.isCustom) return node;

      let match = node.requirement_refs
        .map((ref) => byId.get(ref))
        .find((hit) => Boolean(hit));

      if (!match) {
        const nodeText = `${node.title} ${node.description}`.toLowerCase();
        match = acceptedChanges.find((c) => {
          const toks = meaningfulTokens(c.label);
          if (toks.size < 2) return false;
          let hits = 0;
          for (const t of toks) {
            if (nodeText.includes(t)) hits++;
          }
          return hits >= Math.min(2, toks.size);
        });
      }

      if (!match) return node;
      const nextEvidence =
        match.replyQuote && !node.evidence_refs.includes(match.replyQuote)
          ? [...node.evidence_refs, match.replyQuote]
          : node.evidence_refs;

      const resolvedStatuses = node.requirement_refs
        .map((ref) => combinedStatusMap.get(ref))
        .filter((s): s is WorkflowNodeStatus => Boolean(s));
      const nextStatus =
        resolvedStatuses.length > 0
          ? resolveInheritedStatus(resolvedStatuses)
          : match.newStatus;

      return {
        ...node,
        status: nextStatus,
        evidence_refs: nextEvidence,
      };
    }),
  }));

  return {
    ...bundle,
    workflows: updatedWorkflows,
  };
}
