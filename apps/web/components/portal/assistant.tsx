"use client";

import { PaperPlaneRight } from "@phosphor-icons/react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Quote } from "@/components/evidence/evidence-detail";
import { formatClock, formatDate } from "@/components/evidence/format";
import { inputClass } from "@/components/insights/page-shell";
import { Button } from "@/components/ui/button";
import { RequestError, api } from "@/lib/api";
import type { AskAnswer, ClientRef } from "@/lib/types";
import { RecordCard } from "./record-card";
import { dayName, timeRange } from "./when";

interface Turn {
  question: string;
  answer: AskAnswer | null;
  problem?: string;
}

/** Questions in, sources out. It lives in this page only: nothing asked here is stored. */
export function Assistant({ client }: { client: ClientRef }) {
  const name = client.display_name.split(" ")[0];
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const waiting = turns.at(-1)?.answer === null && !turns.at(-1)?.problem;
  useEffect(() => {
    log.current?.lastElementChild?.scrollIntoView({ block: "nearest" });
  }, [turns]);

  async function ask(question: string) {
    if (!question.trim() || waiting) return;
    setDraft("");
    setTurns((all) => [...all, { question, answer: null }]);
    const settle = (turn: Partial<Turn>) =>
      setTurns((all) => all.map((item, index) => (index === all.length - 1 ? { ...item, ...turn } : item)));
    try {
      settle({ answer: await api<AskAnswer>(`/clients/${client.id}/ask`, { body: { question: question.trim() } }) });
    } catch (cause) {
      settle({ problem: cause instanceof RequestError ? cause.message : "That did not work. Ask again." });
    }
  }

  return (
    <section aria-labelledby="ask-title" className="rounded-panel border border-paper-line bg-white p-4 sm:p-6">
      <h2 id="ask-title" className="text-xl font-semibold">
        Ask about {name}&apos;s history
      </h2>
      <p className="mt-1 max-w-prose text-ink-2">
        A basic search of approved lines and your records. It shows where each answer comes from, and gives no opinion.
      </p>
      <div ref={log} role="log" aria-label="Conversation" className="mt-4 max-h-[36rem] space-y-6 overflow-y-auto empty:hidden">
        {turns.map((turn, index) => (
          <div key={index} className="space-y-3">
            <p className="ml-auto w-fit max-w-[85%] rounded-panel bg-slate px-4 py-2.5 text-paper [overflow-wrap:anywhere]">
              <span className="sr-only">You asked: </span>
              {turn.question}
            </p>
            {turn.problem ? (
              <p>{turn.problem}</p>
            ) : turn.answer ? (
              <Answer answer={turn.answer} />
            ) : (
              <p className="text-ink-2">Searching</p>
            )}
          </div>
        ))}
      </div>
      {turns.length ? null : (
        <div className="mt-4 flex flex-wrap gap-2">
          {[`How did ${name} feel about family?`, "What was said about team meetings?", "Show published notes"].map((text) => (
            <Button key={text} onClick={() => ask(text)} className="max-w-full shrink! py-2 text-left whitespace-normal!">
              {text}
            </Button>
          ))}
        </div>
      )}
      <form
        className="mt-4 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void ask(draft);
        }}
      >
        <input
          aria-label="Your question"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          maxLength={500}
          placeholder="Ask a question"
          className={inputClass}
        />
        <Button type="submit" variant="solid" disabled={!draft.trim() || waiting}>
          <PaperPlaneRight aria-hidden size={18} />
          Ask
        </Button>
      </form>
    </section>
  );
}

function Answer({ answer }: { answer: AskAnswer }) {
  return (
    <div className="max-w-prose">
      <p>{answer.text}</p>
      <ul className="mt-2 space-y-4 empty:hidden">
        {answer.lines.map((line) => (
          <li key={line.utterance_id}>
            <p className="text-lg leading-7 [overflow-wrap:anywhere]">
              <Quote text={line.quote} spans={line.feelings.map((feeling) => feeling.source_span)} />
            </p>
            <Link
              href={`/review/${line.session_id}`}
              className="inline-flex min-h-11 items-center text-[0.9375rem] text-mint-deep underline underline-offset-4"
            >
              {line.session_label}, {formatDate(line.occurred_at)}, at {formatClock(line.t_start_ms)}
            </Link>
          </li>
        ))}
        {answer.records.map((record) => (
          <li key={record.id}>
            <RecordCard record={record} />
          </li>
        ))}
        {answer.meetings.map((meeting) => (
          <li key={meeting.id}>
            <span className="font-semibold">{meeting.title}</span>, {dayName(meeting.starts_at)}, {timeRange(meeting)}
          </li>
        ))}
      </ul>
    </div>
  );
}
