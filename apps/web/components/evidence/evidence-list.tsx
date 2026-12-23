import type { Evidence, Graph, GraphEdge } from "@/lib/types";
import { VerificationStatus, Quote } from "./evidence-detail";
import { KIND_LABEL, formatClock, formatDate, timeLabel } from "./format";
import { dismissable, edgeSources, groupBySession } from "./graph-model";

/** Everything the graph shows, as text in date order. */
export function EvidenceList({
  graph,
  dark = false,
  onOpen,
  onOpenEdge,
}: {
  graph: Graph;
  dark?: boolean;
  onOpen: (evidence: Evidence) => void;
  onOpenEdge: (edge: GraphEdge) => void;
}) {
  const soft = dark ? "text-mist" : "text-ink-2";
  const rule = dark ? "border-line" : "border-paper-line";
  const link = `min-h-11 text-left text-[0.9375rem] font-medium underline decoration-1 underline-offset-4 ${dark ? "text-mint" : "text-mint-deep"}`;
  return (
    <>
      <h2 className="sr-only">Evidence by session</h2>
      <ol className="space-y-10">
        {groupBySession(Object.values(graph.evidence)).map((session) => (
          <li key={session.id}>
            <h3 className="text-lg font-semibold">
              {session.label}
              <span className={`ml-3 text-[0.9375rem] font-normal ${soft}`}>{formatDate(session.occurred_at)}</span>
            </h3>
            <ul className={`mt-3 border-t ${rule}`}>
              {session.lines.map((line) => {
                const links = graph.edges.filter(
                  (edge) => edge.kind === "related_topic" && edge.source_utterance_ids.includes(line.utterance_id),
                );
                return (
                  <li
                    key={line.utterance_id}
                    className={`grid gap-x-10 gap-y-3 border-b py-5 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] ${rule}`}
                  >
                    <div className="space-y-2">
                      <p className="max-w-[60ch] text-lg leading-7 [overflow-wrap:anywhere]">
                        <Quote text={line.text} spans={line.items.map((item) => item.source_span)} dark={dark} />
                      </p>
                      <p className={`flex flex-wrap items-center gap-x-4 text-sm ${soft}`}>
                        <span className="tabular-nums">At {formatClock(line.t_start_ms)}</span>
                        <VerificationStatus record={line} dark={dark} />
                      </p>
                      <button type="button" className={link} onClick={() => onOpen(line)}>
                        Open source
                        <span className="sr-only">
                          {" "}
                          for {session.label} at {formatClock(line.t_start_ms)}
                        </span>
                      </button>
                    </div>
                    <div className="space-y-3 text-[0.9375rem]">
                      <dl className="space-y-1.5">
                        {line.topic ? (
                          <div className="grid grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)] [overflow-wrap:anywhere] gap-2">
                            <dt className={soft}>Topic</dt>
                            <dd>{line.topic}</dd>
                          </div>
                        ) : null}
                        {line.items.map((item) => (
                          <div key={item.id} className="grid grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)] [overflow-wrap:anywhere] gap-2">
                            <dt className={soft}>{KIND_LABEL[item.kind]}</dt>
                            <dd>
                              {item.value} <span className={soft}>({timeLabel(item.time_context)})</span>
                            </dd>
                          </div>
                        ))}
                      </dl>
                      <div className="flex flex-col items-start">
                        {links.map((edge) => {
                          const other = edgeSources(edge, graph).find((e) => e.utterance_id !== line.utterance_id);
                          return other ? (
                            <button key={edge.id} type="button" className={link} onClick={() => onOpenEdge(edge)}>
                              Shares a topic with {other.session_label} at {formatClock(other.t_start_ms)}
                              {dismissable(edge, graph) ? (
                                <span className="sr-only">. Review or dismiss this link</span>
                              ) : null}
                            </button>
                          ) : null;
                        })}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          </li>
        ))}
      </ol>
    </>
  );
}
