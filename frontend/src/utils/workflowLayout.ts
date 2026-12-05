import type {
  StoredWorkflowBundle,
  WorkflowDefinition,
  WorkflowEdgeItem,
  WorkflowNodeItem,
  WorkflowPosition,
} from "../types/workflow";

const STORAGE_PREFIX = "briefready_workflow_v1_";

export function buildWorkflowCacheKey(originalRequest: string): string {
  const normalized = originalRequest.trim().replace(/\s+/g, " ").toLowerCase();
  let hash = 0x811c9dc5;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return `${STORAGE_PREFIX}${(hash >>> 0).toString(16)}`;
}

export function loadCachedWorkflowBundle(originalRequest: string): StoredWorkflowBundle | null {
  try {
    const key = buildWorkflowCacheKey(originalRequest);
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredWorkflowBundle;
    if (!parsed || !Array.isArray(parsed.workflows)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveWorkflowBundle(
  originalRequest: string,
  bundle: StoredWorkflowBundle
): boolean {
  try {
    const key = buildWorkflowCacheKey(originalRequest);
    window.localStorage.setItem(key, JSON.stringify({ ...bundle, cacheKey: key }));
    return true;
  } catch {
    return false;
  }
}

export function clearCachedWorkflowBundle(originalRequest: string): void {
  try {
    if (!originalRequest.trim()) return;
    window.localStorage.removeItem(buildWorkflowCacheKey(originalRequest));
  } catch {
    // Ignore storage unavailability
  }
}

export function getNodeDimensions(node: Pick<WorkflowNodeItem, "type">): {
  width: number;
  height: number;
} {
  if (node.type === "decision") return { width: 224, height: 148 };
  if (node.type === "start" || node.type === "end") return { width: 216, height: 84 };
  return { width: 236, height: 112 };
}

/**
 * Compute deterministic hierarchical (top-to-bottom) positions for nodes,
 * offsetting `no` / side branches horizontally so decision flows remain legible.
 */
export function computeWorkflowLayout(
  nodes: WorkflowNodeItem[],
  edges: WorkflowEdgeItem[],
  preserveExistingPositions = false
): WorkflowNodeItem[] {
  if (nodes.length === 0) return [];

  const outgoing = new Map<string, WorkflowEdgeItem[]>();
  const inDegree = new Map<string, number>();
  for (const n of nodes) {
    outgoing.set(n.id, []);
    inDegree.set(n.id, 0);
  }
  for (const e of edges) {
    if (outgoing.has(e.source) && inDegree.has(e.target)) {
      outgoing.get(e.source)!.push(e);
      inDegree.set(e.target, (inDegree.get(e.target) ?? 0) + 1);
    }
  }

  const levelMap = new Map<string, number>();
  const laneMap = new Map<string, number>();
  const visited = new Set<string>();
  const onStack = new Set<string>();

  const roots = nodes.filter((n) => (inDegree.get(n.id) ?? 0) === 0 || n.type === "start");
  const startList = roots.length > 0 ? roots.map((r) => r.id) : [nodes[0].id];

  // Longest-path DFS layering (skipping cycles) so parent dependencies sit strictly above targets.
  const assignDepth = (id: string, depth: number, lane: number) => {
    const prevDepth = levelMap.get(id);
    if (prevDepth !== undefined && depth <= prevDepth && visited.has(id)) {
      return;
    }
    visited.add(id);
    onStack.add(id);
    levelMap.set(id, depth);
    if (!laneMap.has(id) || lane > (laneMap.get(id) ?? 0)) {
      laneMap.set(id, lane);
    }

    const outs = outgoing.get(id) ?? [];
    outs.forEach((edge, idx) => {
      if (onStack.has(edge.target)) return; // Skip cycle back-edge cleanly
      let nextLane = lane;
      if (edge.branch === "no" || (outs.length > 1 && idx > 0)) {
        nextLane = lane + idx + (edge.branch === "no" ? 1 : 0);
      }
      assignDepth(edge.target, depth + 1, nextLane);
    });

    onStack.delete(id);
  };

  startList.forEach((id, idx) => {
    assignDepth(id, 0, idx);
  });

  // Place disconnected custom/remaining nodes at the bottom/side cleanly.
  let maxLevel = 0;
  for (const lvl of levelMap.values()) {
    if (lvl > maxLevel) maxLevel = lvl;
  }
  let orphanIdx = 0;
  for (const n of nodes) {
    if (!visited.has(n.id)) {
      levelMap.set(n.id, maxLevel + 1);
      laneMap.set(n.id, orphanIdx++);
    }
  }

  // Resolve same-(level, lane) collisions cleanly.
  const rows = new Map<number, WorkflowNodeItem[]>();
  for (const n of nodes) {
    const lvl = levelMap.get(n.id) ?? 0;
    const list = rows.get(lvl) ?? [];
    list.push(n);
    rows.set(lvl, list);
  }

  const X_SPACING = 360;
  const Y_SPACING = 220;
  const computedPos = new Map<string, WorkflowPosition>();

  for (const [lvl, rowNodes] of rows.entries()) {
    rowNodes.sort((a, b) => (laneMap.get(a.id) ?? 0) - (laneMap.get(b.id) ?? 0));
    const totalSpan = (rowNodes.length - 1) * X_SPACING;
    const startX = -totalSpan / 2;
    rowNodes.forEach((node, idx) => {
      const dims = getNodeDimensions(node);
      computedPos.set(node.id, {
        x: Math.round(startX + idx * X_SPACING - dims.width / 2 + 320),
        y: Math.round(48 + lvl * Y_SPACING),
      });
    });
  }

  return nodes.map((node) => {
    const keepPos =
      preserveExistingPositions &&
      node.position &&
      Number.isFinite(node.position.x) &&
      Number.isFinite(node.position.y);
    return {
      ...node,
      position: keepPos ? node.position : computedPos.get(node.id),
    };
  });
}

export function deriveNodeDependencies(
  nodes: WorkflowNodeItem[],
  edges: WorkflowEdgeItem[]
): WorkflowNodeItem[] {
  const titleById = new Map(nodes.map((n) => [n.id, n.title]));
  const incomingById = new Map<string, string[]>();
  for (const n of nodes) incomingById.set(n.id, []);

  for (const e of edges) {
    const srcTitle = titleById.get(e.source);
    if (srcTitle && incomingById.has(e.target)) {
      const list = incomingById.get(e.target)!;
      if (!list.includes(srcTitle)) list.push(srcTitle);
    }
  }
  return nodes.map((n) => ({
    ...n,
    dependencies: incomingById.get(n.id) ?? [],
  }));
}

/**
 * Merge newly regenerated workflow with existing manually edited / custom nodes
 * and user-added edges, preserving custom work without discarding fresh updates.
 */
export function mergeRegeneratedWorkflow(
  existing: WorkflowDefinition | undefined,
  regenerated: WorkflowDefinition
): WorkflowDefinition {
  if (!existing) {
    const laidOut = computeWorkflowLayout(regenerated.nodes, regenerated.edges, false);
    return {
      ...regenerated,
      nodes: deriveNodeDependencies(laidOut, regenerated.edges),
    };
  }

  const existingById = new Map(existing.nodes.map((n) => [n.id, n]));
  const mergedNodes: WorkflowNodeItem[] = regenerated.nodes.map((freshNode) => {
    const prev = existingById.get(freshNode.id);
    if (prev && prev.userEdited) {
      return {
        ...freshNode,
        title: prev.title,
        description: prev.description,
        status: prev.status,
        type: prev.type,
        requirement_refs: prev.requirement_refs,
        evidence_refs: prev.evidence_refs,
        position: prev.position,
        userEdited: true,
      };
    }
    return prev?.position ? { ...freshNode, position: prev.position } : freshNode;
  });

  const mergedIds = new Set(mergedNodes.map((n) => n.id));
  for (const oldNode of existing.nodes) {
    if ((oldNode.isCustom || oldNode.userEdited) && !mergedIds.has(oldNode.id)) {
      mergedNodes.push(oldNode);
      mergedIds.add(oldNode.id);
    }
  }

  const mergedEdges: WorkflowEdgeItem[] = [...regenerated.edges];
  const edgeKeys = new Set(
    mergedEdges.map((e) => `${e.source}->${e.target}:${e.label.toLowerCase()}`)
  );
  for (const oldEdge of existing.edges) {
    if (oldEdge.userEdited && mergedIds.has(oldEdge.source) && mergedIds.has(oldEdge.target)) {
      const key = `${oldEdge.source}->${oldEdge.target}:${oldEdge.label.toLowerCase()}`;
      if (!edgeKeys.has(key)) {
        mergedEdges.push(oldEdge);
        edgeKeys.add(key);
      }
    }
  }

  const laidOut = computeWorkflowLayout(mergedNodes, mergedEdges, true);
  return {
    ...regenerated,
    nodes: deriveNodeDependencies(laidOut, mergedEdges),
    edges: mergedEdges,
  };
}
