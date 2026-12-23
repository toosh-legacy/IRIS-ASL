import { CheckCircle, FilmStrip, Hourglass, PencilSimple, Prohibit } from "@phosphor-icons/react/dist/ssr";
import type { Evidence } from "@/lib/types";
import { KIND_LABEL, formatClock, formatDate, markSpans, timeLabel, verificationLabel } from "./format";

/** Status is always icon, word and colour together. `dark` picks the shades that pass AA on slate. */
export function VerificationStatus({
  record,
  dark = false,
}: {
  record: Pick<Evidence, "verification" | "corrected">;
  dark?: boolean;
}) {
  const good = record.verification === "confirmed";
  const Icon =
    record.verification === "rejected" ? Prohibit : record.corrected ? PencilSimple : good ? CheckCircle : Hourglass;
  const tone = good ? (dark ? "text-mint" : "text-mint-deep") : dark ? "text-amber" : "text-amber-deep";
  return (
    <span className={`inline-flex items-center gap-1.5 text-sm font-medium ${tone}`}>
      <Icon aria-hidden size={16} />
      {verificationLabel(record)}
    </span>
  );
}

/** The signer's exact words, with the cited spans underlined. */
export function Quote({ text, spans = [], dark = false }: { text: string; spans?: string[]; dark?: boolean }) {
  return (
    <q className="[quotes:'\201C'_'\201D']">
      {markSpans(text, spans).map((part, index) =>
        part.marked ? (
          <mark
            key={index}
            className={`bg-transparent text-inherit underline decoration-2 underline-offset-4 ${dark ? "decoration-mint" : "decoration-mint-deep"}`}
          >
            {part.text}
          </mark>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </q>
  );
}

export function EvidenceDetail({ evidence, dark = false }: { evidence: Evidence; dark?: boolean }) {
  const soft = dark ? "text-mist" : "text-ink-2";
  const line = dark ? "border-line" : "border-paper-line";
  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <blockquote className="text-xl leading-8 [overflow-wrap:anywhere]">
          <Quote text={evidence.text} spans={evidence.items.map((item) => item.source_span)} dark={dark} />
        </blockquote>
        <p className={`text-sm ${soft}`}>
          {evidence.speaker === "client" ? "Said by the signer" : "Said by the therapist"} in {evidence.session_label},{" "}
          <time dateTime={evidence.occurred_at}>{formatDate(evidence.occurred_at)}</time>, at{" "}
          <span className="tabular-nums">{formatClock(evidence.t_start_ms)}</span>
        </p>
        <VerificationStatus record={evidence} dark={dark} />
      </div>

      {evidence.topic || evidence.items.length ? (
        <dl className={`divide-y border-y text-[0.9375rem] ${line} ${dark ? "divide-line" : "divide-paper-line"}`}>
          {evidence.topic ? (
            <div className="grid grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)] [overflow-wrap:anywhere] gap-3 py-3">
              <dt className={soft}>Topic</dt>
              <dd>{evidence.topic}</dd>
            </div>
          ) : null}
          {evidence.items.map((item) => (
            <div key={item.id} className="grid grid-cols-[minmax(0,8.5rem)_minmax(0,1fr)] [overflow-wrap:anywhere] gap-3 py-3">
              <dt className={soft}>{KIND_LABEL[item.kind]}</dt>
              <dd className="min-w-0 [overflow-wrap:anywhere]">
                {item.value}
                <span className={`block text-sm ${soft}`}>
                  From <q className="[quotes:'\201C'_'\201D']">{item.source_span}</q>, {timeLabel(item.time_context)}
                  {item.subject === "other" ? ", about someone else" : ""}
                  {item.verification === "candidate" ? ". Candidate, not confirmed" : ""}
                </span>
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      <p className={`flex items-start gap-2 text-sm ${soft}`}>
        <FilmStrip aria-hidden size={18} className="mt-px shrink-0" />
        {evidence.source_clip_available
          ? "The signer chose to keep a clip of this line with the session."
          : `Source clip not retained. ${
              evidence.verification === "confirmed"
                ? "The approved text above is the record."
                : "This line is a caption the signer has not reviewed, and it is not saved."
            }`}
      </p>
    </div>
  );
}
