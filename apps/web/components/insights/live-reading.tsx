"use client";

import { ArrowUpRight, Question } from "@phosphor-icons/react";
import { formatDate } from "@/components/evidence/format";
import { ChipLabel, chipClass } from "@/components/story/chip";
import type { Reading } from "@/lib/types";
import { useApi } from "./use-api";

/**
 * A quiet guess for the therapist while the call goes on: what the latest line suggests, and how it
 * fits what was said before. It is never read aloud, never shown to the signer, and it never guesses
 * without the wording and the story pointing the same way.
 */
export function LiveReading({
  sessionId,
  version,
  onOpenSource,
}: {
  sessionId: string;
  version: number;
  onOpenSource: (utteranceId: string) => void;
}) {
  const reading = useApi<Reading>(`/sessions/${sessionId}/reading`, version, true);
  if (reading.error) {
    return (
      <p className="text-[0.9375rem] text-mist">
        This did not load. {reading.error.message}{" "}
        <button type="button" onClick={reading.reload} className="min-h-11 text-paper underline underline-offset-4">
          Try again
        </button>
      </p>
    );
  }
  const data = reading.data;
  if (!data || !data.utterance_id) {
    return <p className="text-[0.9375rem] text-mist">A suggestion appears here once the wording and the story agree.</p>;
  }
  return (
    <div className="space-y-4">
      <div>
        <p className="text-sm text-mist">From “{data.text.length > 90 ? `${data.text.slice(0, 90)}…` : data.text}”</p>
        {data.points.length ? (
          <ul className="mt-2 flex flex-wrap gap-2">
            {data.points.map((point) => (
              <li key={point.value} className={`flex items-center gap-1 rounded-control border px-2 py-0.5 text-[0.9375rem] font-medium ${chipClass(point)}`}>
                <ChipLabel point={point} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1.5 flex items-center gap-1.5 text-[0.9375rem] text-mist">
            <Question aria-hidden size={16} />
            Nothing suggested for this line.
          </p>
        )}
        {data.points.some((point) => point.origin === "suggested") ? (
          <ul className="mt-2 space-y-1 text-sm text-mist">
            {data.points
              .find((point) => point.origin === "suggested")!
              .why.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
          </ul>
        ) : null}
      </div>
      {data.links.length ? (
        <div>
          <h4 className="mb-1.5 text-sm font-semibold text-mist">Before this</h4>
          <ul className="space-y-2">
            {data.links.map((link) => (
              <li key={link.utterance_id + link.lens}>
                <button
                  type="button"
                  onClick={() => onOpenSource(link.utterance_id)}
                  className="group flex w-full items-start gap-1.5 text-left text-[0.9375rem]"
                >
                  <ArrowUpRight aria-hidden size={14} className="mt-1 shrink-0" />
                  <span>
                    <span className="block font-medium">{link.meaning}</span>
                    <span className="block text-mist underline-offset-4 group-hover:underline">
                      {formatDate(link.occurred_at)}: {link.text}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {data.wants.length ? (
        <div>
          <h4 className="mb-1.5 text-sm font-semibold text-mist">Still open, from before</h4>
          <ul className="space-y-1 text-[0.9375rem] text-mist">
            {data.wants.slice(0, 3).map((want) => (
              <li key={want.utterance_id}>{want.title}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
