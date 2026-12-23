"use client";

import { CheckCircle, FilmSlate, UserFocus } from "@phosphor-icons/react";
import { useState } from "react";
import { Quote } from "@/components/evidence/evidence-detail";
import { formatClock, formatDate } from "@/components/evidence/format";
import { headline } from "@/components/insights/evidence-chain-preview";
import { CURRENT, EARLIER } from "./example-data";
import "./landing.css";

/** The session view in miniature: one confirmed caption and the earlier lines it links to. */
export function ProductPreview() {
  const [selected, setSelected] = useState(1);
  return (
    <div
      role="group"
      aria-label="Fictional example of a session"
      className="dark-surface overflow-hidden rounded-panel bg-slate text-paper"
    >
      <div className="flex min-h-12 flex-wrap items-center justify-between gap-x-6 border-b border-line px-5 py-2 text-sm">
        <p className="font-medium">Session 4</p>
        <p className="inline-flex items-center gap-2 text-amber">
          <FilmSlate aria-hidden size={16} />
          Fictional example, simulated captions
        </p>
      </div>
      <div className="grid lg:grid-cols-[minmax(0,1.15fr)_5.5rem_minmax(0,1fr)]">
        <div className="flex flex-col p-5 lg:pr-0">
          <div className="relative flex min-h-36 flex-1 flex-col items-center justify-center gap-2 rounded-control bg-panel text-mist">
            <UserFocus aria-hidden size={44} weight="light" />
            <p className="text-sm">Signer&apos;s camera, face and hands in view</p>
            <p className="absolute bottom-3 left-3 text-sm text-paper">Jordan Vale</p>
          </div>
          <div className="pt-5">
            <p className="max-w-[34ch] text-xl leading-8 font-medium sm:text-2xl sm:leading-9">
              <Quote text={CURRENT.text} spans={[CURRENT.span]} dark />
            </p>
            <p className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-mist">
              <span className="inline-flex items-center gap-1.5 text-mint">
                <CheckCircle aria-hidden size={16} />
                Confirmed by signer
              </span>
              Reported today: relieved
            </p>
          </div>
        </div>

        <svg
          aria-hidden
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="landing-links hidden size-full lg:block"
          fill="none"
        >
          {EARLIER.map((line, index) => {
            const y = (index * 2 + 1) * (100 / 6);
            return (
              <path
                key={line.utterance_id}
                d={`M2 76C55 76 40 ${y} 100 ${y}`}
                vectorEffect="non-scaling-stroke"
                className={`transition-[stroke] duration-200 ease-out ${selected === index ? "stroke-mint" : "stroke-line-strong"}`}
                strokeWidth={selected === index ? 2.5 : 1.5}
              />
            );
          })}
        </svg>

        <div className="flex flex-col border-t border-line bg-panel-2 lg:border-t-0">
          <p className="px-5 pt-5 text-sm text-mist lg:sr-only">Earlier lines on the same topic</p>
          <ul className="flex flex-1 flex-col divide-y divide-line">
            {EARLIER.map((line, index) => {
              const head = headline(line);
              return (
                <li key={line.utterance_id} className="flex flex-1">
                  <button
                    type="button"
                    aria-pressed={selected === index}
                    onClick={() => setSelected(index)}
                    className={`w-full px-5 py-4 text-left transition-[background-color] duration-150 ease-out ${selected === index ? "bg-panel" : "hover:bg-panel/60"}`}
                  >
                    <span className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm text-mist">
                      <span>
                        {line.session_label}, {formatDate(line.occurred_at)}
                      </span>
                      <span className="tabular-nums">{formatClock(line.t_start_ms)}</span>
                    </span>
                    <span className="mt-1.5 block leading-6">
                      <Quote
                        text={line.text}
                        spans={selected === index ? line.items.map((item) => item.source_span) : []}
                        dark
                      />
                    </span>
                    <span className="mt-1.5 block text-sm text-mist">
                      {head.kind === "reported_action" ? "Reported action" : "Reported past feeling"}:{" "}
                      {head.text.toLowerCase()}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  );
}
