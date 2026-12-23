"use client";

import Link from "next/link";
import { Button, buttonClass } from "@/components/ui/button";
import { NoticePage } from "@/components/ui/notice-page";

export default function ErrorPage({ retry }: { error: unknown; retry: () => void }) {
  return (
    <NoticePage
      title="This page stopped working"
      actions={
        <>
          <Button variant="solid" onClick={() => retry()}>
            Try again
          </Button>
          <Link href="/" className={buttonClass("quiet")}>
            Go to the start page
          </Link>
        </>
      }
    >
      <p>Anything already saved is safe. If trying again does not help, reload the page.</p>
    </NoticePage>
  );
}
