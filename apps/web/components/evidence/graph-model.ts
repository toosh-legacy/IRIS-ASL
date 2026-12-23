import type { Evidence, Graph, GraphEdge, GraphNode, NodeKind } from "@/lib/types";
import { EDGE_LABEL, NODE_LABEL } from "./format";

/**
 * Deterministic layout. Each quoted line owns one column, in date order, so the reading order is
 * always: session on top, exact words, the topic in the centre, then what the words report.
 * Facets hang off a lane beside their column, so no line runs behind a node.
 */
export const COLUMN = 236;
const PITCH = 300;
const LANE = 22;
const SESSION_H = 64;
const QUOTE_Y = 196;
const QUOTE_H = 128;
const TOPIC_H = 60;
const FACET_H = 66;

export interface PlacedNode {
  node: GraphNode;
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface PlacedEdge {
  edge: GraphEdge;
  path: string;
  label: { x: number; y: number; text: string } | null;
}
export interface GraphLayout {
  nodes: PlacedNode[];
  edges: PlacedEdge[];
  width: number;
  height: number;
}

const FACETS: NodeKind[] = [
  "experience",
  "reported_feeling",
  "reported_thought",
  "reported_action",
  "reported_sensation",
  "patient_goal",
  "clinician_observation",
];

function byTime(evidence: Graph["evidence"]) {
  const key = (node: GraphNode): [string, number] => {
    const source = evidence[node.source_utterance_ids[0] ?? ""];
    return [node.occurred_at ?? source?.occurred_at ?? "", source?.t_start_ms ?? 0];
  };
  return (a: GraphNode, b: GraphNode) => {
    const [dateA, clockA] = key(a);
    const [dateB, clockB] = key(b);
    return dateA.localeCompare(dateB) || clockA - clockB || a.id.localeCompare(b.id);
  };
}

export function layoutGraph(graph: Graph): GraphLayout {
  const order = byTime(graph.evidence);
  const of = (kind: NodeKind) => graph.nodes.filter((node) => node.kind === kind).sort(order);
  const placed = new Map<string, PlacedNode>();
  const place = (node: GraphNode, x: number, y: number, width: number, height: number) =>
    placed.set(node.id, { node, x, y, width, height });

  // Columns: every quote gets one, grouped by session; a session with no quote still gets one.
  const quotes = of("utterance");
  const sessions = of("session");
  const columnOf = new Map<string, number>();
  const loose = new Set(quotes);
  let columns = 0;
  for (const session of sessions) {
    const own = quotes.filter((quote) => quote.session_id === (session.session_id ?? session.id));
    const first = columns;
    for (const quote of own) {
      columnOf.set(quote.id, columns++);
      loose.delete(quote);
    }
    if (!own.length) columns++;
    place(session, ((first + columns - 1) / 2) * PITCH, 0, COLUMN, SESSION_H);
  }
  for (const quote of loose) columnOf.set(quote.id, columns++);
  for (const quote of quotes) place(quote, columnOf.get(quote.id)! * PITCH, QUOTE_Y, COLUMN, QUOTE_H);
  columns = Math.max(columns, 1);
  const centre = ((columns - 1) / 2) * PITCH;

  const columnsNear = (id: string) =>
    graph.edges
      .flatMap((edge) => {
        const other = edge.source === id ? edge.target : edge.target === id ? edge.source : null;
        const column = other === null ? undefined : columnOf.get(other);
        return column === undefined ? [] : [column];
      })
      .sort((a, b) => a - b);

  // One topic sits in the true centre; several each take the column nearest their quotes.
  const topics = of("topic");
  const topicY = QUOTE_Y + QUOTE_H + 96;
  const rows: Set<number>[] = [];
  for (const topic of topics) {
    if (topics.length === 1) {
      place(topic, centre, topicY, COLUMN, TOPIC_H);
      break;
    }
    const near = columnsNear(topic.id);
    const column = near.length ? near[Math.floor((near.length - 1) / 2)] : 0;
    let row = rows.findIndex((taken) => !taken.has(column));
    if (row < 0) row = rows.push(new Set()) - 1;
    rows[row].add(column);
    place(topic, column * PITCH, topicY + row * (TOPIC_H + 40), COLUMN, TOPIC_H);
  }

  // Facets stack below the first quote that reports them.
  const facetY = topicY + Math.max(rows.length, 1) * (TOPIC_H + 40) + 16;
  const stack = new Array<number>(columns).fill(0);
  for (const kind of FACETS) {
    for (const facet of of(kind)) {
      const home = sessions.find((session) => session.session_id === facet.session_id);
      const column = columnsNear(facet.id)[0] ?? (home ? Math.round(placed.get(home.id)!.x / PITCH) : 0);
      place(facet, column * PITCH, facetY + stack[column]++ * (FACET_H + 16), COLUMN, FACET_H);
    }
  }

  // Lanes face outward, which keeps the space around a centred topic clear.
  const laneSide = (x: number): -1 | 1 => (x > centre ? 1 : -1);
  const edges = graph.edges.flatMap((edge): PlacedEdge[] => {
    const source = placed.get(edge.source);
    const target = placed.get(edge.target);
    return source && target ? [{ edge, ...route(edge, source, target, laneSide, facetY) }] : [];
  });
  const nodes = [...placed.values()];
  return {
    nodes,
    edges,
    width: Math.max(0, ...nodes.map((node) => node.x + node.width)),
    height: Math.max(0, ...nodes.map((node) => node.y + node.height)),
  };
}

function route(
  edge: GraphEdge,
  source: PlacedNode,
  target: PlacedNode,
  laneSide: (x: number) => -1 | 1,
  facetY: number,
): Pick<PlacedEdge, "path" | "label"> {
  const text = EDGE_LABEL[edge.kind];
  const middle = (node: PlacedNode) => node.x + node.width / 2;

  if (source.y === target.y) {
    const [left, right] = source.x <= target.x ? [source, target] : [target, source];
    if (source.y === 0) {
      const y = source.height / 2;
      const from = left.x + left.width;
      return { path: `M ${from} ${y} H ${right.x}`, label: { x: (from + right.x) / 2, y: -12, text } };
    }
    const span = Math.max(1, Math.round((right.x - left.x) / PITCH));
    // Longer arcs land nearer the middle and rise higher, so arcs into one quote nest without crossing.
    const reach = Math.min(span, 3);
    const x1 = middle(left) + 96 - reach * 24;
    const x2 = middle(right) - 96 + reach * 24;
    const lift = 28 + reach * 34;
    return {
      path: `M ${x1} ${left.y} C ${x1} ${left.y - lift} ${x2} ${left.y - lift} ${x2} ${left.y}`,
      label: { x: (x1 + x2) / 2, y: left.y - lift * 0.75, text },
    };
  }

  const [upper, lower] = source.y < target.y ? [source, target] : [target, source];
  if (lower.y >= facetY) {
    const edgeX = (node: PlacedNode, side: number) => (side < 0 ? node.x : node.x + node.width);
    const side = laneSide(upper.x);
    const ownSide = laneSide(lower.x);
    const lane = edgeX(upper, side) + side * LANE;
    const ownLane = edgeX(lower, ownSide) + ownSide * LANE;
    const y1 = upper.y + upper.height / 2;
    const y2 = lower.y + lower.height / 2;
    const across = lane === ownLane ? "" : `V ${facetY - 16} H ${ownLane} `;
    return { path: `M ${edgeX(upper, side)} ${y1} H ${lane} ${across}V ${y2} H ${edgeX(lower, ownSide)}`, label: null };
  }

  const x1 = middle(upper);
  const y1 = upper.y + upper.height;
  // Lines into a shared node land side by side along its top instead of on one point.
  const x2 = middle(lower) + Math.max(-72, Math.min(72, (x1 - middle(lower)) / 8));
  const y2 = lower.y;
  const bend = (y2 - y1) / 2;
  return {
    path: x1 === x2 ? `M ${x1} ${y1} V ${y2}` : `M ${x1} ${y1} C ${x1} ${y1 + bend} ${x2} ${y2 - bend} ${x2} ${y2}`,
    label: edge.kind === "mentioned_in" ? null : { x: (x1 + x2) / 2, y: (y1 + y2) / 2, text },
  };
}

/** Outline of a node. Each kind has its own silhouette so colour is never the only cue. */
export function shapePath(kind: NodeKind, w: number, h: number): string {
  const c = Math.min(14, h / 3);
  const r = h / 2;
  switch (kind) {
    case "session":
      return `M0 0H${w}V${h}H0Z`;
    case "utterance":
      return `M${c} 0H${w - c}Q${w} 0 ${w} ${c}V${h - c}Q${w} ${h} ${w - c} ${h}H${c}Q0 ${h} 0 ${h - c}V${c}Q0 0 ${c} 0Z`;
    case "topic":
      return `M${r} 0H${w - r}A${r} ${r} 0 0 1 ${w - r} ${h}H${r}A${r} ${r} 0 0 1 ${r} 0Z`;
    case "reported_feeling":
      return `M${c} 0H${w - c}L${w} ${r}L${w - c} ${h}H${c}L0 ${r}Z`;
    case "reported_action":
      return `M0 0H${w - c}L${w} ${r}L${w - c} ${h}H0L${c / 2} ${r}Z`;
    case "reported_thought":
      return `M${c} 0H${w - c}L${w} ${c}V${h - c}L${w - c} ${h}H${c}L0 ${h - c}V${c}Z`;
    case "reported_sensation":
      return `M${c} 0H${w - c}L${w} ${h}H0Z`;
    case "patient_goal":
      return `M0 0H${w}L${w - c} ${r}L${w} ${h}H0Z`;
    case "clinician_observation":
      return `M0 0H${w - c}L${w} ${c}V${h}H0Z`;
    default:
      return `M${c} 0H${w}L${w - c} ${h}H0Z`;
  }
}

const cited = (ids: string[], graph: Graph): Evidence[] => ids.flatMap((id) => graph.evidence[id] ?? []);
export const nodeSources = (node: GraphNode, graph: Graph) => cited(node.source_utterance_ids, graph);
export const edgeSources = (edge: GraphEdge, graph: Graph) => cited(edge.source_utterance_ids, graph);

/** Full sentence for assistive tech and for the source panel. */
export function edgeSentence(edge: GraphEdge, graph: Graph): string {
  const name = (id: string) => {
    const node = graph.nodes.find((item) => item.id === id);
    return node ? `${NODE_LABEL[node.kind]} "${node.label}"` : "a removed record";
  };
  // The API links a therapist's observation to its line with the same kind the signer's words use.
  const verb = edge.origin === "clinician" ? "was written about" : EDGE_LABEL[edge.kind];
  return `${name(edge.source)} ${verb} ${name(edge.target)}`;
}

/** Only a link between two quotes can be dismissed: the words themselves belong to the signer. */
export function dismissable(edge: GraphEdge, graph: Graph): { from: Evidence; to: Evidence } | null {
  if (edge.kind !== "related_topic") return null;
  const sources = edgeSources(edge, graph);
  return sources.length === 2 ? { from: sources[0], to: sources[1] } : null;
}

export interface SessionGroup {
  id: string;
  label: string;
  occurred_at: string;
  lines: Evidence[];
}
export function groupBySession(evidence: Evidence[]): SessionGroup[] {
  const groups = new Map<string, SessionGroup>();
  for (const line of evidence) {
    const group = groups.get(line.session_id) ?? {
      id: line.session_id,
      label: line.session_label,
      occurred_at: line.occurred_at,
      lines: [],
    };
    group.lines.push(line);
    groups.set(line.session_id, group);
  }
  for (const group of groups.values()) group.lines.sort((a, b) => a.t_start_ms - b.t_start_ms);
  return [...groups.values()].sort((a, b) => a.occurred_at.localeCompare(b.occurred_at));
}
