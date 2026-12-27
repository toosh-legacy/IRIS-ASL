/** One date style everywhere. The day is the reader's local day. */
export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Date not recorded";
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** Position inside a session, for example 5:12 or 1:02:09. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}` : `${minutes}:${seconds}`;
}

export interface QuotePart {
  text: string;
  marked: boolean;
}
/** Splits a quote around the exact spans its context items cite. Spans that are not verbatim are ignored. */
export function markSpans(text: string, spans: string[]): QuotePart[] {
  const covered = new Array<boolean>(text.length).fill(false);
  for (const span of spans) {
    const at = span ? text.indexOf(span) : -1;
    if (at >= 0) covered.fill(true, at, at + span.length);
  }
  const parts: QuotePart[] = [];
  for (let start = 0; start < text.length;) {
    let end = start + 1;
    while (end < text.length && covered[end] === covered[start]) end++;
    parts.push({ text: text.slice(start, end), marked: covered[start] });
    start = end;
  }
  return parts;
}
