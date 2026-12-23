import type { ContextItem, Transcript, UtteranceContext } from "@/lib/types";

export type ContextEntry = { status: string; context: UtteranceContext | null };

export interface Insight {
  /** The line the panel is describing. */
  line: Transcript | null;
  topic: string | null;
  items: ContextItem[];
  /** loading: nothing yet. updating: showing an older line, or a corrected line is being re-read. */
  status: "empty" | "loading" | "updating" | "ready" | "error";
  needsClarification: string | null;
}

export const isComplete = (line: Transcript) => line.state === "settled" || line.state === "corrected";

/** Items whose cited words are no longer in the line are dropped, so a correction can't leave old claims on screen. */
export function groundedItems(line: Transcript, context: UtteranceContext | null): ContextItem[] {
  return (context?.items ?? []).filter((item) => line.text.includes(item.source_span));
}

export function currentInsight(transcripts: Transcript[], contexts: Record<string, ContextEntry>): Insight {
  const lines = transcripts
    .filter((line) => line.speaker === "client" && isComplete(line))
    .sort((a, b) => b.t_start_ms - a.t_start_ms);
  const newest = lines[0];
  if (!newest) return { line: null, topic: null, items: [], status: "empty", needsClarification: null };

  const read = (line: Transcript): Insight | null => {
    const entry = contexts[line.utterance_id];
    if (entry?.status !== "ready" || !entry.context) return null;
    const items = groundedItems(line, entry.context);
    const outdated = items.length < entry.context.items.length;
    return {
      line,
      topic: outdated && !items.length ? null : entry.context.topic,
      items,
      status: outdated ? "updating" : "ready",
      needsClarification: entry.context.needs_clarification ? entry.context.clarification_reason : null,
    };
  };

  const latest = read(newest);
  if (latest) return latest;
  if (contexts[newest.utterance_id]?.status === "error") {
    return { line: newest, topic: null, items: [], status: "error", needsClarification: null };
  }
  for (const line of lines.slice(1)) {
    const earlier = read(line);
    if (earlier) return { ...earlier, status: "updating" };
  }
  return { line: newest, topic: null, items: [], status: "loading", needsClarification: null };
}

export interface StatedFeeling {
  line: Transcript;
  item: ContextItem;
}
/** The signer's own most recent stated feeling before the newest line, so it does not vanish with the next caption. */
export function earlierFeeling(
  transcripts: Transcript[],
  contexts: Record<string, ContextEntry>,
): StatedFeeling | null {
  const lines = transcripts
    .filter((line) => line.speaker === "client" && isComplete(line))
    .sort((a, b) => b.t_start_ms - a.t_start_ms);
  for (const line of lines.slice(1)) {
    const item = groundedItems(line, contexts[line.utterance_id]?.context ?? null).find(
      (candidate) =>
        candidate.kind === "reported_feeling" &&
        candidate.subject === "client" &&
        candidate.time_context !== "hypothetical",
    );
    if (item) return { line, item };
  }
  return null;
}
