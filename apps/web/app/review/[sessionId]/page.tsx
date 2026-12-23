import type { Metadata } from "next";
import { ReviewView } from "@/components/evidence/review-view";

export const metadata: Metadata = { title: "Session review" };

export default async function ReviewPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = await params;
  return <ReviewView sessionId={sessionId} />;
}
