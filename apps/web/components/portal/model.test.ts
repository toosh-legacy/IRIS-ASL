import { expect, it } from "vitest";
import type { Meeting, PatientRecord, Reminder } from "@/lib/types";
import { calendarDays, monthWeeks, nextMeeting, sharedGroups } from "./model";

const meeting = (id: string, extra: Partial<Meeting> = {}) =>
  ({ id, session_id: `s-${id}`, status: "ended", joinable: false, ...extra }) as Meeting;

it("lays every month out in six whole weeks starting on Sunday", () => {
  const weeks = monthWeeks(2026, 1);
  expect(weeks.map((week) => week.length)).toEqual([7, 7, 7, 7, 7, 7]);
  expect([weeks[0][0].getDate(), weeks[3][6].getDate(), weeks[4][0].getMonth()]).toEqual([1, 28, 2]);
  expect(monthWeeks(2026, 7)[0][0].getMonth()).toBe(6);
});

it("puts a room that is open ahead of the next plan", () => {
  const later = meeting("later", { status: "upcoming" });
  const open = meeting("open", { status: "open", joinable: true });
  expect(nextMeeting([meeting("old"), later, open])?.id).toBe("open");
  expect(nextMeeting([meeting("old"), later])?.id).toBe("later");
  expect(nextMeeting([meeting("old")])).toBeNull();
});

it("puts meetings and reminders on their day, in order, each with its own kind", () => {
  const days = calendarDays(
    [
      meeting("late", { status: "upcoming", starts_at: "2026-03-05T15:00:00" }),
      meeting("off", { status: "missed", starts_at: "2026-03-06T09:00:00" }),
    ],
    [{ id: "r", title: "Ask", due_at: "2026-03-05T09:00:00", done: false, client: { id: "c", display_name: "Jordan" }, kind: "check_in", set_by: "Dr. Lee", mine: false } satisfies Reminder],
  );
  expect(days.get("2026-03-05")?.map((item) => [item.id, item.kind])).toEqual([["r", "reminder"], ["late", "planned"]]);
  expect(days.get("2026-03-06")?.[0].kind).toBe("off");
});

it("groups what was shared by meeting, and by date when it belongs to none", () => {
  const record = (id: string, day: string, meeting_id: string | null = null) =>
    ({ id, meeting_id, meeting_title: meeting_id && "Session 1", published_at: `2026-03-${day}T12:00:00` }) as PatientRecord;
  const groups = sharedGroups(
    [record("a", "09"), record("b", "08", "m1"), record("c", "09"), record("d", "20", "m1")],
    [meeting("m1", { starts_at: "2026-03-01T09:00:00" })],
  );
  expect(groups.map((group) => [group.meeting, group.records.map((one) => one.id)])).toEqual([
    [null, ["a", "c"]],
    ["Session 1", ["b", "d"]],
  ]);
});
