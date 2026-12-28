import type { Metadata } from "next";
import { InvitePage } from "@/components/patients/invite-page";

export const metadata: Metadata = { title: "Your invitation", robots: { index: false } };

export default function Page() {
  return <InvitePage />;
}
