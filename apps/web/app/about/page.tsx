import type { Metadata } from "next";
import Link from "next/link";
import { EvidenceDetail } from "@/components/evidence/evidence-detail";
import { EARLIER } from "@/components/landing/example-data";
import { ProductPreview } from "@/components/landing/product-preview";
import { ServerMode } from "@/components/landing/server-mode";
import { buttonClass } from "@/components/ui/button";

export const metadata: Metadata = { title: "How it works" };

const openPortal = (
  <Link href="/" className={buttonClass("solid")}>
    Open the portal
  </Link>
);
const wrap = "mx-auto w-full max-w-[84rem] px-5 sm:px-8";
const h2 = "text-3xl leading-tight font-semibold tracking-[-0.015em] sm:text-4xl";
const navLink = "inline-flex min-h-11 items-center px-3 underline-offset-4 hover:underline";

const SOURCING = [
  [
    "Confirmed lines only",
    "A caption is kept after the signer confirms or corrects it, and only if they have allowed saving.",
  ],
  [
    "One person's history",
    "Search covers this patient's approved lines. Records from other patients are never searched or compared.",
  ],
  [
    "Stated feelings",
    "A feeling is listed when the signer says it in words. Faces, gaze and signing speed are never read for emotion.",
  ],
  ["No forced match", "When no earlier line fits the topic, the panel says so and stays empty."],
];
const CONTROL = [
  ["Confirm, correct or delete a caption", "Their own lines, at any time", "Their own lines, at any time"],
  ["Choose what is saved", "Captions and memory search, each with its own switch", "Their own captions"],
  [
    "Stop live processing",
    "Yes. Only the person who stopped it can allow it again",
    "Yes. Only the person who stopped it can allow it again",
  ],
  ["See earlier lines", "Every line of theirs that was saved", "Approved lines, from sessions where the signer allows it"],
  ["Write notes and a summary", "No", "Yes, and each drafted line cites its source"],
];
const MODES = [
  ["Captions", "Prepared text that plays like a conversation", "Sign-Speak IRIS 5 recognises signing as it happens"],
  [
    "Camera video",
    "Goes to the other person in the call, never to a caption service",
    "Also goes to Sign-Speak while captions are on, after consent",
  ],
  ["What it needs", "Nothing. No account and no key", "A Sign-Speak key on the server and a consenting signer"],
  [
    "On screen",
    "Labelled as simulated the whole time",
    "Labelled as live. If recognition fails, the session says so and never swaps in demo captions",
  ],
];

export default function LandingPage() {
  return (
    <>
      <a
        href="#content"
        className="sr-only z-50 bg-slate px-4 py-3 text-paper focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <header className={`${wrap} flex min-h-18 items-center justify-between`}>
        <Link href="/" className="inline-flex min-h-11 items-center text-xl font-semibold">
          SignMind
        </Link>
        <nav aria-label="Main" className="-mr-3 flex">
          <a href="#sources" className={`${navLink} max-md:hidden`}>
            Sources
          </a>
          <a href="#control" className={`${navLink} max-md:hidden`}>
            Control
          </a>
          <a href="#modes" className={`${navLink} max-md:hidden`}>
            Demo and live
          </a>
          <Link href="/login" className={navLink}>
            Sign in
          </Link>
        </nav>
      </header>

      <main id="content">
        <section className={`${wrap} pt-8 pb-20 sm:pt-12 lg:pb-28`}>
          <div className="grid grid-cols-[minmax(0,1fr)] gap-x-20 gap-y-6 [overflow-wrap:anywhere] lg:grid-cols-2 lg:items-end">
            <h1 className="max-w-[17ch] text-[2.375rem] leading-[1.08] font-semibold tracking-[-0.025em] sm:text-5xl lg:text-[3.5rem]">
              Captioned video calls for Deaf signers and therapists
            </h1>
            <div>
              <p className="mb-6 max-w-[54ch] text-lg leading-7 text-ink-2">
                SignMind turns ASL into English captions during the call. Beside them, the therapist sees what the
                signer has said before on the same topic, with the exact words, session and date.
              </p>
              {openPortal}
              <p className="mt-4 text-[0.9375rem] text-ink-2">
                A hackathon prototype with fictional people. Not for clinical use.
              </p>
            </div>
          </div>
          <div className="mt-10 lg:mt-12">
            <ProductPreview />
          </div>
        </section>

        <section id="sources" aria-labelledby="sources-title" className="bg-paper-2">
          <div className={`${wrap} grid grid-cols-[minmax(0,1fr)] gap-x-20 gap-y-12 py-20 [overflow-wrap:anywhere] lg:grid-cols-2 lg:py-28`}>
            <div>
              <h2 id="sources-title" className={h2}>
                Every insight opens the words it came from
              </h2>
              <dl className="mt-8 space-y-6">
                {SOURCING.map(([term, detail]) => (
                  <div key={term}>
                    <dt className="text-lg font-semibold">{term}</dt>
                    <dd className="mt-1 max-w-[58ch] leading-7 text-ink-2">{detail}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <div className="self-start rounded-panel border border-paper-line bg-paper p-6 sm:p-8">
              <h3 className="mb-6 flex flex-wrap justify-between gap-x-6 font-semibold">
                Source
                <span className="font-normal text-amber-deep">Fictional example</span>
              </h3>
              <EvidenceDetail evidence={EARLIER[1]} />
            </div>
          </div>
        </section>

        <section id="control" aria-labelledby="control-title" className={`${wrap} py-20 lg:py-28`}>
          <h2 id="control-title" className={h2}>
            The signer controls the signer&apos;s words
          </h2>
          <p className="mt-4 max-w-[62ch] text-lg leading-7 text-ink-2">
            The therapist can ask for a line to be checked, but can&apos;t change it. Deleting a line also removes
            everything drawn from it.
          </p>
          <Comparison labelledBy="control-title" heads={["Action", "Signer", "Therapist"]} rows={CONTROL} />
        </section>

        <section id="modes" aria-labelledby="modes-title" className="bg-paper-2">
          <div className={`${wrap} py-20 lg:py-28`}>
            <h2 id="modes-title" className={h2}>
              Demo mode is simulated, live mode is not
            </h2>
            <Comparison labelledBy="modes-title" heads={["", "Demo mode", "Live mode"]} rows={MODES} />
            <ServerMode />
          </div>
        </section>

        <section
          aria-labelledby="limits-title"
          className={`${wrap} grid grid-cols-[minmax(0,1fr)] gap-x-20 gap-y-10 py-20 lg:grid-cols-2 lg:py-28`}
        >
          <div>
            <h2 id="limits-title" className={h2}>
              Captions add to an interpreter
            </h2>
            <p className="mt-4 max-w-[58ch] text-lg leading-7 text-ink-2">
              Machine captions make mistakes. They supplement a qualified human interpreter and do not replace one.
            </p>
          </div>
          <div className="space-y-6">
            <p className="max-w-[58ch] leading-7">
              SignMind is not for clinical use. It does not diagnose, score risk, recommend treatment or watch for
              emergencies. The therapist decides what the words mean. Please don&apos;t enter anything about a real
              person.
            </p>
            {openPortal}
          </div>
        </section>
      </main>

      <footer className="border-t border-paper-line">
        <div
          className={`${wrap} flex flex-wrap items-center justify-between gap-x-8 gap-y-2 py-6 text-[0.9375rem] text-ink-2`}
        >
          <p>SignMind, built for the IRIS 5 Hackathon by Sign-Speak</p>
          <p>All people and sessions shown are fictional</p>
        </div>
      </footer>
    </>
  );
}

/** A real table that stacks into labelled rows on a phone. */
function Comparison({ labelledBy, heads, rows }: { labelledBy: string; heads: string[]; rows: string[][] }) {
  return (
    <table aria-labelledby={labelledBy} className="mt-10 block w-full text-left md:table md:table-fixed">
      <thead className="sr-only md:not-sr-only md:table-header-group">
        <tr>
          {heads.map((head, index) =>
            head ? (
              <th key={index} scope="col" className="pb-3 text-lg font-semibold">
                {head}
              </th>
            ) : (
              <td key={index} />
            ),
          )}
        </tr>
      </thead>
      <tbody className="block md:table-row-group">
        {rows.map(([name, ...cells]) => (
          <tr key={name} className="block border-t border-[#b9c5c0] py-5 md:table-row">
            <th
              scope="row"
              className="block pr-8 pb-2 align-top text-lg leading-7 font-semibold md:table-cell md:py-5 md:text-base"
            >
              {name}
            </th>
            {cells.map((cell, index) => (
              <td key={index} className="block pr-8 align-top leading-7 text-ink-2 not-last:mb-2 md:table-cell md:py-5">
                <span aria-hidden className="block text-[0.9375rem] font-medium text-ink md:hidden">
                  {heads[index + 1]}
                </span>
                {cell}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
