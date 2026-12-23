import type { Metadata } from "next";
import { JoinHandoff } from "@/components/meeting/join-handoff";

export const metadata: Metadata = { title: "Opening the session" };

export default function Page() {
  return <JoinHandoff />;
}
