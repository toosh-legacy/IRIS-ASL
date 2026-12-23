import type { Metadata, Viewport } from "next";
import { MeetingPage } from "@/components/meeting/meeting-page";

export const metadata: Metadata = { title: "Session" };
/** Full-bleed on phones; the header and controls pad themselves away from the notch and home bar. */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  themeColor: "#121c22",
};

export default async function Page({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params;
  return <MeetingPage sessionId={sessionId} />;
}
