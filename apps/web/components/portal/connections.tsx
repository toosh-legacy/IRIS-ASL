"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { Evidence, PatientRecord } from "@/lib/types";
import { connect, type Kinds } from "./model";
import { TONE } from "./patterns";

/** Heights are drawn in these units and shown in rem, so larger text gets larger boxes. */
const ROW = 64;
const BOX = 52;
const rem = (units: number) => `${units / 16}rem`;
/** Column edges in percent: records, topics, feelings. Even, because each has to hold long words on a phone. */
const X = { noteEnd: 30, topicStart: 36, topicEnd: 65, feelingStart: 71 };
const FEW = 8;

/** Records on the left, feelings on the right, joined only by the topic they share. */
export function Connections({ records, evidence, kinds }: { records: PatientRecord[]; evidence: Evidence[]; kinds: Kinds }) {
  const [topic, setTopic] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const everything = connect(records, evidence, Infinity, kinds);
  const more = everything.notes.length > FEW || everything.feelings.length > FEW;
  const links = all || !more ? everything : connect(records, evidence, FEW, kinds);
  if (!links.topics.length)
    return <p className="max-w-prose text-ink-2">Nothing to connect yet. Records and approved lines link up when they share a topic.</p>;

  const direction = new Map([...kinds.values()].map((kind) => [kind.label, kind.direction]));
  const rows = Math.max(links.notes.length, links.topics.length, links.feelings.length);
  const height = rows * ROW;
  // Shorter columns are centred so the lines stay close to level.
  const y = (index: number, length: number) => (index + 0.5) * ROW + ((rows - length) * ROW) / 2;
  const topicY = (name: string) => y(links.topics.indexOf(name), links.topics.length);
  const lit = (name: string) => !topic || topic === name;
  const curve = (x1: number, y1: number, x2: number, y2: number) => {
    const middle = (x1 + x2) / 2;
    return `M ${x1} ${y1} C ${middle} ${y1}, ${middle} ${y2}, ${x2} ${y2}`;
  };
  const place = (index: number, length: number) => ({ top: rem(y(index, length) - BOX / 2), height: rem(BOX) });
  const cell = "absolute flex items-center rounded-control px-1 text-xs leading-tight hyphens-auto [overflow-wrap:anywhere] sm:px-2.5 sm:text-[0.9375rem] transition-opacity duration-150";
  const dim = (on: boolean) => (on ? "" : "opacity-55");

  return (
    <div>
      <div className="rounded-panel border border-paper-line bg-white p-3 sm:p-6">
        <div aria-hidden className="relative mb-2 h-6 text-[0.8125rem] font-medium sm:text-[0.9375rem]">
          <span className="absolute left-1 sm:left-2.5">Records</span>
          <span className="absolute" style={{ left: `${X.topicStart}%` }}>
            Topics
          </span>
          <span className="absolute" style={{ left: `${X.feelingStart}%` }}>
            Feelings said
          </span>
        </div>
        <div className="relative" style={{ height: rem(height) }}>
          <svg aria-hidden viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" className="absolute inset-0 size-full">
            {links.noteTopic.map((link) => (
              <path
                key={link.note + link.topic}
                d={curve(X.noteEnd, y(links.notes.findIndex((n) => n.id === link.note), links.notes.length), X.topicStart, topicY(link.topic))}
                fill="none"
                strokeWidth={1.5}
                vectorEffect="non-scaling-stroke"
                className={`stroke-ink-2 transition-opacity duration-150 ${lit(link.topic) ? "opacity-70" : "opacity-15"}`}
              />
            ))}
            {links.topicFeeling.map((link) => (
              <path
                key={link.topic + link.feeling}
                d={curve(X.topicEnd, topicY(link.topic), X.feelingStart, y(links.feelings.indexOf(link.feeling), links.feelings.length))}
                fill="none"
                strokeWidth={Math.min(1 + link.count * 2, 9)}
                vectorEffect="non-scaling-stroke"
                className={`stroke-mint-deep transition-opacity duration-150 ${lit(link.topic) ? "opacity-75" : "opacity-15"}`}
              />
            ))}
          </svg>
          <ul aria-label="Records">
            {links.notes.map((note, index) => (
              <li
                key={note.id}
                className={`${cell} left-0 bg-paper-2 ${dim(note.topics.some(lit))}`}
                style={{ ...place(index, links.notes.length), width: `${X.noteEnd}%` }}
              >
                <span className="line-clamp-2">{note.title}</span>
                <span className="sr-only">, about {note.topics.join(", ")}</span>
              </li>
            ))}
          </ul>
          <ul aria-label="Topics">
            {links.topics.map((name, index) => (
              <li
                key={name}
                className="absolute"
                style={{ ...place(index, links.topics.length), left: `${X.topicStart}%`, width: `${X.topicEnd - X.topicStart}%` }}
              >
                <button
                  type="button"
                  aria-pressed={topic === name}
                  onClick={() => setTopic(topic === name ? null : name)}
                  className={`size-full overflow-hidden rounded-control border-2 px-1 text-left text-xs leading-tight font-medium hyphens-auto [overflow-wrap:anywhere] transition-colors duration-150 sm:px-2 sm:text-[0.9375rem] ${
                    topic === name ? "border-slate bg-slate text-paper" : "border-mint-deep bg-white hover:bg-mint/20"
                  }`}
                >
                  <span className="line-clamp-3 sm:line-clamp-2">{name}</span>
                </button>
              </li>
            ))}
          </ul>
          <ul aria-label="Feelings said">
            {links.feelings.map((feeling, index) => {
              const from = links.topicFeeling.filter((link) => link.feeling === feeling);
              return (
                <li
                  key={feeling}
                  className={`${cell} border font-medium ${TONE[direction.get(feeling) ?? 0].chip} ${dim(from.some((link) => lit(link.topic)))}`}
                  style={{ ...place(index, links.feelings.length), left: `${X.feelingStart}%`, width: `${100 - X.feelingStart}%` }}
                >
                  {feeling}
                  <span className="sr-only">
                    , said about {from.map((link) => `${link.topic} ${link.count === 1 ? "once" : `${link.count} times`}`).join(", ")}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
      <p className="mt-3 max-w-prose text-[0.9375rem] text-ink-2">
        A line means both mention the same topic, not that one led to the other. Thicker means said more often. Press a
        topic to follow it.
      </p>
      {more ? (
        <Button className="mt-3" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? "Show fewer" : `Show all ${everything.notes.length} records and ${everything.feelings.length} kinds of feeling`}
        </Button>
      ) : null}
    </div>
  );
}
