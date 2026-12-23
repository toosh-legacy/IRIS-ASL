"use client";

import { useState } from "react";
import { RequestError, api } from "@/lib/api";
import type { Meeting } from "@/lib/types";
import { MOODS } from "./moods";

/** One tap, optional, and the patient can take it back. Nothing else in the app guesses a mood. */
export function CheckIn({ meeting, onChanged }: { meeting: Meeting; onChanged: () => void }) {
  const [chosen, setChosen] = useState(meeting.checkin);
  /** What the server has. "Shared" is only said once it is true. */
  const [saved, setSaved] = useState(meeting.checkin);
  const [problem, setProblem] = useState<string | null>(null);
  async function choose(rating: number | null) {
    setChosen(rating);
    setProblem(null);
    try {
      await api(`/meetings/${meeting.id}/checkin`, { body: { rating } });
      setSaved(rating);
      onChanged();
    } catch (cause) {
      setChosen(saved);
      setProblem(cause instanceof RequestError ? cause.message : "That was not saved. Try again.");
    }
  }
  return (
    <section aria-labelledby="checkin-title">
      <h2 id="checkin-title" className="text-xl font-semibold">
        How are you today?
      </h2>
      <p className="mt-1 max-w-prose text-ink-2">
        Optional. {meeting.therapist_name} sees your answer with this meeting. Tap it again to take it back.
      </p>
      <div role="group" aria-labelledby="checkin-title" className="mt-4 grid grid-cols-5 gap-2 sm:max-w-xl">
        {MOODS.map(({ rating, word, Icon, weight }) => {
          const on = chosen === rating;
          return (
            <button
              key={rating}
              type="button"
              aria-pressed={on}
              onClick={() => choose(on ? null : rating)}
              className={`flex min-h-22 touch-manipulation flex-col items-center justify-center gap-1.5 rounded-control border-2 px-1 text-sm font-medium transition-[scale,background-color,border-color] duration-150 ease-out active:scale-[0.97] ${
                on ? "border-mint-deep bg-mint/30" : "border-paper-line bg-white hover:border-ink-2"
              }`}
            >
              <Icon aria-hidden size={32} weight={weight} />
              {word}
            </button>
          );
        })}
      </div>
      <p role="status" className="mt-2 text-[0.9375rem] text-ink-2">
        {problem ?? (chosen && chosen === saved ? "Shared with your therapist." : "")}
      </p>
    </section>
  );
}
