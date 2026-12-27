"use client";

import { ArrowRight, Flag, Star } from "@phosphor-icons/react";
import Link from "next/link";
import { useState } from "react";
import { Quote } from "@/components/evidence/evidence-detail";
import { formatDate } from "@/components/evidence/format";
import { inputClass } from "@/components/insights/page-shell";
import { Button } from "@/components/ui/button";
import { RequestError, api } from "@/lib/api";
import type { Evidence, LensLink, Moment, StoryPoint, Want } from "@/lib/types";
import { ChipLabel, chipClass } from "./chip";

/** One line: what was said, the feeling on it, what it is called, and what each link to it means. */
export function Detail({
  clientId,
  line,
  points,
  moment,
  want,
  open,
  links,
  lines,
  onPick,
  onChanged,
}: {
  clientId: string;
  line: Evidence;
  points: StoryPoint[];
  moment: Moment | null;
  /** This line is something they said they want. */
  want: Want | null;
  /** Wants said before this line that are open, or that this line met. */
  open: Want[];
  links: LensLink[];
  lines: Map<string, Evidence>;
  onPick: (id: string) => void;
  onChanged: () => void;
}) {
  const [naming, setNaming] = useState<"moments" | "wants" | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const guess = points.find((point) => point.origin !== "said");
  const own = moment?.by === "therapist" ? moment : null;

  async function save(path: string, options: { method: string; body?: unknown }, done: string, id = line.utterance_id) {
    setBusy(true);
    try {
      await api(`/clients/${clientId}/${path}/${id}`, options);
      setNote(done);
      setNaming(null);
      onChanged();
    } catch (cause) {
      setNote(cause instanceof RequestError ? cause.message : "That was not saved. Try again.");
    }
    setBusy(false);
  }
  const decide = (accepted: boolean) =>
    save("tones", { method: "PUT", body: { family: guess!.family, accepted } }, accepted ? "Kept." : "Removed. The line stays saved.");

  return (
    <div className="space-y-5">
      <div>
        {own ? (
          <h3 className="mb-1 flex items-start gap-2 text-lg leading-snug font-semibold">
            <Flag aria-hidden size={18} weight="fill" className="mt-1 shrink-0" />
            {own.title}
          </h3>
        ) : null}
        <p className="text-lg leading-7 [overflow-wrap:anywhere]">
          <Quote text={line.text} spans={line.items.filter((item) => points.some((p) => p.origin === "said" && p.value === item.value)).map((item) => item.source_span)} />
        </p>
        <Link href={`/review/${line.session_id}`} className="inline-flex min-h-9 items-center text-[0.9375rem] text-mint-deep underline underline-offset-4">
          {formatDate(line.occurred_at)}, {line.session_label}
        </Link>
        {points.length ? (
          <ul className="mt-2 flex flex-wrap gap-2">
            {points.map((point) => (
              <li key={point.value} className={`flex items-center gap-1 rounded-control border px-2 py-0.5 text-[0.9375rem] font-medium ${chipClass(point)}`}>
                <ChipLabel point={point} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-[0.9375rem] text-ink-2">No feeling was said in this line.</p>
        )}
      </div>

      {guess ? (
        <div className="border-t border-paper-line pt-4 text-[0.9375rem]">
          <h4 className="font-semibold">{guess.origin === "accepted" ? "You kept this suggestion" : "Suggested, not said"}</h4>
          <ul className="mt-1 space-y-1 text-ink-2">
            {guess.why.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            {guess.origin === "suggested" ? (
              <Button variant="solid" disabled={busy} onClick={() => decide(true)}>
                Keep it
              </Button>
            ) : null}
            <Button disabled={busy} onClick={() => decide(false)}>
              Remove it
            </Button>
          </div>
        </div>
      ) : null}

      <div className="border-t border-paper-line pt-4">
        <h4 className="font-semibold">What this line connects to</h4>
        {links.length ? (
          <ul className="mt-2 space-y-3">
            {links.map((link) => {
              const after = link.from_utterance_id === line.utterance_id;
              const other = lines.get(after ? link.to_utterance_id : link.from_utterance_id);
              return other ? (
                <li key={link.from_utterance_id + link.to_utterance_id}>
                  <button type="button" onClick={() => onPick(other.utterance_id)} className="group w-full text-left">
                    <span className="block font-medium">{link.meaning}</span>
                    <span className="mt-0.5 flex items-start gap-2 text-[0.9375rem] text-ink-2 underline-offset-4 group-hover:underline">
                      <ArrowRight aria-hidden size={16} className={`mt-1 shrink-0 ${after ? "" : "rotate-180"}`} />
                      <span className="[overflow-wrap:anywhere]">
                        {after ? "Then" : "Before"}, {formatDate(other.occurred_at)}: {other.text}
                      </span>
                    </span>
                  </button>
                </li>
              ) : null;
            })}
          </ul>
        ) : (
          <p className="mt-1 text-[0.9375rem] text-ink-2">Nothing in this lens.</p>
        )}
      </div>

      <div className="border-t border-paper-line pt-4">
        {naming ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const title = String(new FormData(event.currentTarget).get("title")).trim();
              if (!title) return;
              if (naming === "moments") void save("moments", { method: "PUT", body: { title } }, "Moment named.");
              else void save("wants", { method: "PUT", body: { title, met_by: want?.met_by ?? null } }, "Want saved.");
            }}
            className="space-y-3"
          >
            <label className="grid gap-1.5 font-medium">
              {naming === "moments" ? "Name this moment" : "What do they want?"}
              <input name="title" required maxLength={120} defaultValue={naming === "moments" ? own?.title : want?.title} autoFocus className={`${inputClass} font-normal`} />
            </label>
            <div className="flex gap-2">
              <Button type="submit" variant="solid" disabled={busy}>
                Save name
              </Button>
              <Button onClick={() => setNaming(null)}>Cancel</Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => setNaming("moments")}>
              <Flag aria-hidden size={18} />
              {own ? "Rename this moment" : "Mark as a key moment"}
            </Button>
            {own ? (
              <Button variant="ghost" disabled={busy} onClick={() => save("moments", { method: "DELETE" }, "No longer a key moment.")}>
                Unmark
              </Button>
            ) : null}
            <Button onClick={() => setNaming("wants")}>
              <Star aria-hidden size={18} />
              {want ? "Rename this want" : "Mark as something they want"}
            </Button>
            {want ? (
              <Button variant="ghost" disabled={busy} onClick={() => save("wants", { method: "DELETE" }, "No longer a want.")}>
                Remove the want
              </Button>
            ) : null}
          </div>
        )}
        {open.length ? (
          <fieldset className="mt-4" disabled={busy}>
            <legend className="font-medium">Did a want come true here?</legend>
            {open.map((one) => (
              <label key={one.utterance_id} className="flex min-h-9 cursor-pointer items-center gap-2 text-[0.9375rem]">
                <input
                  type="checkbox"
                  className="size-4 shrink-0 accent-mint-deep"
                  checked={one.met_by === line.utterance_id}
                  onChange={(event) =>
                    save("wants", { method: "PUT", body: { title: one.title, met_by: event.target.checked ? line.utterance_id : null } }, event.target.checked ? "Marked as come true." : "Open again.", one.utterance_id)
                  }
                />
                {one.title}
              </label>
            ))}
          </fieldset>
        ) : null}
        <p role="status" className="mt-2 text-[0.9375rem] empty:hidden">
          {note}
        </p>
      </div>
    </div>
  );
}
