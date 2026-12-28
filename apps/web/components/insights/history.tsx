"use client";

import { CheckCircle, Circle } from "@phosphor-icons/react";
import Link from "next/link";
import { type ReactNode, useId, useState } from "react";
import { formatDate } from "@/components/evidence/format";
import { moodOf } from "@/components/portal/moods";
import { FILL, firstKind, firstTheme, Mark, TileFor } from "./glance";
import type { Goal, InsightLine, Insights, KindSeen, Theme, VisitSeen } from "@/lib/types";

/** Each view answers one question, so the graph is chosen by what the therapist wants to know. */
const VIEWS = [
  { id: "progress", label: "Progress" },
  { id: "feelings", label: "Feelings" },
  { id: "themes", label: "Themes" },
  { id: "wants", label: "Wants" },
] as const;
type View = (typeof VIEWS)[number]["id"];

interface Props {
  data: Insights;
  /** On the patient's page there is room, and a quote opens its visit. In a call nothing leads away from the call. */
  linked?: boolean;
}

/** What the visits so far say: an answer, the graph it comes from, and the lines behind it. */
export function HistoryGraphs({ data, linked = false, aside }: Props & { aside?: ReactNode }) {
  const [view, setView] = useState<View>("progress");
  const name = useId();
  const open = data.goals.filter((goal) => !goal.met_at).length;
  const answer = {
    progress: data.progress,
    feelings: data.returning,
    themes: data.around,
    wants: data.goals.length ? `${data.goals.length - open} of ${data.goals.length} came true. ${open ? `${open} still open.` : "None are open."}` : "",
  }[view];
  return (
    <div>
      <fieldset>
        <legend className="sr-only">Graph</legend>
        <div className={linked ? "grid grid-cols-[repeat(auto-fit,minmax(min(100%,9.5rem),1fr))] gap-3" : "flex flex-wrap gap-1 rounded-control bg-tray p-1"}>
          {VIEWS.map((option) => (
            <label
              key={option.id}
              className={`relative transition-[background-color,border-color] duration-150 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-pleasant ${
                linked
                  ? `rounded-panel border-2 bg-white p-3.5 sm:p-4 ${option.id === view ? "border-mint-deep" : "border-paper-line hover:border-line-strong"}`
                  : `flex min-h-9 flex-1 items-center justify-center rounded-md px-1 text-[0.9375rem] ${option.id === view ? "bg-raised font-medium" : "text-soft"}`
              }`}
            >
              <input type="radio" name={name} aria-label={option.label} aria-describedby={linked ? name + option.id : undefined} checked={option.id === view} onChange={() => setView(option.id)} className="absolute inset-0 size-full cursor-pointer opacity-0" />
              <span id={name + option.id} className="pointer-events-none">{linked ? <TileFor view={option.id} data={data} /> : option.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className={linked ? "mt-4 grid grid-cols-[minmax(0,1fr)] items-start gap-x-10 gap-y-8 xl:grid-cols-[minmax(0,1fr)_22rem]" : ""}>
        <div className={linked ? "min-w-0 rounded-panel border border-paper-line bg-white p-4 sm:p-6" : ""}>
          {answer ? <p className={`mb-4 leading-snug font-medium ${linked ? "text-lg" : "mt-4"}`}>{answer}</p> : null}
          {view === "progress" ? <Progress visits={data.visits} goals={data.goals} linked={linked} /> : null}
          {view === "feelings" ? <Kinds kinds={data.kinds} visits={data.visits} linked={linked} /> : null}
          {view === "themes" ? <Themes themes={data.themes} linked={linked} /> : null}
          {view === "wants" ? <Goals goals={data.goals} visits={data.visits} /> : null}
        </div>
        {aside}
      </div>
    </div>
  );
}

/** Two lines are two quotes: something may have been said between them. */
export const Words = ({ line }: { line: InsightLine }) => (
  <p className="leading-snug [overflow-wrap:anywhere]">
    {line.before ? `“${line.before}” ` : null}“{line.text}”
  </p>
);
const EDGE: Record<number, string> = { 1: "border-pleasant", 0: "border-soft", [-1]: "border-unpleasant" };
function Quote({ line, linked }: { line: InsightLine; linked: boolean }) {
  const date = formatDate(line.occurred_at);
  return (
    <li className={`border-l-2 pl-3 ${EDGE[line.direction]}`}>
      <Words line={line} />
      <p className="mt-0.5 text-sm text-soft">
        {line.feeling},{" "}
        {linked ? (
          <Link href={`/review/${line.session_id}`} className="underline underline-offset-4">
            {date}
          </Link>
        ) : (
          date
        )}
      </p>
    </li>
  );
}
const Key = ({ note }: { note: string }) => (
  <p aria-hidden className="mb-2 flex flex-wrap gap-x-4 text-sm">
    <span className="flex items-center gap-1.5">
      <Mark direction={1} /> Pleasant
    </span>
    <span className="flex items-center gap-1.5">
      <Mark direction={-1} /> Unpleasant
    </span>
    <span className="ml-auto text-soft">{note}</span>
  </p>
);

/** Narrow enough for the panel beside a call, and each visit still wide enough to press. */
const SHOWN = 9;

/** The person's own check-in as a line, the feelings they said as bars, and a mark where a want came true. */
function Progress({ visits, goals, linked }: { visits: VisitSeen[]; goals: Goal[]; linked: boolean }) {
  const [MOOD, BARS, STEP] = linked ? [116, 84, 24] : [76, 52, 14];
  const thick = linked ? "w-5" : "w-3";
  const shown = visits.slice(-SHOWN);
  const [picked, setPicked] = useState(shown.at(-1)?.session_id);
  if (!shown.length) return null;
  const now = shown.find((visit) => visit.session_id === picked) ?? shown[shown.length - 1];
  const most = Math.max(1, ...shown.flatMap((visit) => [visit.pleasant, visit.unpleasant]));
  const y = (rating: number) => MOOD - 10 - (rating - 1) * STEP;
  const x = (index: number) => ((index + 0.5) / shown.length) * 100;
  const met = (visit: VisitSeen) => goals.filter((goal) => goal.met_at && day(goal.met_at) === day(visit.date));
  const mood = moodOf(now.checkin);
  return (
    <>
      <Key note={shown.length > 1 ? `Last ${shown.length} visits` : "First visit"} />
      <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] text-xs">
        <div aria-hidden className="relative text-soft">
          {([5, 3, 1] as const).map((rating) => (
            <span key={rating} className="absolute -translate-y-1/2" style={{ top: y(rating) }}>
              {moodOf(rating)!.word}
            </span>
          ))}
          <span className="absolute -translate-y-1/2" style={{ top: MOOD + BARS }}>
            Said
          </span>
        </div>
        <div className="relative" style={{ height: MOOD + BARS * 2 + 22 }}>
          <ol aria-label={`The last ${shown.length} visits`} className="absolute inset-0 flex">
            {shown.map((visit) => {
              const own = met(visit);
              const on = visit === now;
              return (
                <li key={visit.session_id} className="min-w-0 flex-1">
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => setPicked(visit.session_id)}
                    className={`relative block size-full rounded-sm transition-colors duration-150 hover:bg-picked ${on ? "bg-picked" : ""}`}
                  >
                    <span className="sr-only">
                      {formatDate(visit.date)}: {visit.checkin ? `check-in ${moodOf(visit.checkin)!.word.toLowerCase()}, ` : ""}
                      {visit.pleasant} pleasant, {visit.unpleasant} unpleasant{own.length ? ", a want came true" : ""}
                    </span>
                    {visit.checkin ? <span aria-hidden className="absolute left-1/2 size-2.5 -translate-1/2 rounded-full bg-soft ring-2 ring-ground" style={{ top: y(visit.checkin) }} /> : null}
                    <span aria-hidden className={`absolute left-1/2 -translate-x-1/2 rounded-t-sm bg-pleasant transition-[height] duration-200 ease-out starting:h-0! forced-colors:bg-[CanvasText] ${thick}`} style={{ bottom: BARS + 23, height: (visit.pleasant / most) * (BARS - 8) }} />
                    <span aria-hidden className="absolute inset-x-0 border-t border-line-strong" style={{ top: MOOD + BARS }} />
                    <span aria-hidden className={`absolute left-1/2 -translate-x-1/2 rounded-b-sm bg-unpleasant transition-[height] duration-200 ease-out starting:h-0! forced-colors:bg-[GrayText] ${thick}`} style={{ top: MOOD + BARS + 1, height: (visit.unpleasant / most) * (BARS - 8) }} />
                    {own.length ? <CheckCircle aria-hidden size={16} weight="fill" className="absolute bottom-1 left-1/2 -translate-x-1/2 text-pleasant" /> : null}
                  </button>
                </li>
              );
            })}
          </ol>
          {/* Over the visits, so that the picked one does not hide its piece of the line. */}
          <svg aria-hidden viewBox={`0 0 100 ${MOOD}`} preserveAspectRatio="none" className="pointer-events-none absolute inset-x-0 top-0 w-full" style={{ height: MOOD }}>
            {shown.slice(1).map((visit, index) => {
              const before = shown[index];
              // A missing check-in is a gap, never a line drawn across it.
              return before.checkin && visit.checkin ? (
                <line key={visit.session_id} x1={x(index)} x2={x(index + 1)} y1={y(before.checkin)} y2={y(visit.checkin)} strokeWidth="2" vectorEffect="non-scaling-stroke" className="stroke-soft forced-colors:stroke-[CanvasText]" />
              ) : null;
            })}
          </svg>
        </div>
      </div>
      <p className="mt-3 text-sm text-soft">
        {formatDate(now.date)}
        {mood ? `, own check-in: ${mood.word.toLowerCase()}` : ""}
      </p>
      <p className="leading-snug font-medium [overflow-wrap:anywhere]">
        {linked ? (
          <Link href={`/review/${now.session_id}`} className="underline underline-offset-4">
            {now.title}
          </Link>
        ) : (
          now.title
        )}
      </p>
      {met(now).map((goal) => (
        <p key={goal.title} className="mt-1 flex items-start gap-1.5 text-[0.9375rem]">
          <CheckCircle aria-hidden size={18} weight="fill" className="mt-0.5 shrink-0 text-pleasant" />
          Came true: {goal.title}
        </p>
      ))}
    </>
  );
}
const day = (iso: string) => new Date(iso).toDateString();

/** One row for each kind of feeling, one place for each visit. A full row is a feeling that keeps returning. */
function Kinds({ kinds, visits, linked }: { kinds: KindSeen[]; visits: VisitSeen[]; linked: boolean }) {
  const [picked, setPicked] = useState(firstKind(kinds)?.label);
  if (!kinds.length) return null;
  const now = kinds.find((kind) => kind.label === picked) ?? kinds[0];
  return (
    <>
      <ul aria-label="Kinds of feeling" className="-mx-2">
        {kinds.map((kind) => (
          <li key={kind.label}>
            <Row on={kind === now} onPick={() => setPicked(kind.label)}>
              <span className="flex justify-between gap-3 text-[0.9375rem]">
                {kind.label}
                <span className="shrink-0 text-soft tabular-nums">
                  {kind.sessions.length}
                  <span className="sr-only"> of {visits.length} visits</span>
                </span>
              </span>
              <span aria-hidden className="mt-1.5 flex gap-px">
                {visits.map((visit) => (
                  <span key={visit.session_id} className={`h-2.5 max-w-6 flex-1 rounded-[2px] ${kind.sessions.includes(visit.session_id) ? FILL[kind.direction] : "bg-tray"}`} />
                ))}
              </span>
            </Row>
          </li>
        ))}
      </ul>
      <p className="mt-2 mb-3 text-sm text-soft">Each block is one visit. The latest is on the right.</p>
      <Behind title={`Last time: ${now.label.toLowerCase()}`}>
        <Quote line={now.last} linked={linked} />
      </Behind>
    </>
  );
}

/** Who and what came up next to a feeling. Left unpleasant, right pleasant, counted in visits. */
function Themes({ themes, linked }: { themes: Theme[]; linked: boolean }) {
  const [picked, setPicked] = useState(firstTheme(themes)?.key);
  if (!themes.length) return null;
  const now = themes.find((theme) => theme.key === picked) ?? themes[0];
  const most = Math.max(...themes.flatMap((theme) => [theme.unpleasant, theme.pleasant]));
  return (
    <>
      <div aria-hidden className="flex flex-wrap justify-between gap-x-4 text-sm text-soft">
        <span className="flex items-center gap-1.5">
          <Mark direction={-1} /> Unpleasant
        </span>
        <span className="flex items-center gap-1.5">
          Pleasant <Mark direction={1} />
        </span>
      </div>
      <ul aria-label="What feelings were around" className="-mx-2 mt-1">
        {themes.map((theme) => (
          <li key={theme.key}>
            <Row on={theme === now} onPick={() => setPicked(theme.key)}>
              <span className="sr-only">
                {theme.label}: unpleasant in {theme.unpleasant} visits, pleasant in {theme.pleasant}
              </span>
              <span aria-hidden className="grid grid-cols-[minmax(0,1fr)_6.5rem_minmax(0,1fr)] items-center text-[0.9375rem]">
                <Bar count={theme.unpleasant} most={most} direction={-1} />
                <span className="truncate text-center">{theme.label}</span>
                <Bar count={theme.pleasant} most={most} direction={1} />
              </span>
            </Row>
          </li>
        ))}
      </ul>
      <p className="mt-2 mb-3 text-sm text-soft">Number of visits. Said close together, which does not make one the cause.</p>
      <Behind title={now.label}>
        {now.lines.map((line) => (
          <Quote key={line.utterance_id} line={line} linked={linked} />
        ))}
      </Behind>
    </>
  );
}
const Bar = ({ count, most, direction }: { count: number; most: number; direction: 1 | -1 }) => (
  <span className={`flex items-center gap-1.5 text-sm tabular-nums ${direction < 0 ? "flex-row-reverse" : ""}`}>
    <span className={`h-3.5 transition-[width] duration-200 ease-out starting:w-0! ${direction < 0 ? "rounded-l-sm" : "rounded-r-sm"} ${FILL[direction]}`} style={{ width: `${(count / most) * 75}%` }} />
    {count}
  </span>
);

/** Open wants first, each drawn from the day it was said to the day it came true. */
function Goals({ goals, visits }: { goals: Goal[]; visits: VisitSeen[] }) {
  if (!goals.length) return <p className="text-soft">No wants are marked yet. Mark one on a line in the patient’s page.</p>;
  const from = Date.parse(visits[0]?.date ?? goals[0].said_at);
  const to = Date.parse(visits.at(-1)?.date ?? goals[0].said_at);
  const at = (iso: string) => Math.min(100, Math.max(0, ((Date.parse(iso) - from) / (to - from || 1)) * 100));
  return (
    <>
      <p aria-hidden className="mb-3 flex flex-wrap justify-between gap-x-4 text-sm text-soft">
        <span>{formatDate(new Date(from).toISOString())}</span>
        <span>{formatDate(new Date(to).toISOString())}</span>
      </p>
    <ul aria-label="Wants" className="space-y-5">
      {goals
        .toSorted((a, b) => Number(Boolean(a.met_at)) - Number(Boolean(b.met_at)) || (b.met_at ?? b.said_at).localeCompare(a.met_at ?? a.said_at))
        .map((goal) => {
          const start = Math.min(at(goal.said_at), 96);
          const end = goal.met_at ? Math.max(at(goal.met_at), start + 4) : 100;
          return (
            <li key={goal.title + goal.said_at}>
              <p className="flex items-start gap-1.5 leading-snug font-medium">
                {goal.met_at ? <CheckCircle aria-hidden size={18} weight="fill" className="mt-0.5 shrink-0 text-pleasant" /> : <Circle aria-hidden size={18} className="mt-0.5 shrink-0" />}
                {goal.title}
              </p>
              <span aria-hidden className="relative my-2 block h-1.5 rounded-full bg-tray">
                <span className={`absolute inset-y-0 rounded-full ${goal.met_at ? "bg-pleasant" : "bg-line-strong"}`} style={{ left: `${start}%`, width: `${end - start}%` }} />
              </span>
              <p className="text-sm text-soft">
                {goal.met_at ? `Said ${formatDate(goal.said_at)}, came true ${formatDate(goal.met_at)}` : `Open since ${formatDate(goal.said_at)}`}
              </p>
              <p className="mt-0.5 text-[0.9375rem] leading-snug [overflow-wrap:anywhere]">“{goal.text}”</p>
            </li>
          );
        })}
    </ul>
    </>
  );
}

const Row = ({ on, onPick, children }: { on: boolean; onPick: () => void; children: ReactNode }) => (
  <button type="button" aria-pressed={on} onClick={onPick} className={`block min-h-9 w-full rounded-control px-2 py-1.5 text-left transition-colors duration-150 hover:bg-picked ${on ? "bg-picked" : ""}`}>
    {children}
  </button>
);
const Behind = ({ title, children }: { title: string; children: ReactNode }) => (
  <>
    <h4 className="mb-2 text-sm text-soft">{title}</h4>
    <ul aria-label={title} className="space-y-3">
      {children}
    </ul>
  </>
);

/** The plan that was shared last, and what the therapist asked for. A good place to start a visit. */
export function Agreed({ data }: { data: Insights }) {
  const { plan, to_do } = data;
  return (
    <>
      {plan ? (
        <>
          <p className="leading-snug font-medium">{plan.title}</p>
          <p className="text-sm text-soft">Shared {formatDate(plan.shared_at)}</p>
          <p className="mt-1.5 leading-snug [overflow-wrap:anywhere] whitespace-pre-line">{plan.body}</p>
        </>
      ) : null}
      {to_do.length ? (
        <ul aria-label="Reminders you set" className="mt-3 space-y-1.5 first:mt-0">
          {to_do.map((item) => (
            <li key={item.title + item.due_at} className="flex items-start gap-1.5 leading-snug">
              {item.done ? <CheckCircle aria-hidden size={18} weight="fill" className="mt-0.5 shrink-0 text-pleasant" /> : <Circle aria-hidden size={18} className="mt-0.5 shrink-0" />}
              <span className="[overflow-wrap:anywhere]">
                {item.title} <span className="text-sm text-soft">{item.done ? "Done" : `Not ticked, due ${formatDate(item.due_at)}`}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </>
  );
}
export const hasAgreed = (data: Insights) => Boolean(data.plan || data.to_do.length);

/** Pleasant feelings the person gave a reason for, or said right after something they did. */
export function GoodTimes({ data, linked = false }: Props) {
  return (
    <ul className="space-y-3">
      {data.good_times.map((line) => (
        <Quote key={line.utterance_id} line={line} linked={linked} />
      ))}
    </ul>
  );
}
