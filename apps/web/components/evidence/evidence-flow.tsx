"use client";

import {
  type Edge,
  EdgeLabelRenderer,
  type EdgeProps,
  Controls,
  Handle,
  type Node,
  type NodeProps,
  Position,
  ReactFlow,
  type ReactFlowInstance,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useMemo, useRef } from "react";
import type { Graph, GraphEdge, GraphNode } from "@/lib/types";
import { NODE_LABEL, formatDate } from "./format";
import { type PlacedEdge, edgeSentence, layoutGraph, shapePath } from "./graph-model";
import { KIND_ICON } from "./kind-mark";
import "./evidence.css";

type EvidenceNode = Node<{ node: GraphNode; width: number; height: number; onOpen: () => void }, "evidence">;
type EvidenceEdge = Edge<{ placed: PlacedEdge; tone: "dark" | "light" }, "evidence">;

function EvidenceNodeView({ data }: NodeProps<EvidenceNode>) {
  const { node, width, height } = data;
  const Icon = KIND_ICON[node.kind];
  const quote = node.kind === "utterance";
  const session = node.kind === "session";
  return (
    <>
      <Handle type="target" position={Position.Top} isConnectable={false} />
      <button
        type="button"
        data-kind={node.kind}
        onClick={data.onOpen}
        style={{ width, height }}
        className="evidence-kind evidence-node nopan relative block text-left text-[var(--node-text)]"
      >
        <svg aria-hidden className="absolute inset-0 size-full overflow-visible">
          <path
            className="evidence-shape"
            d={shapePath(node.kind, width, height)}
            fill="var(--node-fill)"
            stroke="var(--node-line)"
            strokeWidth={1.5}
            strokeDasharray={node.status === "candidate" ? "5 4" : undefined}
          />
        </svg>
        <span
          className={`relative flex h-full flex-col ${quote ? "gap-1.5 px-3.5 py-2.5" : "justify-center px-6"} ${node.kind === "topic" ? "items-center text-center" : ""}`}
        >
          <span className="flex items-center gap-1.5 text-[0.8125rem] leading-4 text-[var(--node-soft)]">
            <Icon aria-hidden size={14} />
            {session && node.occurred_at ? formatDate(node.occurred_at) : NODE_LABEL[node.kind]}
            {node.status === "candidate" ? ", candidate" : ""}
          </span>
          <span
            className={`text-[0.9375rem] [overflow-wrap:anywhere] ${quote ? "line-clamp-4 leading-[1.3125rem]" : "line-clamp-2 leading-5 font-semibold"}`}
          >
            {quote ? `\u201C${node.label}\u201D` : node.label}
          </span>
        </span>
      </button>
      <Handle type="source" position={Position.Bottom} isConnectable={false} />
    </>
  );
}

function EvidenceEdgeView({ data }: EdgeProps<EvidenceEdge>) {
  if (!data) return null;
  const { edge, path, label } = data.placed;
  return (
    <>
      <path d={path} fill="none" stroke="transparent" strokeWidth={22} />
      <path
        d={path}
        className={`evidence-edge ${edge.kind === "related_topic" ? "evidence-edge-related" : ""} ${edge.status === "candidate" ? "evidence-edge-candidate" : ""}`}
      />
      {label ? (
        <EdgeLabelRenderer>
          <span
            aria-hidden
            style={{ transform: `translate(-50%, -50%) translate(${label.x}px, ${label.y}px)` }}
            className={`pointer-events-none absolute px-1.5 text-[0.8125rem] leading-5 whitespace-nowrap ${data.tone === "dark" ? "bg-slate text-mist" : "bg-paper text-ink-2"}`}
          >
            {label.text}
          </span>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
}

const READABLE = 0.78;
const nodeTypes = { evidence: EvidenceNodeView };
const edgeTypes = { evidence: EvidenceEdgeView };

export function EvidenceFlow({
  graph,
  tone = "light",
  onOpenNode,
  onOpenEdge,
}: {
  graph: Graph;
  tone?: "dark" | "light";
  onOpenNode: (node: GraphNode) => void;
  onOpenEdge: (edge: GraphEdge) => void;
}) {
  const frame = useRef<HTMLDivElement>(null);
  const { nodes, edges, size } = useMemo(() => {
    const layout = layoutGraph(graph);
    return {
      size: { width: layout.width, height: layout.height },
      nodes: layout.nodes.map(({ node, x, y, width, height }): EvidenceNode => ({
        id: node.id,
        type: "evidence",
        position: { x, y },
        width,
        height,
        // The wrapper is inert; the button inside is the control.
        style: { pointerEvents: "all" },
        data: { node, width, height, onOpen: () => onOpenNode(node) },
      })),
      edges: layout.edges.map((placed): EvidenceEdge => {
        const open = () => onOpenEdge(placed.edge);
        return {
          id: placed.edge.id,
          source: placed.edge.source,
          target: placed.edge.target,
          type: "evidence",
          ariaRole: "button",
          ariaLabel: `${edgeSentence(placed.edge, graph)}. Open source`,
          data: { placed, tone },
          domAttributes: {
            onKeyDown: (event) => {
              if (event.key !== "Enter" && event.key !== " ") return;
              event.preventDefault();
              open();
            },
          },
        };
      }),
    };
  }, [graph, tone, onOpenNode, onOpenEdge]);

  /** Fits when the text stays readable. A longer history starts at its newest end instead of shrinking. */
  const start = (flow: ReactFlowInstance<EvidenceNode, EvidenceEdge>) => {
    const { clientWidth, clientHeight } = frame.current ?? { clientWidth: 0, clientHeight: 0 };
    const zoom = Math.max(READABLE, Math.min(1, (clientWidth - 72) / size.width, (clientHeight - 108) / size.height));
    const room = clientWidth - size.width * zoom;
    void flow.setViewport({ x: room >= 72 ? room / 2 : room - 36, y: 40, zoom });
  };

  return (
    <div ref={frame} className="size-full">
      <ReactFlow<EvidenceNode, EvidenceEdge>
        // A new set of records gets a fresh fit; reopening a source must not move the view.
        key={nodes.map((node) => node.id).join()}
        className="evidence-flow"
        data-tone={tone}
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onEdgeClick={(_, edge) => edge.data && onOpenEdge(edge.data.placed.edge)}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        edgesFocusable
        elementsSelectable={false}
        deleteKeyCode={null}
        zoomOnScroll={false}
        preventScrolling={false}
        onInit={start}
        minZoom={0.3}
        maxZoom={1.6}
      >
        <Controls
          orientation="horizontal"
          position="bottom-left"
          showInteractive={false}
          aria-label="Graph zoom controls"
        />
      </ReactFlow>
    </div>
  );
}
