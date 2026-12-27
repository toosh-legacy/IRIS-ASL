import Link from "next/link";
import { DemoDoors } from "@/components/portal/demo-doors";
import { buttonClass } from "@/components/ui/button";
import { Mascot } from "./mascot";
import { ProductPreview } from "./product-preview";

const wrap = "mx-auto w-full max-w-[76rem] px-5 sm:px-8";
const h2 = "max-w-[24ch] text-3xl leading-tight font-semibold tracking-[-0.015em] sm:text-4xl";
const navLink = "inline-flex min-h-11 items-center px-3 underline-offset-4 hover:underline";
const source = "text-mint-deep underline underline-offset-4";

const STEPS = [
  ["Meet face to face", "A video call that fills the screen. Hands and faces stay in view, and captions sit below them."],
  ["Read along", "ASL becomes English captions. The signer confirms or corrects a line before it is kept."],
  ["Pick up where you left off", "The therapist sees what was said before on the same matter, with the date and the exact words."],
  ["Take it with you", "Plans and notes the therapist shares wait in the patient's portal, beside the next meeting."],
];

/** Every number here is quoted from the page it links to. Change one only with its source open. */
const PROBLEM = [
  {
    figure: "63%",
    text: "of 71 Deaf adults surveyed across the U.S. screened positive for a current mental health problem.",
    from: "Aldalur and others, Psychiatric Services, 2025",
    href: "https://pmc.ncbi.nlm.nih.gov/articles/PMC11961328/",
  },
  {
    figure: "31%",
    text: "of those people were in treatment. Few culturally relevant options nearby was the barrier they named most.",
    from: "The same survey",
    href: "https://pmc.ncbi.nlm.nih.gov/articles/PMC11961328/",
  },
  {
    figure: "No shared language",
    text: "was the provider barrier 16 Deaf trauma survivors raised most, along with interpreters who were never provided.",
    from: "Anderson and others, Psychological Trauma, 2016",
    href: "https://pmc.ncbi.nlm.nih.gov/articles/PMC5313329/",
  },
];
const ANSWER = [
  ["100%", "of feelings and links shown open the exact line, meeting and date behind them."],
  ["0", "feelings guessed from a face, a hand or signing speed. Only what the signer said counts."],
  ["1", "person decides what is saved, corrected or deleted: the one who signed it."],
];
const VALUE = [
  ["For Deaf patients", "Less repeating yourself. Your words, your plans and your next call are in one place, and you decide what stays."],
  ["For therapists", "Arrive knowing what was said last time. Each drafted summary line cites its source, so checking it is quick."],
  ["For clinics", "Offer video sessions to signing patients next to your interpreters, with a record both people can check."],
];

export function HomePage() {
  return (
    <>
      <a
        href="#content"
        className="sr-only z-50 bg-slate px-4 py-3 text-paper focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
      >
        Skip to content
      </a>
      <header className={`${wrap} flex min-h-18 flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2`}>
        <p className="text-xl font-semibold">SignMind</p>
        <nav aria-label="Main" className="flex items-center gap-1">
          <a href="#how" className={`${navLink} max-md:hidden`}>
            How it helps
          </a>
          <a href="#why" className={`${navLink} max-md:hidden`}>
            Why it matters
          </a>
          <a href="#contact" className={`${navLink} max-md:hidden`}>
            Contact
          </a>
          <Link href="/login" className={buttonClass("solid")}>
            Get Started
          </Link>
        </nav>
      </header>

      <main id="content" className="[overflow-wrap:anywhere]">
        <section className={`${wrap} grid grid-cols-[minmax(0,1fr)] items-center gap-x-12 gap-y-10 pt-8 pb-16 md:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:pt-14 lg:pb-24`}>
          <div>
            <h1 className="max-w-[14ch] text-[2.75rem] leading-[1.04] font-semibold tracking-[-0.03em] sm:text-6xl lg:text-7xl">
              Therapy that sees what you say.
            </h1>
            <p className="mt-6 max-w-[42ch] text-lg leading-8 text-ink-2 sm:text-xl">
              Video sessions for Deaf signers and their therapists, with live captions and a memory in your own words.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/login" className={`${buttonClass("solid")} px-6! text-base!`}>
                Get Started
              </Link>
              <a href="#demo" className={`${buttonClass("quiet")} px-6! text-base!`}>
                Try the demo
              </a>
            </div>
          </div>
          <div className="mx-auto w-full max-w-md">
            <Mascot className="h-auto w-full" />
            <p className="mx-auto w-fit rounded-control bg-slate px-4 py-2 text-lg text-paper">Hi, I&apos;m Moss.</p>
          </div>
        </section>

        <section className={`${wrap} pb-20 lg:pb-28`} aria-label="What a session looks like">
          <ProductPreview />
        </section>

        <section id="how" aria-labelledby="how-title" className="bg-paper-2">
          <div className={`${wrap} py-20 lg:py-28`}>
            <h2 id="how-title" className={h2}>
              From the first hello to the next meeting
            </h2>
            <ol className="mt-10 grid gap-x-10 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map(([title, text]) => (
                <li key={title} className="border-t-2 border-mint-deep pt-4">
                  <h3 className="text-lg font-semibold">{title}</h3>
                  <p className="mt-2 leading-7 text-ink-2">{text}</p>
                </li>
              ))}
            </ol>
            <Link href="/about" className={`${source} mt-8 inline-flex min-h-11 items-center`}>
              How it works, in detail
            </Link>
          </div>
        </section>

        <section id="why" aria-labelledby="why-title" className={`${wrap} py-20 lg:py-28`}>
          <h2 id="why-title" className={h2}>
            Many Deaf people need support. Few get it in their language.
          </h2>
          <dl className="mt-10 grid gap-x-10 gap-y-10 md:grid-cols-3">
            {PROBLEM.map(({ figure, text, from, href }) => (
              <div key={figure} className="flex flex-col">
                <dt className={`flex min-h-16 items-end font-semibold tracking-[-0.03em] ${figure.length > 4 ? "text-3xl leading-tight" : "text-6xl leading-none"}`}>
                  {figure}
                </dt>
                <dd className="mt-4 leading-7">
                  {text}
                  <a href={href} className={`${source} mt-2 block text-[0.9375rem]`}>
                    {from}
                  </a>
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section aria-labelledby="answer-title" className="dark-surface bg-slate text-paper">
          <div className={`${wrap} py-20 lg:py-28`}>
            <h2 id="answer-title" className={h2}>
              What SignMind does about it
            </h2>
            <dl className="mt-10 grid gap-10 md:grid-cols-3">
              {ANSWER.map(([figure, text]) => (
                <div key={figure}>
                  <dt className="text-6xl leading-none font-semibold tracking-[-0.03em] text-mint">{figure}</dt>
                  <dd className="mt-4 max-w-[36ch] leading-7">{text}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-10 max-w-[62ch] leading-7 text-mist">
              These describe how the product is built. SignMind is a prototype and has not been tested with patients, so there are no
              results to report yet. It adds to a qualified interpreter and does not replace one.
            </p>
          </div>
        </section>

        <section aria-labelledby="value-title" className={`${wrap} py-20 lg:py-28`}>
          <h2 id="value-title" className={h2}>
            What it is worth, and to whom
          </h2>
          <dl className="mt-8">
            {VALUE.map(([who, text]) => (
              <div key={who} className="grid gap-x-10 gap-y-1 border-t border-paper-line py-6 md:grid-cols-[14rem_minmax(0,1fr)]">
                <dt className="text-lg font-semibold">{who}</dt>
                <dd className="max-w-[62ch] text-lg leading-8 text-ink-2">{text}</dd>
              </div>
            ))}
          </dl>
          <p className="max-w-[72ch] border-t border-paper-line pt-6 leading-7">
            Paperwork is a real cost: in a 2026 survey, 37% of burned-out clinicians said they spend six or more hours a week on
            non-clinical work.{" "}
            <a href="https://www.simplepractice.com/resource/2026-clinician-well-being-study/" className={source}>
              SimplePractice and Heard, 862 practitioners
            </a>
          </p>
        </section>

        <section id="contact" aria-labelledby="contact-title" className="bg-paper-2">
          <div className={`${wrap} grid gap-x-12 gap-y-6 py-20 md:grid-cols-2`}>
            <div>
              <h2 id="contact-title" className={h2}>
                Contact us
              </h2>
              <p className="mt-4 max-w-[46ch] text-lg leading-8 text-ink-2">
                Questions, ideas or a clinic that would like to talk? Write any time.
              </p>
            </div>
            <dl className="space-y-4 self-center text-lg">
              <div>
                <dt className="text-[0.9375rem] text-ink-2">Name</dt>
                <dd className="font-semibold">Tushaar</dd>
              </div>
              <div>
                <dt className="text-[0.9375rem] text-ink-2">Email</dt>
                <dd>
                  <a href="mailto:tushsood@gmail.com" className={`${source} inline-flex min-h-11 items-center font-semibold`}>
                    tushsood@gmail.com
                  </a>
                </dd>
              </div>
            </dl>
          </div>
        </section>

        <section id="demo" aria-labelledby="demo-title" className={`${wrap} grid grid-cols-[minmax(0,1fr)] gap-x-12 gap-y-8 py-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)] lg:py-28`}>
          <div>
            <h2 id="demo-title" className={h2}>
              Step inside
            </h2>
            <p className="mt-4 max-w-[40ch] text-lg leading-8 text-ink-2">Choose a side and look around. No account needed.</p>
          </div>
          <DemoDoors />
        </section>
      </main>

      <footer className="border-t border-paper-line">
        <div className={`${wrap} flex flex-wrap items-center justify-between gap-x-8 gap-y-2 py-6 text-[0.9375rem] text-ink-2`}>
          <p>SignMind, built for the IRIS 5 Hackathon by Sign-Speak</p>
          <p>A prototype. Not for clinical use</p>
        </div>
      </footer>
    </>
  );
}
