import Link from "next/link";
import { buttonClass } from "@/components/ui/button";

export function TherapistOnly() {
  return (
    <div className="max-w-prose space-y-4">
      <h1 className="text-3xl font-semibold">This page is for the therapist</h1>
      <p className="text-ink-2">Your calls and everything shared with you are on your own pages.</p>
      <Link href="/portal" className={buttonClass("solid")}>
        Go to your home page
      </Link>
    </div>
  );
}
