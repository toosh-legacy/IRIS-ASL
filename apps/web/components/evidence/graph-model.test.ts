import { describe, expect, it } from "vitest";
import type { Evidence, Graph, GraphEdge, GraphNode, NodeKind } from "@/lib/types";
import { feelingHeading, markSpans } from "./format";
import { dismissable, edgeSentence, layoutGraph } from "./graph-model";
import { summaryProblem } from "./summary-editor";

const day = (n: number) => `2026-0${n}-01T10:00:00Z`;
const node = (id: string, kind: NodeKind, session: number, cites: string[]): GraphNode => ({
  id,
  kind,
  label: id,
  session_id: `s${session}`,
  occurred_at: day(session),
  source_utterance_ids: cites,
  status: "confirmed",
});
const edge = (source: string, target: string, kind: GraphEdge["kind"], cites: string[]): GraphEdge => ({
  id: `${source}-${target}`,
  source,
  target,
  kind,
  source_utterance_ids: cites,
  origin: "evidence",
  status: "confirmed",
  revision: 1,
});
const line = (id: string, session: number): Evidence => ({
  utterance_id: id,
  session_id: `s${session}`,
  session_label: `Session ${session}`,
  occurred_at: day(session),
  t_start_ms: Number(id.slice(1)) * 1000,
  speaker: "client",
  text: id,
  revision: 1,
  topic: "Work",
  verification: "confirmed",
  corrected: false,
  source_clip_available: false,
  items: [],
});

function sample(): Graph {
  const nodes: GraphNode[] = [node("topic", "topic", 1, ["u1"])];
  const edges: GraphEdge[] = [];
  const evidence: Graph["evidence"] = {};
  let count = 0;
  for (const session of [1, 2, 3]) {
    nodes.push(node(`s${session}`, "session", session, []));
    for (let i = 0; i < session; i++) {
      const id = `u${++count}`;
      evidence[id] = line(id, session);
      nodes.push(node(`q${id}`, "utterance", session, [id]));
      nodes.push(node(`f${id}`, "reported_feeling", session, [id]), node(`x${id}`, "experience", session, [id]));
      edges.push(
        edge(`q${id}`, `s${session}`, "mentioned_in", [id]),
        edge(`q${id}`, "topic", "has_topic", [id]),
        edge(`q${id}`, `f${id}`, "reports_feeling", [id]),
        edge(`q${id}`, `x${id}`, "describes_experience", [id]),
      );
    }
  }
  edges.push(edge("qu2", "qu1", "related_topic", ["u2", "u1"]));
  return { nodes, edges, evidence };
}

describe("layoutGraph", () => {
  it("places every node and edge with no two nodes overlapping", () => {
    const graph = sample();
    const { nodes, edges } = layoutGraph(graph);
    expect(nodes).toHaveLength(graph.nodes.length);
    expect(edges).toHaveLength(graph.edges.length);
    for (const [i, a] of nodes.entries()) {
      for (const b of nodes.slice(i + 1)) {
        const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
        expect(apart, `${a.node.id} and ${b.node.id}`).toBe(true);
      }
    }
  });

  it("gives the same layout whatever order the server lists records in, with sessions by date", () => {
    const graph = sample();
    const positions = (value: Graph) =>
      Object.fromEntries(layoutGraph(value).nodes.map(({ node: { id }, x, y }) => [id, [x, y]]));
    const first = positions(graph);
    expect(positions({ ...graph, nodes: [...graph.nodes].reverse() })).toEqual(first);
    expect(first.s1[0]).toBeLessThan(first.s2[0]);
    expect(first.s2[0]).toBeLessThan(first.s3[0]);
  });

  it("ignores an edge whose node is gone", () => {
    const graph = sample();
    graph.edges.push(edge("qu1", "missing", "has_topic", ["u1"]));
    expect(layoutGraph(graph).edges).toHaveLength(graph.edges.length - 1);
  });
});

it("lets only a link between two cited quotes be dismissed", () => {
  const graph = sample();
  expect(dismissable(graph.edges[0], graph)).toBeNull();
  const link = dismissable(graph.edges.at(-1)!, graph);
  expect([link?.from.utterance_id, link?.to.utterance_id]).toEqual(["u2", "u1"]);
});

it("does not say the signer said a therapist's observation", () => {
  const graph = sample();
  expect(edgeSentence({ ...graph.edges[0], origin: "clinician" }, graph)).toContain("was written about");
});

it("marks only words that are really in the quote", () => {
  expect(markSpans("I felt relieved today", ["felt relieved", "angry"])).toEqual([
    { text: "I ", marked: false },
    { text: "felt relieved", marked: true },
    { text: " today", marked: false },
  ]);
});

it("never words a past feeling as a present one", () => {
  expect(feelingHeading("past")).toBe("Reported past feeling");
});

it("stops a summary line that is empty or has lost its source", () => {
  const item = { id: "a", text: "Said so.", source_utterance_ids: ["u1"], origin: "evidence" as const };
  expect(summaryProblem([item])).toBeNull();
  expect(summaryProblem([{ ...item, text: "  " }])).toMatch(/empty/);
  expect(summaryProblem([{ ...item, source_utterance_ids: [] }])).toMatch(/source/);
  expect(summaryProblem([{ ...item, origin: "clinician", source_utterance_ids: [] }])).toBeNull();
});
