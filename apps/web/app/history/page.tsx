import type { Metadata } from "next";
import { Suspense } from "react";
import { HistoryView } from "@/components/insights/history-view";
import { NoticePage } from "@/components/ui/notice-page";

export const metadata: Metadata = { title: "Sessions" };

export default function HistoryPage() {
  return (
    <Suspense fallback={<NoticePage title="Opening your records" busy />}>
      <HistoryView />
    </Suspense>
  );
}
