import { expect, it } from "vitest";
import type { Evidence, Meeting, PatientRecord } from "@/lib/types";
import { connect, feelingRows, monthWeeks, nextMeeting } from "./model";

const meeting = (id: string, extra: Partial<Meeting> = {}) =>
  ({ id, session_id: `s-${id}`, status: "ended", joinable: false, ...extra }) as Meeting;
const line = (session: string, topic: string | null, ...feelings: [string, string?, string?][]) =>
  ({
    session_id: session,
    topic,
    speaker: "client",
    items: feelings.map(([value, subject = "client", time_context = "past"]) => ({
      kind: "reported_feeling",
      value,
      subject,
      time_context,
    })),
  }) as Evidence;

it("lays a month out in whole weeks starting on Sunday", () => {
  const weeks = monthWeeks(2026, 1);
  expect(weeks).toHaveLength(4);
  expect([weeks[0][0]?.getDate(), weeks[3][6]?.getDate()]).toEqual([1, 28]);
  expect(monthWeeks(2026, 7).every((week) => week.length === 7)).toBe(true);
});

it("puts a room that is open ahead of the next plan", () => {
  const later = meeting("later", { status: "upcoming" });
  const open = meeting("open", { status: "open", joinable: true });
  expect(nextMeeting([meeting("old"), later, open])?.id).toBe("open");
  expect(nextMeeting([meeting("old"), later])?.id).toBe("later");
  expect(nextMeeting([meeting("old")])).toBeNull();
});

it("counts a feeling once per line and leaves out other people and hypotheticals", () => {
  const evidence = [
    line("s-a", "Work", ["Worried"], ["Worried"]),
    line("s-b", "Work", ["Worried"], ["Angry", "other"], ["Sad", "client", "hypothetical"]),
    line("elsewhere", "Work", ["Worried"]),
  ];
  const rows = feelingRows([meeting("a"), meeting("b")], evidence);
  expect(rows.map((row) => [row.value, row.total, row.cells.map((cell) => cell.length)])).toEqual([
    ["Worried", 2, [1, 1]],
  ]);
});

it("links records to feelings only through a topic they share", () => {
  const records = [
    { id: "r1", topics: ["Family"] },
    { id: "r2", topics: [] },
  ] as unknown as PatientRecord[];
  const links = connect(records, [line("s", "Family", ["Lonely"]), line("s", "Family", ["Lonely"]), line("s", null, ["Sad"])]);
  expect(links.notes.map((r) => r.id)).toEqual(["r1"]);
  expect(links.topicFeeling).toEqual([{ topic: "Family", feeling: "Lonely", count: 2 }]);
  expect(links.feelings).toEqual(["Lonely"]);
});

it("keeps the newest records and the feelings said most when there are too many to draw", () => {
  const records = ["new", "untagged", "older", "oldest"].map((id) => ({
    id,
    topics: id === "untagged" ? [] : ["Family"],
  })) as unknown as PatientRecord[];
  const evidence = [
    line("s", "Family", ["Lonely"]),
    line("s", "Work", ["Happy"]),
    line("s", "Family", ["Happy"], ["Worried"]),
    line("s", "Work", ["Worried"]),
  ];
  const links = connect(records, evidence, 2);
  expect(links.notes.map((r) => r.id)).toEqual(["new", "older"]);
  expect([...links.feelings].sort()).toEqual(["Happy", "Worried"]);
});
