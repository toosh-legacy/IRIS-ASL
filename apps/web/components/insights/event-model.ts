import type { StoryEvent, Transcript } from "@/lib/types";

/** An event with its place in the session. */
export interface Happened {
  id: string;
  title: string;
  /** What the person said they felt, in their words. */
  felt: string;
  /** The line the feeling was said in. */
  text: string;
  unsure: boolean;
  /** 1 pleasant, -1 unpleasant, 0 both or neither. */
  direction: number;
  from: number;
  to: number;
}

export const isComplete = (line: Transcript) => line.state === "settled" || line.state === "corrected";

/** Once someone has corrected a line, the doubt is gone. */
export const mayBeMisread = (line: Transcript) => line.unsure && line.state !== "corrected";

export function happenings(events: StoryEvent[], transcripts: Transcript[]): Happened[] {
  const lines = new Map(transcripts.map((line) => [line.utterance_id, line]));
  return events.flatMap((event) => {
    const line = lines.get(event.utterance_id);
    if (!line) return [];
    const sides = new Set(event.feelings.map((point) => point.direction));
    return [
      {
        id: event.utterance_id,
        title: [event.tag, event.title].filter(Boolean).join(": ") || "Not named",
        felt: event.feelings.map((point) => point.value).join(", "),
        text: line.text,
        unsure: mayBeMisread(line),
        direction: sides.size === 1 ? event.feelings[0].direction : 0,
        from: lines.get(event.from_utterance_id)?.t_start_ms ?? line.t_start_ms,
        to: line.t_end_ms,
      },
    ];
  });
}

const MINUTE = 60_000;
/** Minutes once around. A short call gets a small face, so that its events do not share one sliver. */
export const faceFor = (ms: number) => [5, 15, 30, 60, 90, 120].find((minutes) => ms <= minutes * MINUTE) ?? Math.ceil(ms / MINUTE / 60) * 60;

/** Moves places on one axis apart until each has `gap`, keeping their order and staying near where they were. */
export function spread(places: number[], gap: number, min: number, max: number): number[] {
  const found = [...places];
  for (let i = 0; i < found.length; i++) found[i] = Math.max(found[i], i ? found[i - 1] + gap : min);
  for (let i = found.length - 1; i >= 0; i--) found[i] = Math.min(found[i], i < found.length - 1 ? found[i + 1] - gap : max);
  return found;
}

interface Span {
  from: number;
  to: number;
}
/** Where an event sits on the clock, as parts of once around. A short one still gets an arc wide enough to see. */
export function turnsOf(event: Span, span: Span, face: number, least = 0.02) {
  const turn = (at: number) => (at - span.from) / (face * MINUTE);
  const middle = (turn(event.from) + turn(event.to)) / 2;
  const half = Math.max(turn(event.to) - turn(event.from), least) / 2;
  return { middle, from: Math.max(0, middle - half), to: Math.min(0.9999, middle + half) };
}
