import type { Metadata } from "next";
import { Suspense } from "react";
import { PatientPage } from "@/components/patients/patient-page";
import { NoticePage } from "@/components/ui/notice-page";

export const metadata: Metadata = { title: "Patient" };

export default async function Page({ params }: { params: Promise<{ clientId: string }> }) {
  const { clientId } = await params;
  return (
    <Suspense fallback={<NoticePage title="Opening the patient's history" busy />}>
      <PatientPage clientId={clientId} />
    </Suspense>
  );
}
