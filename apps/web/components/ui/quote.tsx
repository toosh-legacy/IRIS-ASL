import { markSpans } from "@/lib/format";

/** The signer's exact words, with the ones that matter underlined. */
export function Quote({ text, spans = [] }: { text: string; spans?: string[] }) {
  return (
    <q className="[quotes:'\201C'_'\201D']">
      {markSpans(text, spans).map((part, index) =>
        part.marked ? (
          <mark key={index} className="bg-transparent text-inherit underline decoration-mint-deep decoration-2 underline-offset-4">
            {part.text}
          </mark>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </q>
  );
}
