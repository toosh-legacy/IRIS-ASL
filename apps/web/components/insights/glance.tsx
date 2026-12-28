"use client";

import { ArrowRight, CheckCircle, Circle } from "@phosphor-icons/react";
import Link from "next/link";
import type { ReactNode } from "react";
import { moodOf } from "@/components/portal/moods";
import type { Insights, KindSeen, Theme, VisitSeen } from "@/lib/types";
import { useApi } from "./use-api";

/** Small pictures of the same counts the history graphs show, for places read in passing. */

export const FILL: Record<number, string> = {
  1: "bg-pleasant forced-colors:bg-[CanvasText]",
  0: "bg-soft",
  [-1]: "bg-unpleasant forced-colors:bg-[GrayText]",
};
export const Mark = ({ direction }: { direction: number }) => <span aria-hidden className={`size-2.5 shrink-0 rounded-full ${FILL[direction]}`} />;

/** What a tile names is also what its graph opens on. */
export const firstKind = (kinds: KindSeen[]) => kinds.find((kind) => kind.direction < 0) ?? kinds[0];
export const firstTheme = (themes: Theme[]) => {
  const { unpleasant, pleasant } = leads(themes);
  return unpleasant ?? pleasant ?? themes[0];
};

/** Somebody's initials. A name always stands beside it. */
export function Avatar({ name, large = false }: { name: string; large?: boolean }) {
  const parts = name.split(" ").filter(Boolean);
  return (
    <span aria-hidden className={`grid shrink-0 place-content-center rounded-full bg-mint/35 font-semibold text-mint-deep ${large ? "size-16 text-2xl" : "size-11"}`}>
      {(parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")}
    </span>
  );
}

/** Pleasant up, unpleasant down, one pair for each visit. */
export function MiniBars({ visits }: { visits: VisitSeen[] }) {
  const shown = visits.slice(-9);
  const most = Math.max(1, ...shown.flatMap((visit) => [visit.pleasant, visit.unpleasant]));
  return (
    <span aria-hidden className="flex h-10 w-28 max-w-full gap-1">
      {shown.map((visit) => (
        <span key={visit.session_id} className="flex max-w-3 flex-1 flex-col">
          <span className="flex flex-1 items-end">
            <span className={`w-full rounded-t-[2px] ${FILL[1]}`} style={{ height: `${(visit.pleasant / most) * 100}%` }} />
          </span>
          <span className="border-t border-line-strong" />
          <span className="flex flex-1 items-start">
            <span className={`w-full rounded-b-[2px] ${FILL[-1]}`} style={{ height: `${(visit.unpleasant / most) * 100}%` }} />
          </span>
        </span>
      ))}
    </span>
  );
}

/** One visit more on one side than on the other is not yet a pattern. The API counts the same way. */
const CLEAR = 2;
/** The matter that came up most clearly with unpleasant feelings, and the one with pleasant ones. */
export function leads(themes: Theme[]): { unpleasant: Theme | null; pleasant: Theme | null } {
  const lead = (own: "pleasant" | "unpleasant", other: "pleasant" | "unpleasant") =>
    themes
      .filter((theme) => theme[own] - theme[other] >= CLEAR)
      .toSorted((a, b) => b[own] - b[other] - (a[own] - a[other]) || b[own] - a[own])[0] ?? null;
  return { unpleasant: lead("unpleasant", "pleasant"), pleasant: lead("pleasant", "unpleasant") };
}

export function Leads({ themes, inline = false }: { themes: Theme[]; inline?: boolean }) {
  const { unpleasant, pleasant } = leads(themes);
  if (!unpleasant && !pleasant) return <span className="text-soft">No clear pattern yet</span>;
  return (
    <span className={inline ? "flex flex-wrap gap-x-5 gap-y-1" : "flex flex-col gap-1"}>
      {([[unpleasant, -1, "unpleasant"], [pleasant, 1, "pleasant"]] as const).map(([theme, direction, side]) =>
        theme ? (
          <span key={side} className="flex items-center gap-2">
            <Mark direction={direction} />
            <span className="[overflow-wrap:anywhere]">
              {theme.label}
              <span className="sr-only">, mostly {side}</span>
            </span>
          </span>
        ) : null,
      )}
    </span>
  );
}

const Tile = ({ label, value, note, children }: { label: string; value: ReactNode; note: string; children?: ReactNode }) => (
  <span className="flex h-full flex-col">
    <span className="text-[0.9375rem] text-soft">{label}</span>
    <span className="mt-1 flex items-center gap-2 text-xl leading-tight font-semibold [overflow-wrap:anywhere]">{value}</span>
    <span className="mt-1 text-sm text-soft">{note}</span>
    <span className="mt-auto flex h-14 items-end pt-3">{children}</span>
  </span>
);

/** The four answers in short. Each is also the button for its graph. */
export function TileFor({ view, data }: { view: "progress" | "feelings" | "themes" | "wants"; data: Insights }) {
  if (view === "progress") {
    const mood = moodOf(data.visits.findLast((visit) => visit.checkin)?.checkin ?? null);
    const value = mood ? (
      <>
        <mood.Icon aria-hidden size={26} weight={mood.weight} className="shrink-0" />
        {mood.word}
      </>
    ) : (
      "No check-in yet"
    );
    return (
      <Tile label="Progress" value={value} note={data.progress.split(":")[0].replace(/\.$/, "")}>
        <MiniBars visits={data.visits} />
      </Tile>
    );
  }
  if (view === "feelings") {
    const kind = firstKind(data.kinds);
    return (
      <Tile label="Feelings" value={kind?.label ?? "Nothing yet"} note={kind ? `Came back in ${kind.sessions.length} of ${data.visits.length} visits` : "No feeling has come back"}>
        {kind ? (
          <span aria-hidden className="flex w-full gap-px">
            {data.visits.map((visit) => (
              <span key={visit.session_id} className={`h-4 max-w-4 flex-1 rounded-[2px] ${kind.sessions.includes(visit.session_id) ? FILL[kind.direction] : "bg-tray"}`} />
            ))}
          </span>
        ) : null}
      </Tile>
    );
  }
  if (view === "themes") {
    const theme = firstTheme(data.themes);
    const total = theme ? theme.pleasant + theme.unpleasant : 0;
    return (
      <Tile label="Themes" value={theme?.label ?? "Nothing yet"} note={theme ? `Unpleasant in ${theme.unpleasant}, pleasant in ${theme.pleasant}` : "Nothing has come back"}>
        {theme ? (
          <span aria-hidden className="flex h-4 w-full max-w-44 gap-0.5">
            {theme.unpleasant ? <span className={`rounded-[2px] ${FILL[-1]}`} style={{ width: `${(theme.unpleasant / total) * 100}%` }} /> : null}
            {theme.pleasant ? <span className={`rounded-[2px] ${FILL[1]}`} style={{ width: `${(theme.pleasant / total) * 100}%` }} /> : null}
          </span>
        ) : null}
      </Tile>
    );
  }
  const met = data.goals.filter((goal) => goal.met_at).length;
  const open = data.goals.length - met;
  return (
    <Tile label="Wants" value={data.goals.length ? `${met} of ${data.goals.length}` : "None marked"} note={data.goals.length ? `Came true. ${open ? `${open} still open` : "None are open"}` : "Mark one on any line"}>
      <span aria-hidden className="flex flex-wrap gap-1">
        {data.goals
          .toSorted((a, b) => Number(!a.met_at) - Number(!b.met_at))
          .slice(0, 8)
          .map((goal) => (goal.met_at ? <CheckCircle key={goal.title + goal.said_at} size={22} weight="fill" className="text-pleasant" /> : <Circle key={goal.title + goal.said_at} size={22} />))}
      </span>
    </Tile>
  );
}

/** What to have in mind when the next call starts. Four lines at most, and the whole page one press away. */
export function Brief({ client, without }: { client: { id: string; display_name: string }; without: string | null }) {
  const { data } = useApi<Insights>(`/clients/${client.id}/insights${without ? `?without=${encodeURIComponent(without)}` : ""}`);
  // Nothing here is needed to join, so a failure stays quiet and the page behind the link reports it.
  if (!data?.visits.length) return null;
  const name = client.display_name.split(" ")[0];
  const mood = moodOf(data.visits.at(-1)!.checkin);
  const wants = data.goals.filter((goal) => !goal.met_at);
  const undone = data.to_do.filter((item) => !item.done).length;
  return (
    <section aria-label={`Before you see ${name}`} className="rounded-panel border border-paper-line bg-white p-5">
      <h2 className="text-lg font-semibold">Before you see {name}</h2>
      <div className="mt-3 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm text-soft">Last check-in</p>
          <p className="flex items-center gap-2 text-lg font-medium">
            {mood ? <mood.Icon aria-hidden size={24} weight={mood.weight} className="shrink-0" /> : null}
            {mood?.word ?? "None"}
          </p>
        </div>
        <MiniBars visits={data.visits} />
      </div>
      <p className="mt-2 text-[0.9375rem] leading-snug">{data.progress}</p>
      <dl className="mt-3 space-y-3 border-t border-paper-line pt-3 text-[0.9375rem]">
        <div>
          <dt className="text-sm text-soft">Came up most clearly</dt>
          <dd className="mt-0.5">
            <Leads themes={data.themes} inline />
          </dd>
        </div>
        {wants.length ? (
          <div>
            <dt className="text-sm text-soft">Still wants</dt>
            <dd className="mt-0.5 leading-snug">{wants.at(-1)!.title}</dd>
          </div>
        ) : null}
        {data.plan ? (
          <div>
            <dt className="text-sm text-soft">Agreed last time</dt>
            <dd className="mt-0.5 leading-snug">
              {data.plan.title}
              {undone ? <span className="text-soft">. {undone} {undone === 1 ? "reminder" : "reminders"} not ticked</span> : null}
            </dd>
          </div>
        ) : null}
      </dl>
      <Link href={`/portal/patients/${client.id}`} className="mt-2 -mb-2 inline-flex min-h-11 items-center gap-2 font-medium text-mint-deep underline-offset-4 hover:underline">
        {name}&apos;s story
        <ArrowRight aria-hidden size={18} />
      </Link>
    </section>
  );
}
