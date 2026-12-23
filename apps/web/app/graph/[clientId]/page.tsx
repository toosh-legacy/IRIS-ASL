import type { Metadata } from "next";
import { Suspense } from "react";
import { GraphView } from "@/components/evidence/graph-view";
import { NoticePage } from "@/components/ui/notice-page";

export const metadata: Metadata = { title: "EvidenceChain" };

export default async function GraphPage({ params }: { params: Promise<{ clientId: string }> }) {
  const { clientId } = await params;
  return (
    <Suspense fallback={<NoticePage title="Opening the evidence" busy />}>
      <GraphView clientId={clientId} />
    </Suspense>
  );
}
