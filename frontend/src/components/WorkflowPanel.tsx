import { useCallback, useEffect, useId, useMemo, useState } from "react";
import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  AlertCircle,
  Download,
  FileCode2,
  FileJson,
  FileText,
  Image as ImageIcon,
  Link2,
  Loader2,
  Maximize2,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
  Unlink,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type {
  WorkflowCategoryAvailability,
  WorkflowCategoryId,
  WorkflowDefinition,
  WorkflowEdgeBranch,
  WorkflowEdgeItem,
  WorkflowNodeItem,
  WorkflowNodeStatus,
  WorkflowNodeType,
} from "../types/workflow";
import { computeWorkflowLayout, deriveNodeDependencies } from "../utils/workflowLayout";
import {
  exportWorkflowJson,
  exportWorkflowPdf,
  exportWorkflowPng,
  exportWorkflowSvg,
} from "../utils/workflowExport";
import { WORKFLOW_NODE_TYPES, type BriefFlowNode } from "./WorkflowNodes";

interface WorkflowPanelProps {
  workflows: WorkflowDefinition[];
  categories: WorkflowCategoryAvailability[];
  activeCategory: WorkflowCategoryId;
  onSelectCategory: (category: WorkflowCategoryId) => void;
  onUpdateWorkflow: (updated: WorkflowDefinition) => void;
  onSaveWorkflows: () => void;
  onRegenerateWorkflows: () => void;
  onRunFallbackWorkflows: () => void;
  onNotify: (message: string) => void;
  onSelectEvidenceQuote?: (quote: string) => void;
  isGenerating: boolean;
  errorMessage: string | null;
  engine: "gemini" | "fallback" | null;
  hasUnsavedChanges: boolean;
  savedAt: string | null;
}

function toFlowNodes(workflow: WorkflowDefinition): BriefFlowNode[] {
  const positioned = computeWorkflowLayout(workflow.nodes, workflow.edges, true);
  return positioned.map((node) => ({
    id: node.id,
    type: node.type,
    position: node.position ?? { x: 80, y: 80 },
    data: { ...node },
  }));
}

function edgeColorForBranch(branch: WorkflowEdgeBranch): string {
  if (branch === "yes") return "var(--color-confirmed-ink)";
  if (branch === "no") return "var(--color-unclear-ink)";
  return "var(--royal-indigo)";
}

function toFlowEdges(workflow: WorkflowDefinition): Edge[] {
  return workflow.edges.map((edge) => {
    const color = edgeColorForBranch(edge.branch);
    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      sourceHandle:
        edge.branch === "yes"
          ? "yes"
          : edge.branch === "no"
            ? "no"
            : undefined,
      label: edge.label || undefined,
      type: "smoothstep",
      animated: false,
      markerEnd: {
        type: MarkerType.ArrowClosed,
        color,
        width: 18,
        height: 18,
      },
      style: {
        stroke: color,
        strokeWidth: 2,
      },
      labelStyle: {
        fill: "var(--dark-text)",
        fontSize: 11,
        fontWeight: 600,
      },
      labelBgStyle: {
        fill: "var(--pure-white)",
        fillOpacity: 0.94,
        stroke: color,
        strokeWidth: 1,
      },
      labelBgPadding: [6, 3] as [number, number],
      labelBgBorderRadius: 6,
      data: { branch: edge.branch, userEdited: edge.userEdited },
    };
  });
}

function fromFlowGraph(
  base: WorkflowDefinition,
  flowNodes: BriefFlowNode[],
  flowEdges: Edge[]
): WorkflowDefinition {
  const nextNodesRaw: WorkflowNodeItem[] = flowNodes.map((fn) => ({
    ...fn.data,
    id: fn.id,
    type: (fn.type as WorkflowNodeType) || fn.data.type,
    position: { x: Math.round(fn.position.x), y: Math.round(fn.position.y) },
  }));

  const nextEdges: WorkflowEdgeItem[] = flowEdges.map((fe) => {
    const labelStr = typeof fe.label === "string" ? fe.label : "";
    const branch =
      (fe.data?.branch as WorkflowEdgeBranch | undefined) ??
      (labelStr.toLowerCase().startsWith("yes")
        ? "yes"
        : labelStr.toLowerCase().startsWith("no")
          ? "no"
          : "default");
    return {
      id: fe.id,
      source: fe.source,
      target: fe.target,
      label: labelStr,
      branch,
      userEdited: Boolean(fe.data?.userEdited),
    };
  });

  const withDeps = deriveNodeDependencies(nextNodesRaw, nextEdges);
  const nodeMap = new Map(withDeps.map((n) => [n.id, n]));

  const decision_branches = withDeps
    .filter((n) => n.type === "decision")
    .map((dn) => {
      const outs = nextEdges.filter((e) => e.source === dn.id);
      const yesE = outs.find(
        (e) => e.branch === "yes" || e.label.toLowerCase().startsWith("yes")
      );
      const noE = outs.find(
        (e) => e.branch === "no" || e.label.toLowerCase().startsWith("no")
      );
      return {
        node_id: dn.id,
        question: dn.title,
        yes_label:
          yesE?.label ||
          (yesE && nodeMap.get(yesE.target)
            ? `Yes: ${nodeMap.get(yesE.target)!.title}`
            : "Yes"),
        no_label:
          noE?.label ||
          (noE && nodeMap.get(noE.target)
            ? `No: ${nodeMap.get(noE.target)!.title}`
            : "No"),
      };
    });

  return {
    ...base,
    nodes: withDeps,
    edges: nextEdges,
    decision_branches,
  };
}

interface InnerWorkflowCanvasProps {
  workflow: WorkflowDefinition;
  onUpdateWorkflow: (updated: WorkflowDefinition) => void;
  onSaveWorkflows: () => void;
  onRegenerateWorkflows: () => void;
  onNotify: (message: string) => void;
  onSelectEvidenceQuote?: (quote: string) => void;
  isGenerating: boolean;
  engine: "gemini" | "fallback" | null;
  hasUnsavedChanges: boolean;
  savedAt: string | null;
}

function InnerWorkflowCanvas({
  workflow,
  onUpdateWorkflow,
  onSaveWorkflows,
  onRegenerateWorkflows,
  onNotify,
  onSelectEvidenceQuote,
  isGenerating,
  engine,
  hasUnsavedChanges,
  savedAt,
}: InnerWorkflowCanvasProps) {
  const { zoomIn, zoomOut, fitView } = useReactFlow();
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [newNodeType, setNewNodeType] = useState<WorkflowNodeType>("process");
  const [connectTargetId, setConnectTargetId] = useState<string>("");
  const [connectLabel, setConnectLabel] = useState<string>("");
  const [connectBranch, setConnectBranch] = useState<WorkflowEdgeBranch>("default");
  const [isExporting, setIsExporting] = useState(false);

  const idPrefix = useId();
  const titleInputId = `${idPrefix}-node-title`;
  const descInputId = `${idPrefix}-node-desc`;
  const typeSelectId = `${idPrefix}-node-type`;
  const statusSelectId = `${idPrefix}-node-status`;
  const addTypeSelectId = `${idPrefix}-add-node-type`;
  const connectTargetSelectId = `${idPrefix}-connect-target`;
  const connectBranchSelectId = `${idPrefix}-connect-branch`;
  const connectLabelInputId = `${idPrefix}-connect-label`;
  const edgeLabelInputId = `${idPrefix}-edge-label`;
  const edgeBranchSelectId = `${idPrefix}-edge-branch`;

  const [localNodes, setLocalNodes, onLocalNodesChange] = useNodesState<BriefFlowNode>(
    toFlowNodes(workflow)
  );
  const [localEdges, setLocalEdges, onLocalEdgesChange] = useEdgesState<Edge>(
    toFlowEdges(workflow)
  );

  useEffect(() => {
    setLocalNodes(
      toFlowNodes(workflow).map((fn) => ({
        ...fn,
        selected: fn.id === selectedNodeId,
      }))
    );
    setLocalEdges(
      toFlowEdges(workflow).map((fe) => ({
        ...fe,
        selected: fe.id === selectedEdgeId,
      }))
    );
  }, [workflow, selectedNodeId, selectedEdgeId, setLocalNodes, setLocalEdges]);

  useEffect(() => {
    setSelectedNodeId((prev) =>
      prev && workflow.nodes.some((n) => n.id === prev) ? prev : null
    );
    setSelectedEdgeId((prev) =>
      prev && workflow.edges.some((e) => e.id === prev) ? prev : null
    );
    window.setTimeout(() => {
      void fitView({ padding: 0.16, duration: 150 });
    }, 60);
  }, [workflow.category, fitView]);

  const selectedNode = useMemo(
    () => workflow.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [workflow.nodes, selectedNodeId]
  );
  const selectedEdge = useMemo(
    () => workflow.edges.find((e) => e.id === selectedEdgeId) ?? null,
    [workflow.edges, selectedEdgeId]
  );

  const commitGraph = useCallback(
    (nextNodes: BriefFlowNode[], nextEdges: Edge[]) => {
      onUpdateWorkflow(fromFlowGraph(workflow, nextNodes, nextEdges));
    },
    [onUpdateWorkflow, workflow]
  );

  const handleNodeDragStop = useCallback(
    (_evt: unknown, draggedNode: BriefFlowNode) => {
      const updated = localNodes.map((n) =>
        n.id === draggedNode.id
          ? {
              ...n,
              position: draggedNode.position,
              data: { ...n.data, userEdited: true },
            }
          : n
      );
      commitGraph(updated, localEdges);
    },
    [commitGraph, localEdges, localNodes]
  );

  const handleNodesDelete = useCallback(
    (deletedNodes: BriefFlowNode[]) => {
      const removedIds = new Set(deletedNodes.map((n) => n.id));
      const remainingNodes = localNodes.filter((n) => !removedIds.has(n.id));
      const remainingEdges = localEdges.filter(
        (e) => !removedIds.has(e.source) && !removedIds.has(e.target)
      );
      if (selectedNodeId && removedIds.has(selectedNodeId)) {
        setSelectedNodeId(null);
      }
      commitGraph(remainingNodes, remainingEdges);
    },
    [commitGraph, localEdges, localNodes, selectedNodeId]
  );

  const handleEdgesDelete = useCallback(
    (deletedEdges: Edge[]) => {
      const removedIds = new Set(deletedEdges.map((e) => e.id));
      const remainingEdges = localEdges.filter((e) => !removedIds.has(e.id));
      if (selectedEdgeId && removedIds.has(selectedEdgeId)) {
        setSelectedEdgeId(null);
      }
      commitGraph(localNodes, remainingEdges);
    },
    [commitGraph, localEdges, localNodes, selectedEdgeId]
  );

  const handleConnect = useCallback(
    (conn: Connection) => {
      if (!conn.source || !conn.target || conn.source === conn.target) return;
      const srcNode = workflow.nodes.find((n) => n.id === conn.source);
      let branch: WorkflowEdgeBranch = "default";
      let label = "";
      if (srcNode?.type === "decision") {
        if (conn.sourceHandle === "no") {
          branch = "no";
          label = "No";
        } else {
          branch = "yes";
          label = "Yes";
        }
      }
      const newEdge: WorkflowEdgeItem = {
        id: `${workflow.category}-e-${Date.now().toString(36)}`,
        source: conn.source,
        target: conn.target,
        label,
        branch,
        userEdited: true,
      };
      const nextEdges = [...workflow.edges, newEdge];
      const withDeps = deriveNodeDependencies(workflow.nodes, nextEdges);
      onUpdateWorkflow({
        ...workflow,
        nodes: withDeps,
        edges: nextEdges,
      });
      onNotify("Connected workflow nodes");
    },
    [onNotify, onUpdateWorkflow, workflow]
  );

  const handleResetView = () => {
    const resetNodes = computeWorkflowLayout(workflow.nodes, workflow.edges, false);
    onUpdateWorkflow({ ...workflow, nodes: resetNodes });
    window.setTimeout(() => {
      void fitView({ padding: 0.2, duration: 180 });
    }, 120);
    onNotify("Workflow layout reset");
  };

  const handleAddNode = () => {
    const count = workflow.nodes.length + 1;
    const anchor = selectedNode?.position ?? {
      x: 240,
      y: Math.max(80, workflow.nodes.length * 140),
    };
    const newId = `custom-${Date.now().toString(36)}-${count}`;
    const defaultTitle =
      newNodeType === "decision"
        ? `Decision Gate ${count}?`
        : newNodeType === "start"
          ? `Start Step ${count}`
          : newNodeType === "end"
            ? `Outcome ${count}`
            : `Process Step ${count}`;

    const created: WorkflowNodeItem = {
      id: newId,
      type: newNodeType,
      title: defaultTitle,
      description: "Custom workflow step added in editor.",
      status: "custom",
      requirement_refs: [],
      evidence_refs: [],
      dependencies: selectedNode ? [selectedNode.title] : [],
      position: { x: anchor.x + 280, y: anchor.y + 40 },
      userEdited: true,
      isCustom: true,
    };

    const nextNodes = [...workflow.nodes, created];
    const nextEdges = selectedNode
      ? [
          ...workflow.edges,
          {
            id: `${workflow.category}-e-${Date.now().toString(36)}`,
            source: selectedNode.id,
            target: newId,
            label: selectedNode.type === "decision" ? "Yes" : "",
            branch: (selectedNode.type === "decision" ? "yes" : "default") as WorkflowEdgeBranch,
            userEdited: true,
          },
        ]
      : workflow.edges;

    onUpdateWorkflow({
      ...workflow,
      nodes: deriveNodeDependencies(nextNodes, nextEdges),
      edges: nextEdges,
    });
    setSelectedNodeId(newId);
    setSelectedEdgeId(null);
    onNotify(`Added ${defaultTitle}`);
  };

  const handleEditSelectedNode = (patch: Partial<WorkflowNodeItem>) => {
    if (!selectedNode) return;
    const nextNodes = workflow.nodes.map((n) =>
      n.id === selectedNode.id ? { ...n, ...patch, userEdited: true } : n
    );
    onUpdateWorkflow({
      ...workflow,
      nodes: deriveNodeDependencies(nextNodes, workflow.edges),
    });
  };

  const handleDeleteSelectedNode = () => {
    if (!selectedNode) return;
    const nextNodes = workflow.nodes.filter((n) => n.id !== selectedNode.id);
    const nextEdges = workflow.edges.filter(
      (e) => e.source !== selectedNode.id && e.target !== selectedNode.id
    );
    onUpdateWorkflow({
      ...workflow,
      nodes: deriveNodeDependencies(nextNodes, nextEdges),
      edges: nextEdges,
    });
    setSelectedNodeId(null);
    onNotify("Removed node from workflow");
  };

  const handleManualConnect = () => {
    if (!selectedNode || !connectTargetId || connectTargetId === selectedNode.id) return;
    const label =
      connectLabel.trim() ||
      (connectBranch === "yes" ? "Yes" : connectBranch === "no" ? "No" : "");
    const edge: WorkflowEdgeItem = {
      id: `${workflow.category}-e-${Date.now().toString(36)}`,
      source: selectedNode.id,
      target: connectTargetId,
      label,
      branch: connectBranch,
      userEdited: true,
    };
    const nextEdges = [...workflow.edges, edge];
    onUpdateWorkflow({
      ...workflow,
      nodes: deriveNodeDependencies(workflow.nodes, nextEdges),
      edges: nextEdges,
    });
    setConnectTargetId("");
    setConnectLabel("");
    setConnectBranch("default");
    onNotify("Connection added");
  };

  const handleRemoveEdge = (edgeId: string) => {
    const nextEdges = workflow.edges.filter((e) => e.id !== edgeId);
    onUpdateWorkflow({
      ...workflow,
      nodes: deriveNodeDependencies(workflow.nodes, nextEdges),
      edges: nextEdges,
    });
    if (selectedEdgeId === edgeId) setSelectedEdgeId(null);
    onNotify("Connection removed");
  };

  const handleUpdateEdge = (edgeId: string, patch: Partial<WorkflowEdgeItem>) => {
    const nextEdges = workflow.edges.map((e) =>
      e.id === edgeId ? { ...e, ...patch, userEdited: true } : e
    );
    onUpdateWorkflow({
      ...workflow,
      nodes: deriveNodeDependencies(workflow.nodes, nextEdges),
      edges: nextEdges,
    });
  };

  const runExport = async (kind: "svg" | "png" | "pdf" | "json") => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const positionedWorkflow: WorkflowDefinition = {
        ...workflow,
        nodes: computeWorkflowLayout(workflow.nodes, workflow.edges, true),
      };
      if (kind === "svg") {
        exportWorkflowSvg(positionedWorkflow);
        onNotify("Exported workflow as SVG");
      } else if (kind === "json") {
        exportWorkflowJson(positionedWorkflow);
        onNotify("Exported workflow as JSON");
      } else if (kind === "png") {
        await exportWorkflowPng(positionedWorkflow);
        onNotify("Exported workflow as PNG");
      } else {
        await exportWorkflowPdf(positionedWorkflow);
        onNotify("Exported workflow as PDF");
      }
    } catch {
      onNotify(`Unable to export workflow as ${kind.toUpperCase()}`);
    } finally {
      setIsExporting(false);
    }
  };

  const outgoingFromSelected = useMemo(
    () => (selectedNode ? workflow.edges.filter((e) => e.source === selectedNode.id) : []),
    [selectedNode, workflow.edges]
  );

  const connectTargets = useMemo(
    () => (selectedNode ? workflow.nodes.filter((n) => n.id !== selectedNode.id) : []),
    [selectedNode, workflow.nodes]
  );

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 br-row-divider">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold" style={{ color: "var(--color-ink)" }}>
              {workflow.title}
            </h3>
            {engine && (
              <span className="br-tag br-tag-pending">
                {engine === "gemini" ? "Structured AI Graph" : "Offline Graph"}
              </span>
            )}
            <span
              className={`br-tag ${hasUnsavedChanges ? "br-tag-unclear" : "br-tag-confirmed"}`}
            >
              {hasUnsavedChanges
                ? "Unsaved edits"
                : savedAt
                  ? "Saved"
                  : "Synced"}
            </span>
          </div>
          <p className="text-xs mt-1" style={{ color: "var(--color-ink-muted)" }}>
            {workflow.description}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="br-btn br-btn-secondary text-xs"
            onClick={() => void zoomIn({ duration: 150 })}
            aria-label="Zoom in workflow"
          >
            <ZoomIn size={14} strokeWidth={1.5} aria-hidden="true" />
            <span>Zoom in</span>
          </button>
          <button
            type="button"
            className="br-btn br-btn-secondary text-xs"
            onClick={() => void zoomOut({ duration: 150 })}
            aria-label="Zoom out workflow"
          >
            <ZoomOut size={14} strokeWidth={1.5} aria-hidden="true" />
            <span>Zoom out</span>
          </button>
          <button
            type="button"
            className="br-btn br-btn-secondary text-xs"
            onClick={() => void fitView({ padding: 0.16, duration: 150 })}
          >
            <Maximize2 size={14} strokeWidth={1.5} aria-hidden="true" />
            <span>Fit</span>
          </button>
          <button
            type="button"
            className="br-btn br-btn-secondary text-xs"
            onClick={handleResetView}
          >
            <RotateCcw size={14} strokeWidth={1.5} aria-hidden="true" />
            <span>Reset view</span>
          </button>
        </div>
      </div>

      {/* Authoring & Export Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={addTypeSelectId} className="visually-hidden">
            New node shape
          </label>
          <select
            id={addTypeSelectId}
            value={newNodeType}
            onChange={(e) => setNewNodeType(e.target.value as WorkflowNodeType)}
            className="br-field text-xs py-1.5 px-2.5 w-auto"
          >
            <option value="process">Process step</option>
            <option value="decision">Decision branch</option>
            <option value="start">Start milestone</option>
            <option value="end">End outcome</option>
          </select>
          <button type="button" className="br-btn br-btn-secondary text-xs" onClick={handleAddNode}>
            <Plus size={14} strokeWidth={1.5} aria-hidden="true" />
            <span>Add node</span>
          </button>
          <button
            type="button"
            className="br-btn br-btn-secondary text-xs"
            disabled={isGenerating}
            onClick={onRegenerateWorkflows}
          >
            <RefreshCw size={14} strokeWidth={1.5} aria-hidden="true" />
            <span>Regenerate</span>
          </button>
          <button
            type="button"
            className="br-btn br-btn-primary text-xs"
            onClick={onSaveWorkflows}
          >
            <Save size={14} strokeWidth={1.5} aria-hidden="true" />
            <span>Save workflow</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1.5" aria-label="Workflow export formats">
          <span className="inline-flex items-center gap-1 text-xs mr-1" style={{ color: "var(--color-ink-muted)" }}>
            <Download size={13} strokeWidth={1.5} aria-hidden="true" />
            <span>Export:</span>
          </span>
          <button
            type="button"
            disabled={isExporting}
            className="br-btn br-btn-secondary text-xs"
            onClick={() => void runExport("png")}
          >
            <ImageIcon size={13} strokeWidth={1.5} aria-hidden="true" />
            <span>PNG</span>
          </button>
          <button
            type="button"
            disabled={isExporting}
            className="br-btn br-btn-secondary text-xs"
            onClick={() => void runExport("svg")}
          >
            <FileCode2 size={13} strokeWidth={1.5} aria-hidden="true" />
            <span>SVG</span>
          </button>
          <button
            type="button"
            disabled={isExporting}
            className="br-btn br-btn-secondary text-xs"
            onClick={() => void runExport("pdf")}
          >
            <FileText size={13} strokeWidth={1.5} aria-hidden="true" />
            <span>PDF</span>
          </button>
          <button
            type="button"
            disabled={isExporting}
            className="br-btn br-btn-secondary text-xs"
            onClick={() => void runExport("json")}
          >
            <FileJson size={13} strokeWidth={1.5} aria-hidden="true" />
            <span>JSON</span>
          </button>
        </div>
      </div>

      {/* Canvas + Inspector Grid */}
      <div className="br-wf-grid">
        <div
          className="br-wf-canvas-shell"
          role="region"
          aria-label={`${workflow.title} interactive canvas`}
        >
          <ReactFlow
            className="light"
            nodes={localNodes}
            edges={localEdges}
            nodeTypes={WORKFLOW_NODE_TYPES}
            onNodesChange={onLocalNodesChange}
            onEdgesChange={onLocalEdgesChange}
            onNodeDragStop={handleNodeDragStop}
            onNodesDelete={handleNodesDelete}
            onEdgesDelete={handleEdgesDelete}
            onConnect={handleConnect}
            onNodeClick={(_evt, node) => {
              setSelectedNodeId(node.id);
              setSelectedEdgeId(null);
            }}
            onEdgeClick={(_evt, edge) => {
              setSelectedEdgeId(edge.id);
              setSelectedNodeId(null);
            }}
            onPaneClick={() => {
              setSelectedNodeId(null);
              setSelectedEdgeId(null);
            }}
            fitView
            nodesFocusable
            edgesFocusable
            deleteKeyCode={["Backspace", "Delete"]}
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={20} size={1.25} color="var(--color-border-strong)" />
            <Controls showInteractive={false} />
            <MiniMap
              className="hidden md:block"
              style={{ width: 128, height: 84 }}
              nodeStrokeColor="var(--royal-indigo)"
              nodeColor="var(--lavender)"
              maskColor="var(--color-minimap-mask)"
            />
          </ReactFlow>
        </div>

        {/* Details & Editor Sidebar */}
        <aside className="br-wf-inspector p-4 space-y-4" aria-label="Workflow node details">
          {selectedNode ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 br-row-divider">
                <h4 className="text-sm font-semibold" style={{ color: "var(--color-ink)" }}>
                  Node Details
                </h4>
                <button
                  type="button"
                  className="br-btn br-btn-danger-ghost text-xs"
                  onClick={handleDeleteSelectedNode}
                >
                  <Trash2 size={14} strokeWidth={1.5} aria-hidden="true" />
                  <span>Remove</span>
                </button>
              </div>

              <div>
                <label
                  htmlFor={titleInputId}
                  className="block text-xs font-medium mb-1"
                  style={{ color: "var(--color-ink-secondary)" }}
                >
                  Node title
                </label>
                <input
                  id={titleInputId}
                  type="text"
                  value={selectedNode.title}
                  onChange={(e) => handleEditSelectedNode({ title: e.target.value })}
                  className="br-field text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor={descInputId}
                  className="block text-xs font-medium mb-1"
                  style={{ color: "var(--color-ink-secondary)" }}
                >
                  Description
                </label>
                <textarea
                  id={descInputId}
                  rows={3}
                  value={selectedNode.description}
                  onChange={(e) => handleEditSelectedNode({ description: e.target.value })}
                  className="br-field text-sm resize-y"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    htmlFor={typeSelectId}
                    className="block text-xs font-medium mb-1"
                    style={{ color: "var(--color-ink-secondary)" }}
                  >
                    Shape
                  </label>
                  <select
                    id={typeSelectId}
                    value={selectedNode.type}
                    onChange={(e) =>
                      handleEditSelectedNode({ type: e.target.value as WorkflowNodeType })
                    }
                    className="br-field text-xs"
                  >
                    <option value="start">Start</option>
                    <option value="process">Process</option>
                    <option value="decision">Decision</option>
                    <option value="end">End</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor={statusSelectId}
                    className="block text-xs font-medium mb-1"
                    style={{ color: "var(--color-ink-secondary)" }}
                  >
                    Status
                  </label>
                  <select
                    id={statusSelectId}
                    value={selectedNode.status}
                    onChange={(e) =>
                      handleEditSelectedNode({ status: e.target.value as WorkflowNodeStatus })
                    }
                    className="br-field text-xs"
                  >
                    <option value="confirmed">Confirmed (Client Provided)</option>
                    <option value="unclear">Unclear</option>
                    <option value="missing">Missing</option>
                    <option value="assumed">Assumed (AI Suggested)</option>
                    <option value="pending">Pending confirmation</option>
                    <option value="custom">Edited</option>
                  </select>
                </div>
              </div>

              {selectedNode.dependencies.length > 0 && (
                <div className="pt-2 br-row-divider">
                  <p className="text-xs font-medium mb-1" style={{ color: "var(--color-ink-secondary)" }}>
                    Dependencies ({selectedNode.dependencies.length})
                  </p>
                  <ul className="space-y-1 text-xs" style={{ color: "var(--color-ink-muted)" }}>
                    {selectedNode.dependencies.map((dep) => (
                      <li key={dep}>{dep}</li>
                    ))}
                  </ul>
                </div>
              )}

              {(selectedNode.requirement_refs.length > 0 ||
                selectedNode.evidence_refs.length > 0) && (
                <div className="pt-2 br-row-divider space-y-2">
                  {selectedNode.requirement_refs.length > 0 && (
                    <p className="text-xs" style={{ color: "var(--color-ink-secondary)" }}>
                      Requirement refs: {selectedNode.requirement_refs.join(", ")}
                    </p>
                  )}
                  {selectedNode.evidence_refs.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-xs font-medium" style={{ color: "var(--color-ink-secondary)" }}>
                        Evidence quotations
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {selectedNode.evidence_refs.map((quote) => (
                          <button
                            key={quote}
                            type="button"
                            onClick={() => onSelectEvidenceQuote?.(quote)}
                            className="br-evidence-btn text-xs"
                          >
                            “{quote}”
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Outgoing Connections */}
              <div className="pt-2 br-row-divider space-y-2">
                <p className="text-xs font-medium" style={{ color: "var(--color-ink-secondary)" }}>
                  Outgoing connections ({outgoingFromSelected.length})
                </p>
                {outgoingFromSelected.length > 0 && (
                  <ul className="space-y-1.5">
                    {outgoingFromSelected.map((edge) => {
                      const targetTitle =
                        workflow.nodes.find((n) => n.id === edge.target)?.title ?? edge.target;
                      return (
                        <li
                          key={edge.id}
                          className="flex items-center justify-between gap-2 text-xs py-1 br-row-divider"
                        >
                          <span className="min-w-0 truncate" style={{ color: "var(--color-ink)" }}>
                            To: {targetTitle}
                            {edge.label ? ` (${edge.label})` : ""}
                          </span>
                          <button
                            type="button"
                            className="br-btn br-btn-ghost text-xs px-2 py-1"
                            onClick={() => handleRemoveEdge(edge.id)}
                            aria-label={`Disconnect ${targetTitle}`}
                          >
                            <Unlink size={13} strokeWidth={1.5} aria-hidden="true" />
                            <span>Disconnect</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}

                {connectTargets.length > 0 && (
                  <div className="pt-2 space-y-2">
                    <label
                      htmlFor={connectTargetSelectId}
                      className="block text-xs font-medium"
                      style={{ color: "var(--color-ink-secondary)" }}
                    >
                      Connect to step
                    </label>
                    <select
                      id={connectTargetSelectId}
                      value={connectTargetId}
                      onChange={(e) => setConnectTargetId(e.target.value)}
                      className="br-field text-xs"
                    >
                      <option value="">Choose target node…</option>
                      {connectTargets.map((n) => (
                        <option key={n.id} value={n.id}>
                          {n.title}
                        </option>
                      ))}
                    </select>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label
                          htmlFor={connectBranchSelectId}
                          className="visually-hidden"
                        >
                          Branch type
                        </label>
                        <select
                          id={connectBranchSelectId}
                          value={connectBranch}
                          onChange={(e) =>
                            setConnectBranch(e.target.value as WorkflowEdgeBranch)
                          }
                          className="br-field text-xs"
                        >
                          <option value="default">Standard path</option>
                          <option value="yes">Yes branch</option>
                          <option value="no">No branch</option>
                        </select>
                      </div>
                      <div>
                        <label
                          htmlFor={connectLabelInputId}
                          className="visually-hidden"
                        >
                          Connector label
                        </label>
                        <input
                          id={connectLabelInputId}
                          type="text"
                          value={connectLabel}
                          onChange={(e) => setConnectLabel(e.target.value)}
                          placeholder="Label (e.g. Yes)"
                          className="br-field text-xs"
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={!connectTargetId}
                      className="br-btn br-btn-secondary text-xs w-full"
                      onClick={handleManualConnect}
                    >
                      <Link2 size={14} strokeWidth={1.5} aria-hidden="true" />
                      <span>Connect nodes</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : selectedEdge ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 br-row-divider">
                <h4 className="text-sm font-semibold" style={{ color: "var(--color-ink)" }}>
                  Connector Details
                </h4>
                <button
                  type="button"
                  className="br-btn br-btn-danger-ghost text-xs"
                  onClick={() => handleRemoveEdge(selectedEdge.id)}
                >
                  <Unlink size={14} strokeWidth={1.5} aria-hidden="true" />
                  <span>Disconnect</span>
                </button>
              </div>
              <div>
                <label
                  htmlFor={edgeLabelInputId}
                  className="block text-xs font-medium mb-1"
                  style={{ color: "var(--color-ink-secondary)" }}
                >
                  Connector label
                </label>
                <input
                  id={edgeLabelInputId}
                  type="text"
                  value={selectedEdge.label}
                  onChange={(e) =>
                    handleUpdateEdge(selectedEdge.id, { label: e.target.value })
                  }
                  className="br-field text-sm"
                />
              </div>
              <div>
                <label
                  htmlFor={edgeBranchSelectId}
                  className="block text-xs font-medium mb-1"
                  style={{ color: "var(--color-ink-secondary)" }}
                >
                  Decision path type
                </label>
                <select
                  id={edgeBranchSelectId}
                  value={selectedEdge.branch}
                  onChange={(e) =>
                    handleUpdateEdge(selectedEdge.id, {
                      branch: e.target.value as WorkflowEdgeBranch,
                    })
                  }
                  className="br-field text-xs"
                >
                  <option value="default">Standard transition</option>
                  <option value="yes">Yes branch</option>
                  <option value="no">No branch</option>
                </select>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <h4 className="text-sm font-semibold pb-2 br-row-divider" style={{ color: "var(--color-ink)" }}>
                Node & Decision Index
              </h4>
              <p className="text-xs" style={{ color: "var(--color-ink-muted)" }}>
                Click any node or arrow on the workflow canvas to inspect references, edit text, or update connections.
              </p>

              {workflow.decision_branches.length > 0 && (
                <div className="pt-2 br-row-divider space-y-2">
                  <p className="text-xs font-semibold" style={{ color: "var(--color-ink)" }}>
                    Decision branches ({workflow.decision_branches.length})
                  </p>
                  <ul className="space-y-2">
                    {workflow.decision_branches.map((db) => (
                      <li key={db.node_id} className="text-xs space-y-0.5">
                        <button
                          type="button"
                          onClick={() => setSelectedNodeId(db.node_id)}
                          className="text-left font-medium underline"
                          style={{ color: "var(--royal-indigo)" }}
                        >
                          {db.question}
                        </button>
                        <p style={{ color: "var(--color-confirmed-ink)" }}>{db.yes_label}</p>
                        <p style={{ color: "var(--color-unclear-ink)" }}>{db.no_label}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="pt-2 br-row-divider space-y-1.5">
                <p className="text-xs font-semibold" style={{ color: "var(--color-ink)" }}>
                  All nodes ({workflow.nodes.length})
                </p>
                <ul className="space-y-1">
                  {workflow.nodes.map((node) => (
                    <li key={node.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedNodeId(node.id)}
                        className="w-full text-left text-xs py-1.5 px-2 rounded br-wf-index-btn"
                      >
                        <span className="font-medium block truncate">{node.title}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

export function WorkflowPanel({
  workflows,
  categories,
  activeCategory,
  onSelectCategory,
  onUpdateWorkflow,
  onSaveWorkflows,
  onRegenerateWorkflows,
  onRunFallbackWorkflows,
  onNotify,
  onSelectEvidenceQuote,
  isGenerating,
  errorMessage,
  engine,
  hasUnsavedChanges,
  savedAt,
}: WorkflowPanelProps) {
  const [showSkippedDetails, setShowSkippedDetails] = useState(false);

  const supportedCategories = useMemo(
    () => categories.filter((c) => c.supported),
    [categories]
  );
  const skippedCategories = useMemo(
    () => categories.filter((c) => !c.supported),
    [categories]
  );

  const activeWorkflow = useMemo(
    () =>
      workflows.find((w) => w.category === activeCategory) ??
      workflows[0] ??
      null,
    [activeCategory, workflows]
  );

  return (
    <section
      className="br-panel p-5 md:p-6 space-y-4"
      aria-labelledby="workflow-section-heading"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2
            id="workflow-section-heading"
            className="text-lg font-semibold"
            style={{ color: "var(--color-ink)" }}
          >
            Workflow visualization
          </h2>
          <p className="text-sm mt-0.5" style={{ color: "var(--color-ink-muted)" }}>
            Interactive process and decision maps generated directly from your verified analysis.
          </p>
        </div>

        {skippedCategories.length > 0 && (
          <button
            type="button"
            className="br-btn br-btn-ghost text-xs"
            aria-expanded={showSkippedDetails}
            onClick={() => setShowSkippedDetails((v) => !v)}
          >
            {showSkippedDetails
              ? "Hide skipped views"
              : `${skippedCategories.length} unsupported view(s) omitted`}
          </button>
        )}
      </div>

      {showSkippedDetails && skippedCategories.length > 0 && (
        <div className="pt-3 br-row-divider space-y-1.5 text-xs" style={{ color: "var(--color-ink-secondary)" }}>
          <p className="font-semibold" style={{ color: "var(--color-ink)" }}>
            Omitted workflow views (insufficient project evidence):
          </p>
          <ul className="space-y-1">
            {skippedCategories.map((cat) => (
              <li key={cat.category}>
                <span className="font-medium" style={{ color: "var(--color-ink)" }}>
                  {cat.label}:
                </span>{" "}
                {cat.reason}
              </li>
            ))}
          </ul>
        </div>
      )}

      {isGenerating && workflows.length === 0 && (
        <div className="py-12 flex flex-col items-center justify-center gap-3 text-center">
          <Loader2
            size={24}
            strokeWidth={1.75}
            className="animate-spin"
            style={{ color: "var(--royal-indigo)" }}
            aria-hidden="true"
          />
          <p className="text-sm font-medium" style={{ color: "var(--color-ink)" }}>
            Generating grounded workflow views from existing analysis…
          </p>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="rounded-md p-4 text-sm space-y-3"
          style={{
            backgroundColor: "var(--color-missing-bg)",
            color: "var(--color-missing-ink)",
            border: "1px solid var(--color-missing-border)",
          }}
        >
          <div className="flex items-start gap-2">
            <AlertCircle size={18} strokeWidth={1.5} className="shrink-0 mt-0.5" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
          <div className="flex flex-wrap gap-2 pl-6">
            <button
              type="button"
              disabled={isGenerating}
              className="br-btn br-btn-secondary text-xs whitespace-nowrap"
              onClick={onRegenerateWorkflows}
            >
              Retry Generation
            </button>
            <button
              type="button"
              disabled={isGenerating}
              className="br-btn br-btn-secondary text-xs"
              onClick={onRunFallbackWorkflows}
            >
              Build Offline Workflow
            </button>
          </div>
        </div>
      )}

      {supportedCategories.length > 0 && activeWorkflow && (
        <>
          <div
            role="tablist"
            aria-label="Workflow categories"
            className="br-wf-tablist"
          >
            {supportedCategories.map((cat) => {
              const selected = cat.category === activeWorkflow.category;
              return (
                <button
                  key={cat.category}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={(e) => {
                    onSelectCategory(cat.category);
                    e.currentTarget.scrollIntoView({
                      block: "nearest",
                      inline: "nearest",
                    });
                  }}
                  className="br-wf-tab"
                >
                  {cat.label}
                </button>
              );
            })}
          </div>

          <ReactFlowProvider>
            <InnerWorkflowCanvas
              workflow={activeWorkflow}
              onUpdateWorkflow={onUpdateWorkflow}
              onSaveWorkflows={onSaveWorkflows}
              onRegenerateWorkflows={onRegenerateWorkflows}
              onNotify={onNotify}
              onSelectEvidenceQuote={onSelectEvidenceQuote}
              isGenerating={isGenerating}
              engine={engine}
              hasUnsavedChanges={hasUnsavedChanges}
              savedAt={savedAt}
            />
          </ReactFlowProvider>
        </>
      )}
    </section>
  );
}
