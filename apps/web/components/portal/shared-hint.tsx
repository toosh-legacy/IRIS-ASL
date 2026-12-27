import Link from "next/link";
import { buttonClass } from "@/components/ui/button";

export function TherapistHint() {
  return (
    <div className="max-w-prose space-y-4">
      <h1 className="text-3xl font-semibold">This page is for patients</h1>
      <p className="text-ink-2">What you shared with someone is on their page, under Published records.</p>
      <Link href="/portal/patients" className={buttonClass("solid")}>
        Go to your patients
      </Link>
    </div>
  );
}
