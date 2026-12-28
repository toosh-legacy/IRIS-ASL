import type { Transcript, UtteranceContext } from "@/lib/types";

export type ContextEntry = { status: string; context: UtteranceContext | null };

export const isComplete = (line: Transcript) => line.state === "settled" || line.state === "corrected";

/**
 * What the signer has talked about, in order, each with the moment it began. The last one is the
 * matter now. A line that was changed since it was read is passed over, so an old claim can't stay
 * on the screen.
 */
export function topics(transcripts: Transcript[], contexts: Record<string, ContextEntry>): { topic: string; since: number }[] {
  const found: { topic: string; since: number }[] = [];
  const lines = transcripts
    .filter((line) => line.speaker === "client" && isComplete(line))
    .sort((a, b) => a.t_start_ms - b.t_start_ms);
  for (const line of lines) {
    const context = contexts[line.utterance_id]?.context;
    if (!context?.topic || !context.items.every((item) => line.text.includes(item.source_span))) continue;
    if (context.topic !== found.at(-1)?.topic) found.push({ topic: context.topic, since: line.t_start_ms });
  }
  return found;
}
