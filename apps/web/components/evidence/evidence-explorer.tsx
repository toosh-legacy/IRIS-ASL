"use client";

import { Graph as GraphIcon, ListBullets } from "@phosphor-icons/react";
import dynamic from "next/dynamic";
import { useCallback, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useMediaQuery } from "@/components/insights/use-api";
import { RequestError, api } from "@/lib/api";
import type { Evidence, Graph, GraphEdge, GraphNode, NodeKind } from "@/lib/types";
import { EvidenceDetail } from "./evidence-detail";
import { EvidenceList } from "./evidence-list";
import { formatClock } from "./format";
import { edgeSentence, dismissable, edgeSources, nodeSources } from "./graph-model";
import { Legend } from "./kind-mark";
import { SourceDrawer } from "./source-drawer";

const EvidenceFlow = dynamic(() => import("./evidence-flow").then((module) => module.EvidenceFlow), {
  ssr: false,
  loading: () => <p className="p-6 text-[0.9375rem] opacity-80">Drawing the graph</p>,
});

interface Selection {
  title: string;
  about: string | null;
  /** The therapist's own words, which may cite no line at all. */
  observation?: string | null;
  sources: Evidence[];
  edge: GraphEdge | null;
}

/** Graph and list over the same records, with one source panel for both. */
export function EvidenceExplorer({
  graph,
  tone = "light",
  onChanged,
  flowClassName = "h-[min(50rem,85svh)]",
}: {
  graph: Graph;
  tone?: "dark" | "light";
  /** A link was dismissed, so the caller should fetch the graph again. */
  onChanged: () => void;
  flowClassName?: string;
}) {
  const dark = tone === "dark";
  const wide = useMediaQuery("(min-width: 768px)");
  const [choice, setChoice] = useState<"graph" | "list" | null>(null);
  const view = choice ?? (wide ? "graph" : "list");
  const [selection, setSelection] = useState<Selection | null>(null);
  const [open, setOpen] = useState(false);
  const [dismissing, setDismissing] = useState<"idle" | "busy" | string>("idle");

  const [dismissed, setDismissed] = useState(false);
  const notice = useRef<HTMLParagraphElement>(null);

  const show = useCallback((next: Selection) => {
    setSelection(next);
    setDismissing("idle");
    setDismissed(false);
    setOpen(true);
  }, []);
  const openNode = useCallback(
    (node: GraphNode) =>
      show({
        title: node.kind === "clinician_observation" ? "Therapist observation" : "Source",
        about: null,
        observation: node.kind === "clinician_observation" ? node.label : null,
        sources: nodeSources(node, graph),
        edge: null,
      }),
    [graph, show],
  );
  const openEdge = useCallback(
    (edge: GraphEdge) =>
      show({ title: "Source", about: edgeSentence(edge, graph), sources: edgeSources(edge, graph), edge }),
    [graph, show],
  );
  // Every line can link to three others. Past a handful the arcs hide each other, so show one line's at a time.
  const linkedLines = useMemo(() => {
    const ids = new Set(
      graph.edges.filter((edge) => edge.kind === "related_topic").map((edge) => edge.source_utterance_ids[0]),
    );
    return Object.values(graph.evidence)
      .filter((line) => ids.has(line.utterance_id))
      .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at) || b.t_start_ms - a.t_start_ms);
  }, [graph]);
  const [focus, setFocus] = useState<string | null>(null);
  const focused = linkedLines.find((line) => line.utterance_id === focus) ?? linkedLines[0];
  const drawn = useMemo(
    () =>
      linkedLines.length > 1 && focused
        ? {
            ...graph,
            edges: graph.edges.filter(
              (edge) => edge.kind !== "related_topic" || edge.source_utterance_ids[0] === focused.utterance_id,
            ),
          }
        : graph,
    [graph, linkedLines, focused],
  );
  const kinds = useMemo(() => [...new Set(graph.nodes.map((node) => node.kind))] as NodeKind[], [graph]);
  const link = selection?.edge ? dismissable(selection.edge, graph) : null;

  async function dismiss() {
    if (!link) return;
    setDismissing("busy");
    try {
      await api(`/sessions/${link.from.session_id}/related/dismiss`, {
        body: { from_utterance_id: link.from.utterance_id, to_utterance_id: link.to.utterance_id },
      });
      setDismissed(true);
      setOpen(false);
      onChanged();
    } catch (cause) {
      setDismissing(cause instanceof RequestError ? cause.message : "The link was not dismissed. Try again.");
    }
  }

  const rule = dark ? "border-line" : "border-paper-line";
  const toggle = (value: "graph" | "list", label: string, Icon: typeof GraphIcon) => (
    <button
      type="button"
      aria-pressed={view === value}
      onClick={() => setChoice(value)}
      className={`inline-flex min-h-11 items-center gap-2 rounded-[7px] px-4 text-[0.9375rem] font-medium transition-[background-color,transform] duration-150 ease-out active:scale-[0.97] ${
        view === value ? (dark ? "bg-paper text-ink" : "bg-slate text-paper") : "hover:bg-current/8"
      }`}
    >
      <Icon aria-hidden size={18} />
      {label}
    </button>
  );

  return (
    <div data-tone={tone}>
      <div className="flex flex-col items-start justify-between gap-x-10 gap-y-4 pb-4 md:flex-row">
        {view === "graph" ? (
          <div className="md:pt-2.5">
            <Legend kinds={kinds} />
          </div>
        ) : (
          <p className="text-[0.9375rem] md:pt-2.5">The same records, in date order.</p>
        )}
        <div role="group" aria-label="View" className={`flex max-w-full shrink-0 flex-wrap rounded-control border ${rule}`}>
          {toggle("graph", "Graph view", GraphIcon)}
          {toggle("list", "List view", ListBullets)}
        </div>
      </div>
      {dismissed ? (
        <p ref={notice} tabIndex={-1} className="mb-4 text-[0.9375rem]">
          Link dismissed. Both quotes stay saved.
        </p>
      ) : null}
      {view === "graph" && linkedLines.length > 1 ? (
        <label className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.9375rem]">
          Show shared-topic links for
          <select
            value={focused?.utterance_id}
            onChange={(event) => setFocus(event.target.value)}
            className={`min-h-11 max-w-full min-w-0 flex-1 truncate rounded-control border px-3 sm:max-w-md ${
              dark ? "border-line-strong bg-slate text-paper" : "border-[#7d8f89] bg-white text-ink"
            }`}
          >
            {linkedLines.map((line) => (
              <option key={line.utterance_id} value={line.utterance_id}>
                {line.session_label}, {formatClock(line.t_start_ms)}: {line.text}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {view === "graph" ? (
        <div className={`${flowClassName} overflow-hidden rounded-panel border ${rule} ${dark ? "bg-slate" : ""}`}>
          <EvidenceFlow graph={drawn} tone={tone} onOpenNode={openNode} onOpenEdge={openEdge} />
        </div>
      ) : (
        <EvidenceList
          graph={graph}
          dark={dark}
          onOpen={(evidence) => show({ title: "Source", about: null, sources: [evidence], edge: null })}
          onOpenEdge={openEdge}
        />
      )}

      <SourceDrawer
        tone={tone}
        returnFocus={notice}
        title={selection?.title}
        open={open}
        onOpenChange={setOpen}
        evidence={selection?.sources[0] ?? null}
        intro={
          selection?.observation ? (
            <div className={selection.sources.length ? `mb-6 border-b pb-6 ${rule}` : ""}>
              <p className="text-lg leading-7 [overflow-wrap:anywhere]">{selection.observation}</p>
              <p className={`mt-2 text-sm ${dark ? "text-mist" : "text-ink-2"}`}>
                {selection.sources.length
                  ? "Written by the therapist about the line below."
                  : "Written by the therapist. It is not tied to a transcript line."}
              </p>
            </div>
          ) : null
        }
      >
        {selection && selection.sources.length > 1 ? (
          <section className={`mt-8 space-y-6 border-t pt-6 ${rule}`}>
            <h3 className="font-semibold">Also cited</h3>
            {selection.sources.slice(1).map((source) => (
              <EvidenceDetail key={source.utterance_id} evidence={source} dark={dark} />
            ))}
          </section>
        ) : null}
        {selection?.about ? (
          <section className={`mt-8 space-y-3 border-t pt-6 text-[0.9375rem] ${rule}`}>
            <h3 className="font-semibold">What this line in the graph means</h3>
            <p className={`[overflow-wrap:anywhere] ${dark ? "text-mist" : "text-ink-2"}`}>{selection.about}.</p>
            {link ? (
              <>
                <p className={dark ? "text-mist" : "text-ink-2"}>
                  The records share a topic. That says nothing about one leading to the other.
                </p>
                <Button onClick={dismiss} disabled={dismissing === "busy"}>
                  {dismissing === "busy" ? "Dismissing" : "Dismiss this link"}
                </Button>
                <p className={`text-sm ${dark ? "text-mist" : "text-ink-2"}`}>Both quotes stay saved.</p>
                {dismissing !== "idle" && dismissing !== "busy" ? <p role="alert">{dismissing}</p> : null}
              </>
            ) : null}
          </section>
        ) : null}
      </SourceDrawer>
    </div>
  );
}
