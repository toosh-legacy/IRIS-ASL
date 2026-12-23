"use client";

import { HandWaving, MagnifyingGlass, Stop } from "@phosphor-icons/react";
import { useEffect, useId, useState } from "react";
import { Quote } from "@/components/evidence/evidence-detail";
import { formatClock, formatDate } from "@/components/evidence/format";
import { Button } from "@/components/ui/button";
import { RequestError, api } from "@/lib/api";
import { useStore } from "@/lib/session-store";
import type { Retrieval } from "@/lib/types";
import { inputClass } from "./page-shell";
import { QueryCapture } from "./query-capture";

export function MemorySearch({ clientId, own }: { clientId: string; own: boolean }) {
  const [query, setQuery] = useState("");
  const [signed] = useState(() => new QueryCapture(clientId));
  const capture = useStore(signed);
  const [search, setSearch] = useState<
    | { state: "idle" }
    | { state: "busy" }
    | { state: "error"; message: string }
    | { state: "done"; query: string; found: Retrieval }
  >({ state: "idle" });
  const id = useId();
  // Leaving the page counts as cancelling: camera off, server copy deleted.
  useEffect(() => signed.cancel, [signed]);

  async function run(text: string, source: "typed" | "asl") {
    if (!text.trim()) return;
    setSearch({ state: "busy" });
    try {
      const found = await api<Retrieval>(`/clients/${clientId}/memory/search`, {
        body: { query: text.trim(), source, confirmed: true },
      });
      setSearch({ state: "done", query: text.trim(), found });
    } catch (cause) {
      setSearch({
        state: "error",
        message: cause instanceof RequestError ? cause.message : "The search did not run. Try again.",
      });
    }
  }

  return (
    <section aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="text-xl font-semibold">
        {own ? "Search your saved lines" : "Search this patient's approved lines"}
      </h2>
      <form
        className="mt-4 flex flex-col gap-3 sm:flex-row"
        onSubmit={(event) => {
          event.preventDefault();
          void run(query, "typed");
        }}
      >
        <div className="flex-1">
          <label htmlFor={`${id}-query`} className="sr-only">
            Search approved records
          </label>
          <input
            id={`${id}-query`}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            maxLength={500}
            placeholder="A topic or a phrase, for example team meeting"
            className={inputClass}
          />
        </div>
        <div className="flex flex-wrap gap-3">
          <Button type="submit" variant="solid" disabled={!query.trim() || search.state === "busy"} className="flex-1">
            <MagnifyingGlass aria-hidden size={18} />
            {search.state === "busy" ? "Searching" : "Search"}
          </Button>
          <Button
            className="flex-1"
            aria-expanded={capture.step !== "idle"}
            onClick={capture.step === "idle" ? signed.ask : signed.cancel}
          >
            <HandWaving aria-hidden size={18} />
            Sign a search
          </Button>
        </div>
      </form>

      {capture.step !== "idle" ? (
        <div className="mt-4 rounded-panel border border-paper-line bg-white p-5">
          {capture.step === "consent" ? (
            <div className="max-w-prose space-y-4">
              <h3 className="font-semibold">Sign a search in ASL</h3>
              <p className="text-ink-2">
                Recognition runs only from Start until Finish. In live mode your camera video goes to Sign-Speak during
                that time. In demo mode a simulated phrase is used and no video is sent. Neither the video nor the
                phrase is saved, and you check the meaning before anything is searched.
              </p>
              <div className="flex flex-wrap gap-3">
                <Button variant="solid" onClick={signed.begin}>
                  Agree and start
                </Button>
                <Button variant="ghost" onClick={signed.cancel}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : null}
          {capture.step === "starting" ? (
            <div className="flex flex-wrap items-center gap-4">
              <p role="status">Starting recognition</p>
              <Button variant="ghost" onClick={signed.cancel}>
                Cancel
              </Button>
            </div>
          ) : null}
          {capture.step === "running" || capture.step === "finishing" ? (
            <div className="grid gap-5 sm:grid-cols-[16rem_1fr]">
              {capture.mode === "live" ? (
                <video
                  ref={(element) => {
                    if (element && element.srcObject !== capture.stream) element.srcObject = capture.stream;
                  }}
                  autoPlay
                  muted
                  playsInline
                  aria-label="Your camera"
                  className="aspect-video w-full -scale-x-100 rounded-control bg-slate object-cover"
                />
              ) : (
                <p className="flex aspect-video items-center justify-center rounded-control bg-panel p-4 text-center text-sm text-paper">
                  Demo mode. Simulated phrase, camera off.
                </p>
              )}
              <div className="flex flex-col items-start gap-4">
                <p
                  role="status"
                  className="text-lg leading-7 underline decoration-amber-deep decoration-dashed underline-offset-4"
                >
                  {capture.text || "Waiting for signing"}
                </p>
                <div className="mt-auto flex flex-wrap gap-3">
                  <Button variant="solid" onClick={signed.finish} disabled={capture.step === "finishing"}>
                    <Stop aria-hidden size={18} />
                    {capture.step === "finishing" ? "Finishing" : "Finish signing"}
                  </Button>
                  <Button variant="ghost" onClick={signed.cancel}>
                    Cancel
                  </Button>
                </div>
              </div>
            </div>
          ) : null}
          {capture.step === "review" ? (
            <form
              className="max-w-prose space-y-3"
              onSubmit={(event) => {
                event.preventDefault();
                setQuery(capture.text);
                signed.cancel();
                void run(capture.text, "asl");
              }}
            >
              <h3 className="font-semibold">Is this what you meant?</h3>
              <p className="text-ink-2">
                Nothing has been searched yet. Change the words if the meaning is off, or sign it again.
              </p>
              <label htmlFor={`${id}-meaning`} className="block font-medium">
                Your question
              </label>
              <textarea
                id={`${id}-meaning`}
                rows={2}
                maxLength={500}
                value={capture.text}
                onChange={(event) => signed.edit(event.target.value)}
                className={`${inputClass} py-2.5 leading-6`}
              />
              <div className="flex flex-wrap gap-3">
                <Button type="submit" variant="solid" disabled={!capture.text.trim()}>
                  Use this question
                </Button>
                <Button onClick={signed.begin}>Sign again</Button>
                <Button variant="ghost" onClick={signed.cancel}>
                  Cancel
                </Button>
              </div>
            </form>
          ) : null}
          {capture.step === "failed" ? (
            <div role="alert" className="max-w-prose space-y-4">
              <p>{capture.message}</p>
              <div className="flex flex-wrap gap-3">
                <Button onClick={signed.begin}>Sign again</Button>
                <Button variant="ghost" onClick={signed.cancel}>
                  Close
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      <div aria-live="polite">
        {search.state === "error" ? <p className="mt-4">{search.message}</p> : null}
        {search.state === "done" ? (
          <div className="mt-6">
            <div className="flex flex-wrap items-center justify-between gap-x-6">
              <h3 className="font-semibold">
                {search.found.results.length
                  ? `${search.found.results.length} approved ${search.found.results.length === 1 ? "line" : "lines"} for \u201C${search.query}\u201D`
                  : `No approved lines match \u201C${search.query}\u201D`}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setSearch({ state: "idle" });
                  setQuery("");
                }}
                className="min-h-11 text-[0.9375rem] underline underline-offset-4"
              >
                Clear search
              </button>
            </div>
            {search.found.results.length ? (
              <ul className="mt-2 border-t border-paper-line">
                {search.found.results.map((record) => (
                  <li key={record.utterance_id} className="border-b border-paper-line py-5">
                    <p className="max-w-[65ch] text-lg leading-7 [overflow-wrap:anywhere]">
                      <Quote text={record.quote} />
                    </p>
                    <p className="mt-1.5 text-[0.9375rem] text-ink-2">
                      {record.session_label}, {formatDate(record.occurred_at)}, at {formatClock(record.t_start_ms)}
                      {own ? "" : `. ${record.reason}`}
                    </p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1 max-w-prose text-ink-2">
                {own
                  ? "Only lines you confirmed are searched, and only from sessions where you allow memory search. All your saved lines are listed below."
                  : "Only lines the signer confirmed are searched, and only from sessions where they allow memory search. Try a word they used, such as a place or an event."}
              </p>
            )}
          </div>
        ) : null}
      </div>
    </section>
  );
}
