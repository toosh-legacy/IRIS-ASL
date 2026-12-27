import type { Transcript, UtteranceContext } from "@/lib/types";

export type ContextEntry = { status: string; context: UtteranceContext | null };

export const isComplete = (line: Transcript) => line.state === "settled" || line.state === "corrected";

/**
 * What the signer is talking about: the topic of their newest line that has one. A line that was
 * changed since it was read is passed over, so an old claim can't stay on the screen.
 */
export function currentTopic(transcripts: Transcript[], contexts: Record<string, ContextEntry>): string | null {
  const newest = transcripts
    .filter((line) => line.speaker === "client" && isComplete(line))
    .sort((a, b) => b.t_start_ms - a.t_start_ms);
  for (const line of newest) {
    const context = contexts[line.utterance_id]?.context;
    if (context?.topic && context.items.every((item) => line.text.includes(item.source_span))) return context.topic;
  }
  return null;
}
