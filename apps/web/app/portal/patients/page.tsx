import type { Metadata } from "next";
import { PatientsPage } from "@/components/patients/patients";

export const metadata: Metadata = { title: "Patients" };

export default function Page() {
  return <PatientsPage />;
}
