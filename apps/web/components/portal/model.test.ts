import { expect, it } from "vitest";
import type { Evidence, Meeting, PatientRecord, Threads } from "@/lib/types";
import { connect, feelingRows, kindsOf, monthWeeks, nextMeeting } from "./model";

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
  expect(rows.map((row) => [row.label, row.total, row.cells.map((cell) => cell.length)])).toEqual([
    ["Worried", 2, [1, 1]],
  ]);
});

it("puts words of one kind in one row, and the kind that returns most first", () => {
  const kinds = kindsOf({
    families: [
      { label: "Left out", direction: -1, mentions: [{ value: "Ignored" }, { value: "Lonely" }] },
      { label: "Happy", direction: 1, mentions: [{ value: "Glad" }] },
    ],
  } as unknown as Threads);
  const evidence = [
    line("s-a", null, ["Glad"]),
    line("s-a", null, ["Ignored"]),
    line("s-b", null, ["Lonely"]),
    line("s-b", null, ["Lonely"]),
  ];
  const rows = feelingRows([meeting("a"), meeting("b")], evidence, kinds);
  expect(rows.map((row) => [row.label, row.direction, row.meetings, row.total])).toEqual([
    ["Left out", -1, 2, 3],
    ["Happy", 1, 1, 1],
  ]);
  expect(rows[0].cells.map((cell) => cell.map((word) => [word.value, word.lines.length]))).toEqual([
    [["Ignored", 1]],
    [["Lonely", 2]],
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
