"use client";

import { useState } from "react";
import type { Evidence, PatientRecord } from "@/lib/types";
import { connect } from "./model";

const ROW = 60;
/** Column edges in percent: records, topics, feelings. */
const X = { noteEnd: 34, topicStart: 41, topicEnd: 71, feelingStart: 78 };

/** Records on the left, feelings on the right, joined only by the topic they share. */
export function Connections({ records, evidence }: { records: PatientRecord[]; evidence: Evidence[] }) {
  const [topic, setTopic] = useState<string | null>(null);
  const links = connect(records, evidence);
  if (!links.topics.length)
    return <p className="max-w-prose text-ink-2">Nothing to connect yet. Records and approved lines link up when they share a topic.</p>;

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
  const place = (index: number, length: number) => ({ top: y(index, length) - 24, height: 48 });
  const cell = "absolute flex items-center rounded-control px-2.5 text-[0.8125rem] leading-tight sm:text-[0.9375rem] transition-opacity duration-150";
  const dim = (on: boolean) => (on ? "" : "opacity-55");

  return (
    <div>
      <div className="rounded-panel border border-paper-line bg-white p-3 sm:p-6">
        <div aria-hidden className="relative mb-2 h-6 text-[0.9375rem] font-medium">
          <span className="absolute left-2.5">Records</span>
          <span className="absolute" style={{ left: `${X.topicStart}%` }}>
            Topics
          </span>
          <span className="absolute" style={{ left: `${X.feelingStart}%` }}>
            Feelings said
          </span>
        </div>
        <div className="relative" style={{ height }}>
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
                  className={`size-full rounded-control border-2 px-1 text-left sm:px-2 text-xs leading-tight font-medium transition-colors duration-150 sm:text-[0.9375rem] ${
                    topic === name ? "border-slate bg-slate text-paper" : "border-mint-deep bg-white hover:bg-mint/20"
                  }`}
                >
                  {name}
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
                  className={`${cell} bg-mint/30 font-medium ${dim(from.some((link) => lit(link.topic)))}`}
                  style={{ ...place(index, links.feelings.length), left: `${X.feelingStart}%`, width: `${100 - X.feelingStart}%` }}
                >
                  {feeling}
                  <span className="sr-only">
                    , said about {from.map((link) => `${link.topic} ${link.count} times`).join(", ")}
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
    </div>
  );
}
