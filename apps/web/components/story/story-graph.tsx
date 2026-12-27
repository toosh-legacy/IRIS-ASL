"use client";

import { useMemo, useState } from "react";
import { formatDate } from "@/components/evidence/format";
import { inputClass } from "@/components/insights/page-shell";
import type { Evidence, Meeting, Story } from "@/lib/types";
import { Canvas } from "./canvas";
import { Detail } from "./detail";
import { arrange, entriesOf, type Shape } from "./layout";
import { Radar } from "./radar";
import { Selector } from "./selector";
import { Trend } from "./trend";
import { compare, visitsOf, wantRows } from "./visits";
import { Wants } from "./wants";

/** Three views draw the lines themselves. The other three count them. */
type View = Shape | "trend" | "radar" | "wants";
const VIEWS = [
  { id: "trend", label: "Visit by visit" },
  { id: "sides", label: "Pleasant and unpleasant" },
  { id: "map", label: "Mood map" },
  { id: "kinds", label: "Kinds of feeling" },
  { id: "radar", label: "Radar" },
  { id: "wants", label: "Wants" },
] as const satisfies readonly { id: View; label: string }[];
const READING: Record<View, string> = {
  trend: "One point for each visit, named after what happened. The lower lines count how many lines named a pleasant or an unpleasant feeling.",
  radar: "Further out means the part came up in more visits. Pick another lens to change what is around the circle.",
  wants: "Each row starts where the want was said. A filled dot is the line where it came true.",
  sides: "Time runs from left to right. Pleasant feelings are above, unpleasant ones below. Height inside a side means nothing.",
  map: "Unpleasant on the left, pleasant on the right. Stirred up on top, quiet below. Inside a field, earlier comes first.",
  kinds: "Time runs from left to right, with one row for each kind of feeling.",
};
const KEY = [
  ["border border-mint-deep bg-[#7fd3c8]", "Said, pleasant"],
  ["border border-amber-deep bg-[#eebb6a]", "Said, unpleasant"],
  ["border border-dashed border-ink-2 bg-white", "Suggested, not said"],
  ["border border-ink-2 bg-white", "Suggestion you kept"],
];

/** The story of one person: choose a view, a lens and a period, then press any line to read it. */
export function StoryGraph({
  clientId,
  name,
  story,
  evidence,
  meetings,
  onChanged,
}: {
  clientId: string;
  name: string;
  story: Story;
  evidence: Evidence[];
  meetings: Meeting[];
  onChanged: () => void;
}) {
  const [shape, setShape] = useState<View>("trend");
  const [lensId, setLensId] = useState("needs");
  const [period, setPeriod] = useState("all");
  const [guesses, setGuesses] = useState(true);
  const [picked, setPicked] = useState<string | null>(null);

  const lines = useMemo(() => new Map(evidence.map((line) => [line.utterance_id, line])), [evidence]);
  const moments = useMemo(() => new Map(story.moments.map((moment) => [moment.utterance_id, moment])), [story]);
  const lens = story.lenses.find((one) => one.id === lensId) ?? story.lenses[0];
  const sessions = [...new Set(evidence.filter((line) => line.speaker === "client").map((line) => line.session_id))];
  const within = period === "all" ? null : new Set(period === "recent" ? sessions.slice(-3) : [period]);
  const inside = (id: string) => {
    const line = lines.get(id);
    return Boolean(line) && (!within || within.has(line!.session_id));
  };
  const shown: Story = {
    ...story,
    points: story.points.filter((point) => inside(point.utterance_id) && (guesses || point.origin !== "suggested")),
    moments: story.moments.filter((moment) => inside(moment.utterance_id)),
  };
  const links = lens.links.filter((link) => inside(link.from_utterance_id) && inside(link.to_utterance_id));
  const drawn = shape === "sides" || shape === "map" || shape === "kinds" ? shape : null;
  const layout = arrange(drawn ?? "sides", entriesOf(shown, evidence, links));
  const visits = visitsOf(story, evidence, meetings).filter((visit) => !within || within.has(visit.session));
  const wants = wantRows(story.wants, evidence).filter((row) => inside(row.said.utterance_id) || (row.met && inside(row.met.utterance_id)));
  const line = picked && inside(picked) && shape !== "trend" && shape !== "radar" ? lines.get(picked)! : null;

  if (!story.moments.length)
    return (
      <p className="max-w-prose text-ink-2">
        Nothing to show yet. This fills in as {name} approves lines in your meetings.
      </p>
    );
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-end gap-x-6 gap-y-3">
        <Selector legend="View" options={VIEWS} value={shape} onChange={setShape} />
        {drawn || shape === "radar" ? <Selector legend={drawn ? "Lens for the connections" : "Lens for the radar"} options={story.lenses} value={lens.id} onChange={setLensId} /> : null}
        <label className="grid min-w-0 gap-1.5 text-[0.9375rem] font-medium max-sm:w-full">
          Period
          <select value={period} onChange={(event) => setPeriod(event.target.value)} className={`${inputClass} max-w-full font-normal sm:w-64`}>
            <option value="all">The whole story</option>
            <option value="recent">The last three meetings</option>
            {sessions.map((session) => {
              const moment = story.moments.find((one) => lines.get(one.utterance_id)?.session_id === session);
              return moment ? (
                <option key={session} value={session}>
                  {formatDate(lines.get(moment.utterance_id)!.occurred_at)}: {moment.title}
                </option>
              ) : null;
            })}
          </select>
        </label>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0">
          {shape === "trend" ? (
            <Trend
              visits={visits}
              onOpen={(session) => {
                setPeriod(session);
                setShape("sides");
              }}
            />
          ) : null}
          {shape === "radar" ? <Radar lens={lens} {...compare(lens, evidence, visits.map((visit) => visit.session))} /> : null}
          {shape === "wants" ? <Wants rows={wants} visits={visits} picked={picked} onPick={setPicked} /> : null}
          {drawn ? (
            <>
          <Canvas shape={drawn} layout={layout} links={links} moments={moments} meetings={meetings} picked={line ? picked : null} onPick={setPicked} />
          <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-[0.9375rem]">
            <ul aria-label="What the chips mean" className="flex flex-wrap gap-x-5 gap-y-2">
              {KEY.map(([look, label]) => (
                <li key={label} className="flex items-center gap-2">
                  <span aria-hidden className={`h-4 w-6 rounded-sm ${look}`} />
                  {label}
                </li>
              ))}
            </ul>
            <label className="flex min-h-9 cursor-pointer items-center gap-2">
              <input type="checkbox" checked={guesses} onChange={(event) => setGuesses(event.target.checked)} className="size-4 accent-mint-deep" />
              Show suggestions
            </label>
          </div>
            </>
          ) : null}
          <p className="mt-2 max-w-prose text-[0.9375rem] text-ink-2">
            {READING[shape]} {drawn ? "A connection shows order in time, not a cause. " : ""}None of this is a diagnosis or a score.
          </p>
        </div>
        <aside aria-label="Selected line" className="min-w-0 xl:sticky xl:top-6 xl:max-h-[calc(100dvh-3rem)] xl:overflow-y-auto">
          {line ? (
            <Detail
              key={line.utterance_id}
              clientId={clientId}
              line={line}
              points={shown.points.filter((point) => point.utterance_id === line.utterance_id)}
              moment={moments.get(line.utterance_id) ?? null}
              want={story.wants.find((want) => want.utterance_id === line.utterance_id) ?? null}
              open={story.wants.filter((want) => (!want.met_by || want.met_by === line.utterance_id) && (lines.get(want.utterance_id)?.occurred_at ?? "9") < line.occurred_at)}
              links={links.filter((link) => link.from_utterance_id === line.utterance_id || link.to_utterance_id === line.utterance_id)}
              lines={lines}
              onPick={setPicked}
              onChanged={onChanged}
            />
          ) : shape === "trend" || shape === "wants" ? (
            <Named wants={shape === "wants"} story={shown} lines={lines} onPick={(id) => {
              setShape("sides");
              setPicked(id);
            }} />
          ) : (
            <div>
              <h3 className="text-lg font-semibold">{lens.label}</h3>
              <p className="mt-1">{lens.about}</p>
              <p className="mt-1 text-[0.9375rem] text-ink-2">After: {lens.source}. A reading aid, not the scored method.</p>
              <h4 className="mt-5 font-semibold">Latest connections</h4>
              {links.length ? (
                <ul className="mt-2 divide-y divide-paper-line border-y border-paper-line">
                  {links.slice(-5).toReversed().map((link) => (
                    <li key={link.from_utterance_id + link.to_utterance_id}>
                      <button type="button" onClick={() => {
                        if (!drawn) setShape("sides");
                        setPicked(link.to_utterance_id);
                      }} className="w-full py-3 text-left hover:bg-paper-2">
                        <span className="block font-medium">{link.meaning}</span>
                        <span className="mt-0.5 line-clamp-2 text-[0.9375rem] text-ink-2">{lines.get(link.to_utterance_id)!.text}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-ink-2">None in this period.</p>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

/** Beside the charts that count: the named moments, newest first, each a way into its line. */
function Named({ wants, story, lines, onPick }: { wants: boolean; story: Story; lines: Map<string, Evidence>; onPick: (id: string) => void }) {
  return (
    <div>
      <h3 className="text-lg font-semibold">{wants ? "Read a want" : "Key moments"}</h3>
      {wants ? (
        <p className="mt-1 text-ink-2">Press a want or one of its dots to read the line behind it.</p>
      ) : (
        <ol className="mt-2 max-h-[32rem] divide-y divide-paper-line overflow-y-auto border-y border-paper-line" tabIndex={0} aria-label="Key moments">
          {story.moments.toReversed().map((moment) => (
            <li key={moment.utterance_id}>
              <button type="button" onClick={() => onPick(moment.utterance_id)} className="w-full py-2.5 text-left hover:bg-paper-2">
                <span className="block leading-snug font-medium">{moment.title}</span>
                <span className="text-[0.9375rem] text-ink-2">{formatDate(lines.get(moment.utterance_id)!.occurred_at)}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
