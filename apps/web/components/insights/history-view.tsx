"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { formatDate } from "@/components/evidence/format";
import { buttonClass } from "@/components/ui/button";
import type { ClientRef, SessionSummary, User } from "@/lib/types";
import { MemorySearch } from "./memory-search";
import { NewSession, SessionsToJoin, setupPath } from "./open-sessions";
import { OwnLines } from "./own-lines";
import { LoadError, PageShell, Skeleton, inputClass } from "./page-shell";
import { useApi } from "./use-api";

export function HistoryView() {
  return <PageShell title="Sessions">{() => <HistoryBody />}</PageShell>;
}

function HistoryBody() {
  const me = useApi<{ user: User; clients: ClientRef[] }>("/me");
  const router = useRouter();
  const wanted = useSearchParams().get("client");
  if (!me.data) {
    return (
      <div className="space-y-6">
        <h1 className="text-3xl font-semibold">Sessions</h1>
        {me.error ? (
          <LoadError error={me.error} what="Your account" onRetry={me.reload} />
        ) : (
          <Skeleton label="Loading your records" />
        )}
      </div>
    );
  }

  const { user, clients } = me.data;
  const client = clients.find((item) => item.id === wanted) ?? clients[0];
  if (!client) {
    return (
      <>
        <h1 className="text-3xl font-semibold">Sessions</h1>
        <p className="mt-3 max-w-prose text-ink-2">
          No client is linked to this account yet. The fictional demo comes with one and three earlier sessions.
        </p>
      </>
    );
  }
  if (user.role === "client") {
    return (
      <div className="space-y-12">
        <div>
          <h1 className="text-3xl font-semibold">Your approved lines</h1>
          <p className="mt-3 max-w-prose text-ink-2">
            These are the only words of yours that SignMind has kept. Your therapist can see them when you allow memory
            search. Correct or delete any of them at any time.
          </p>
        </div>
        <SessionsToJoin clientId={client.id} />
        <MemorySearch clientId={client.id} own />
        <section aria-label="Saved lines by session">
          <OwnLines clientId={client.id} />
        </section>
      </div>
    );
  }
  return (
    <div className="space-y-12">
      <div className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <h1 className="text-3xl font-semibold">Sessions with {client.display_name}</h1>
          <p className="mt-3 max-w-prose text-ink-2">Only lines the signer confirmed are kept here.</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          {clients.length > 1 ? (
            <label className="text-[0.9375rem] font-medium">
              Client
              <select
                className={`${inputClass} mt-1 w-52 font-normal`}
                value={client.id}
                onChange={(event) => router.replace(`/history?client=${event.target.value}`, { scroll: false })}
              >
                {clients.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.display_name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <Link href={`/graph/${client.id}`} className={buttonClass("quiet")}>
            Open EvidenceChain
          </Link>
          <NewSession key={client.id} clientId={client.id} />
        </div>
      </div>
      <MemorySearch key={client.id} clientId={client.id} own={false} />
      <SessionList clientId={client.id} />
    </div>
  );
}

const count = (n: number, one: string, many: string) => (n === 0 ? `no ${many}` : `${n} ${n === 1 ? one : many}`);

function SessionList({ clientId }: { clientId: string }) {
  const { data, error, loading, reload } = useApi<{ sessions: SessionSummary[] }>(
    `/clients/${clientId}/sessions?limit=50`,
  );
  return (
    <section aria-labelledby="sessions-title">
      <h2 id="sessions-title" className="mb-4 text-xl font-semibold">
        All sessions
      </h2>
      {loading ? (
        <Skeleton label="Loading sessions" />
      ) : error && !data ? (
        <LoadError error={error} what="The session list" onRetry={reload} />
      ) : !data?.sessions.length ? (
        <p className="max-w-prose border-t border-paper-line py-8 text-ink-2">
          No sessions yet. A session is listed here as soon as it starts, with the lines the signer chose to save.
        </p>
      ) : (
        <ul className="border-t border-paper-line">
          {data.sessions.map((session) => (
            <li
              key={session.id}
              className="grid gap-x-8 gap-y-3 border-b border-paper-line py-5 md:grid-cols-[14rem_minmax(0,1fr)_auto] md:items-center"
            >
              <div>
                <h3 className="text-lg font-semibold">{session.label}</h3>
                <p className="text-[0.9375rem] text-ink-2">
                  {formatDate(session.started_at)}
                  {session.state === "open" ? ", still open" : ""}
                </p>
              </div>
              <div className="text-[0.9375rem]">
                <p>{session.topics.length ? session.topics.join(", ") : "No topic saved"}</p>
                <p className="text-ink-2">
                  <span className="inline-block first-letter:uppercase">
                    {count(session.approved_count, "approved line", "approved lines")}
                  </span>
                  , {count(session.note_count, "note", "notes")}
                  {session.feelings.length ? `. Reported: ${session.feelings.join(", ").toLowerCase()}` : ""}
                </p>
              </div>
              <div className="-ml-4 flex flex-wrap md:ml-0">
                {session.state === "open" ? (
                  <Link href={setupPath(session.id)} className={buttonClass("ghost")}>
                    Join<span className="sr-only"> {session.label}</span>
                  </Link>
                ) : null}
                <Link href={`/review/${session.id}`} className={buttonClass("ghost")}>
                  Review<span className="sr-only"> {session.label}</span>
                </Link>
                <Link href={`/graph/${clientId}?session=${session.id}`} className={buttonClass("ghost")}>
                  Evidence<span className="sr-only"> from {session.label}</span>
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
