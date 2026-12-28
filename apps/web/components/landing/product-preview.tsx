import { ChartLineUp, FilmSlate, Microphone, PhoneDisconnect, Subtitles, VideoCamera } from "@phosphor-icons/react/dist/ssr";
import { type Felt, FeelingLine } from "@/components/insights/feeling-line";

const felt = (value: string, direction: number, at: number): Felt => ({
  at,
  text: "",
  point: { utterance_id: String(at), family: value, label: value, direction, energy: 0, value, origin: "said", why: [], because: [] },
});
const FELT = [felt("Worried", -1, 1), felt("Excluded", -1, 2), felt("Proud", 1, 3), felt("Relieved", 1, 4)];
const BAR = [
  [Microphone, "Mute", "bg-line"],
  [VideoCamera, "Stop video", "bg-line"],
  [Subtitles, "CC", "bg-mint/20 text-mint"],
  [ChartLineUp, "Insights", "bg-mint/20 text-mint"],
  [PhoneDisconnect, "End", "bg-stop text-slate"],
] as const;

/** The therapist's side of a call in miniature. A picture, not a control. */
export function ProductPreview() {
  return (
    <div role="group" aria-label="Fictional example of a call" className="dark-surface overflow-hidden rounded-panel bg-slate text-paper">
      <div className="grid lg:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="flex flex-col">
          <div className="relative flex min-h-64 flex-1 flex-col items-center justify-center gap-3 bg-panel-2 sm:min-h-80">
            <p className="absolute top-4 left-4 inline-flex items-center gap-2 text-sm text-amber">
              <FilmSlate aria-hidden size={16} />
              Fictional example, simulated captions
            </p>
            <span aria-hidden className="grid size-24 place-content-center rounded-full bg-mint text-4xl font-semibold text-slate">
              JV
            </span>
            <p className="text-lg font-semibold">Jordan Vale</p>
          </div>
          <p className="px-5 py-6 text-center text-xl leading-8">
            <span className="mr-2 font-semibold text-mint">Jordan Vale</span>
            Today I felt relieved because a colleague shared the slides ahead of time.
          </p>
        </div>
        <div className="border-t border-line bg-panel-2 p-5 lg:border-t-0 lg:border-l">
          <p className="text-sm text-mist">Feeling now</p>
          <p className="mt-1 text-3xl font-semibold">Relieved</p>
          <p className="mt-6 mb-2 text-sm text-mist">This call</p>
          <FeelingLine felt={FELT} />
          <p className="mt-6 text-sm text-mist">Said before, 29 Nov 2026</p>
          <p className="mt-1 leading-6">“I felt excluded when I could not see the materials and the interpreter at the same time.”</p>
        </div>
      </div>
      <ul aria-hidden className="flex items-start justify-center gap-3 border-t border-line bg-panel-2 px-2 py-3 text-xs font-medium sm:gap-5">
        {BAR.map(([Icon, label, tone]) => (
          <li key={label} className="flex w-14 flex-col items-center gap-1 whitespace-nowrap">
            <span className={`grid size-11 place-content-center rounded-full ${tone}`}>
              <Icon size={22} />
            </span>
            {label}
          </li>
        ))}
      </ul>
    </div>
  );
}
