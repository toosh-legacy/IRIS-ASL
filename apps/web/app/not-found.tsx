import Link from "next/link";
import { buttonClass } from "@/components/ui/button";
import { NoticePage } from "@/components/ui/notice-page";

export default function NotFound() {
  return (
    <NoticePage
      title="There is no page at this address"
      actions={
        <>
          <Link href="/" className={buttonClass("solid")}>
            Go to the start page
          </Link>
          <Link href="/history" className={buttonClass("quiet")}>
            See sessions
          </Link>
        </>
      }
    >
      <p>Check the link for a typing mistake. Demo sessions and their pages are removed after 24 hours.</p>
    </NoticePage>
  );
}
