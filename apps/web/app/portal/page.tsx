import type { Metadata } from "next";
import { PortalHome } from "@/components/portal/home";

export const metadata: Metadata = { title: "Home" };

export default function Page() {
  return <PortalHome />;
}
