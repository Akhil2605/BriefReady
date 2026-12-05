import dagre from "@dagrejs/dagre";
import type { AnalysisResult, ClientQuestion, DeliverableItem, ProjectBrief } from "../types/brief";
import type {
  StoredWorkflowBundle,
  WorkflowDefinition,
  WorkflowEdgeItem,
  WorkflowNodeItem,
} from "../types/workflow";

const STORAGE_PREFIX = "briefready_workflow_v2_";
const SAVED_WORKSPACE_KEY = "briefready_saved_workspace_v2";

export interface SavedWorkspaceSnapshot {
  cacheKey: string;
  savedAt: string;
  analysis: AnalysisResult;
  brief: ProjectBrief;
  deliverables: DeliverableItem[];
  questions: ClientQuestion[];
}

/** Pure TypeScript synchronous FIPS 180-4 SHA-256 hex digest (works across http/https/test envs). */
export function sha256Hex(input: string): string {
  const bytes = new TextEncoder().encode(input);
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);

  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const W = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let i = 0; i < paddedLen; i += 64) {
    for (let t = 0; t < 16; t++) {
      W[t] = view.getUint32(i + t * 4, false);
    }
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(W[t - 15], 7) ^ rotr(W[t - 15], 18) ^ (W[t - 15] >>> 3);
      const s1 = rotr(W[t - 2], 17) ^ rotr(W[t - 2], 19) ^ (W[t - 2] >>> 10);
      W[t] = (W[t - 16] + s0 + W[t - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[t] + W[t]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  return Array.from(H, (v) => v.toString(16).padStart(8, "0")).join("");
}

function canonicalAnalysisString(analysis: AnalysisResult | string): string {
  if (typeof analysis === "string") {
    return analysis.trim().replace(/\s+/g, " ");
  }
  return JSON.stringify({
    original_request: analysis.original_request.trim().replace(/\s+/g, " "),
    project_type: analysis.project_type.trim(),
    confirmed_requirements: analysis.confirmed_requirements.map((r) => ({
      id: r.id,
      requirement: r.requirement,
      evidence_quote: r.evidence_quote,
    })),
    unclear_statements: analysis.unclear_statements.map((u) => ({
      id: u.id,
      phrase: u.phrase,
      clarification_required: u.clarification_required,
    })),
    missing_information: analysis.missing_information.map((m) => ({
      id: m.id,
      topic: m.topic,
      impact: m.impact,
    })),
    pending_decisions: analysis.pending_decisions.map((p) => ({
      id: p.id,
      decision: p.decision,
      owner: p.owner,
    })),
  });
}

/** Deterministic SHA-256 cache key of the analyzed requirement set. */
export function buildWorkflowCacheKey(analysisOrText: AnalysisResult | string): string {
  const digest = sha256Hex(canonicalAnalysisString(analysisOrText));
  return `${STORAGE_PREFIX}${digest}`;
}

function normalizeWorkflowBundle(raw: StoredWorkflowBundle): StoredWorkflowBundle | null {
  if (!raw || !Array.isArray(raw.workflows) || raw.workflows.length === 0) {
    return null;
  }
  const normalizedWorkflows: WorkflowDefinition[] = raw.workflows
    .filter((wf) => wf && Array.isArray(wf.nodes) && wf.nodes.length > 0)
    .map((wf) => ({
      ...wf,
      title: wf.title || "Project Workflow",
      description: wf.description || "",
      nodes: wf.nodes.map((n) => ({
        ...n,
        title: n.title || "Step",
        description: n.description || "",
        status: n.status || "assumed",
        requirement_refs: Array.isArray(n.requirement_refs) ? n.requirement_refs : [],
        evidence_refs: Array.isArray(n.evidence_refs) ? n.evidence_refs : [],
        dependencies: Array.isArray(n.dependencies) ? n.dependencies : [],
      })),
      edges: Array.isArray(wf.edges) ? wf.edges : [],
      decision_branches: Array.isArray(wf.decision_branches) ? wf.decision_branches : [],
    }));
  if (normalizedWorkflows.length === 0) return null;
  const categories =
    Array.isArray(raw.categories) && raw.categories.length > 0
      ? raw.categories
      : normalizedWorkflows.map((wf) => ({
          category: wf.category,
          label: wf.title,
          supported: true,
          reason: "",
        }));
  return {
    ...raw,
    workflows: normalizedWorkflows,
    categories,
    validation_notes: Array.isArray(raw.validation_notes) ? raw.validation_notes : [],
  };
}

export function loadCachedWorkflowBundle(
  analysisOrText: AnalysisResult | string
): StoredWorkflowBundle | null {
  try {
    const key = buildWorkflowCacheKey(analysisOrText);
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredWorkflowBundle;
    return normalizeWorkflowBundle(parsed);
  } catch {
    return null;
  }
}

export function saveWorkflowBundle(
  analysisOrText: AnalysisResult | string,
  bundle: StoredWorkflowBundle
): void {
  try {
    const key = buildWorkflowCacheKey(analysisOrText);
    window.localStorage.setItem(key, JSON.stringify({ ...bundle, cacheKey: key }));
  } catch {
    // Ignore storage quota or private browsing errors gracefully.
  }
}

export function clearCachedWorkflowBundle(analysisOrText: AnalysisResult | string): void {
  try {
    window.localStorage.removeItem(buildWorkflowCacheKey(analysisOrText));
  } catch {
    // Ignore storage errors gracefully.
  }
}

export function saveWorkspaceSnapshot(snapshot: SavedWorkspaceSnapshot): void {
  try {
    window.localStorage.setItem(SAVED_WORKSPACE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors gracefully.
  }
}

export function loadSavedWorkspaceSnapshot(): SavedWorkspaceSnapshot | null {
  try {
    const raw = window.localStorage.getItem(SAVED_WORKSPACE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedWorkspaceSnapshot;
    const a = parsed?.analysis;
    if (
      !a?.original_request ||
      !parsed?.brief ||
      !Array.isArray(a.confirmed_requirements) ||
      !Array.isArray(a.unclear_statements) ||
      !Array.isArray(a.missing_information) ||
      !Array.isArray(a.pending_decisions) ||
      !Array.isArray(a.evidence)
    ) {
      return null;
    }
    return {
      ...parsed,
      deliverables: Array.isArray(parsed.deliverables) ? parsed.deliverables : [],
      questions: Array.isArray(parsed.questions) ? parsed.questions : [],
    };
  } catch {
    return null;
  }
}

export function clearSavedWorkspaceSnapshot(): void {
  try {
    window.localStorage.removeItem(SAVED_WORKSPACE_KEY);
  } catch {
    // Ignore storage errors gracefully.
  }
}

export function getNodeDimensions(node: Pick<WorkflowNodeItem, "type">): {
  width: number;
  height: number;
} {
  if (node.type === "start" || node.type === "end") {
    return { width: 224, height: 86 };
  }
  if (node.type === "decision") {
    return { width: 236, height: 152 };
  }
  return { width: 240, height: 96 };
}

/** Compute non-overlapping layered coordinates via @dagrejs/dagre. */
export function computeWorkflowLayout(
  nodes: WorkflowNodeItem[],
  edges: WorkflowEdgeItem[],
  preserveExistingPositions = true
): WorkflowNodeItem[] {
  if (nodes.length === 0) return [];

  const allHavePositions =
    preserveExistingPositions &&
    nodes.every(
      (n) =>
        n.position &&
        typeof n.position.x === "number" &&
        typeof n.position.y === "number"
    );
  if (allHavePositions) {
    return nodes;
  }

  try {
    const graph = new dagre.graphlib.Graph();
    graph.setGraph({
      rankdir: "TB",
      nodesep: 68,
      ranksep: 88,
      edgesep: 32,
      marginx: 32,
      marginy: 32,
    });
    graph.setDefaultEdgeLabel(() => ({}));

    const nodeIds = new Set(nodes.map((n) => n.id));
    for (const node of nodes) {
      const dims = getNodeDimensions(node);
      graph.setNode(node.id, { width: dims.width, height: dims.height });
    }

    for (const edge of edges) {
      if (nodeIds.has(edge.source) && nodeIds.has(edge.target) && edge.source !== edge.target) {
        graph.setEdge(edge.source, edge.target);
      }
    }

    dagre.layout(graph);

    return nodes.map((node, index) => {
      const dims = getNodeDimensions(node);
      const positioned = graph.node(node.id);
      const x =
        positioned && Number.isFinite(positioned.x)
          ? Math.round(positioned.x - dims.width / 2)
          : 60 + (index % 2) * 280;
      const y =
        positioned && Number.isFinite(positioned.y)
          ? Math.round(positioned.y - dims.height / 2)
          : 40 + Math.floor(index / 2) * 160;
      return {
        ...node,
        position: { x, y },
      };
    });
  } catch {
    return nodes.map((node, index) => ({
      ...node,
      position: {
        x: 60 + (index % 2) * 290,
        y: 40 + Math.floor(index / 2) * 160,
      },
    }));
  }
}

export function deriveNodeDependencies(
  nodes: WorkflowNodeItem[],
  edges: WorkflowEdgeItem[]
): WorkflowNodeItem[] {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const incoming = new Map<string, string[]>();
  for (const n of nodes) incoming.set(n.id, []);

  for (const e of edges) {
    const src = byId.get(e.source);
    if (!src) continue;
    const list = incoming.get(e.target);
    if (list && !list.includes(src.title)) {
      list.push(src.title);
    }
  }

  return nodes.map((n) => ({
    ...n,
    dependencies: incoming.get(n.id) ?? [],
  }));
}

/** Merge regenerated workflows while preserving user-added nodes (`source === "user"`) and edited nodes with stable IDs. */
export function mergeRegeneratedWorkflow(
  existing: WorkflowDefinition | undefined,
  regenerated: WorkflowDefinition
): WorkflowDefinition {
  if (!existing) return regenerated;

  const prevById = new Map(existing.nodes.map((n) => [n.id, n]));
  const userAddedNodes = existing.nodes.filter(
    (n) => n.source === "user" || n.isCustom
  );
  const regenIds = new Set(regenerated.nodes.map((n) => n.id));

  const mergedRegenNodes = regenerated.nodes.map((node) => {
    const prev = prevById.get(node.id);
    if (prev && prev.userEdited && prev.source !== "user" && !prev.isCustom) {
      return {
        ...node,
        title: prev.title,
        description: prev.description,
        position: prev.position ?? node.position,
        userEdited: true,
      };
    }
    if (prev?.position && !node.position) {
      return { ...node, position: prev.position };
    }
    return node;
  });

  const combinedNodes: WorkflowNodeItem[] = [
    ...mergedRegenNodes,
    ...userAddedNodes.filter((n) => !regenIds.has(n.id)),
  ];

  const validNodeIds = new Set(combinedNodes.map((n) => n.id));
  const userIds = new Set(userAddedNodes.map((n) => n.id));

  const mergedEdges: WorkflowEdgeItem[] = [...regenerated.edges];
  const seenEdgeKey = new Set(
    mergedEdges.map((e) => `${e.source}->${e.target}:${e.label.toLowerCase()}`)
  );

  for (const e of existing.edges) {
    const touchesUserNode = userIds.has(e.source) || userIds.has(e.target);
    if (!touchesUserNode && !e.userEdited) continue;
    if (!validNodeIds.has(e.source) || !validNodeIds.has(e.target)) continue;
    const key = `${e.source}->${e.target}:${e.label.toLowerCase()}`;
    if (!seenEdgeKey.has(key)) {
      seenEdgeKey.add(key);
      mergedEdges.push(e);
    }
  }

  return {
    ...regenerated,
    nodes: deriveNodeDependencies(combinedNodes, mergedEdges),
    edges: mergedEdges,
  };
}
