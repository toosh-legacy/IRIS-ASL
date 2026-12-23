import type { Metadata } from "next";
import { Setup } from "@/components/meeting/setup";

export const metadata: Metadata = { title: "Set up your session" };

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { session } = await searchParams;
  return <Setup sessionId={typeof session === "string" ? session : null} />;
}
