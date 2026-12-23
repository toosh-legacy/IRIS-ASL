import type { ContextItem, Evidence } from "@/lib/types";

/** Copied from the fictional seed in fixtures/seed.json. No real person said any of this. */
const item = (
  id: string,
  kind: ContextItem["kind"],
  value: string,
  source_span: string,
  time_context: ContextItem["time_context"] = "past",
): ContextItem => ({
  id,
  kind,
  value,
  source_span,
  time_context,
  subject: "client",
  origin: "fixture",
  verification: "confirmed",
});

const line = (n: number, date: string, clock: number, text: string, items: ContextItem[]): Evidence => ({
  utterance_id: `example-${n}`,
  session_id: `example-session-${n}`,
  session_label: `Session ${n}`,
  occurred_at: date,
  t_start_ms: clock,
  speaker: "client",
  text,
  revision: 1,
  topic: "Workplace communication",
  verification: "confirmed",
  corrected: false,
  source_clip_available: false,
  items,
});

export const EARLIER: Evidence[] = [
  line(
    1,
    "2026-11-11T10:00:00Z",
    312_000,
    "I was worried before the team meeting because I didn't know how I would participate.",
    [
      item("e1", "situation", "Team meeting", "before the team meeting"),
      item("e2", "reported_feeling", "Worried", "I was worried"),
    ],
  ),
  line(
    2,
    "2026-11-25T10:00:00Z",
    505_000,
    "I felt excluded when I could not see the materials and the interpreter at the same time.",
    [
      item(
        "e3",
        "situation",
        "Materials and interpreter not visible together",
        "I could not see the materials and the interpreter at the same time",
      ),
      item("e4", "reported_feeling", "Excluded", "I felt excluded"),
    ],
  ),
  line(3, "2026-12-09T10:00:00Z", 228_000, "I stopped attending the meetings for a while.", [
    item("e5", "reported_action", "Stopped attending meetings", "I stopped attending the meetings"),
  ]),
];
export const CURRENT = {
  text: "Today I felt relieved because a colleague shared the slides ahead of time.",
  span: "I felt relieved",
};
