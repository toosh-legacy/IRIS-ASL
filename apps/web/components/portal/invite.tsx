"use client";

import { Check, Copy, UserPlus } from "@phosphor-icons/react";
import { useState } from "react";
import { formatDate } from "@/components/evidence/format";
import { inputClass } from "@/components/insights/page-shell";
import { Button } from "@/components/ui/button";
import { RequestError, api } from "@/lib/api";
import type { ClientInvite, ClientRef } from "@/lib/types";

const messageOf = (cause: unknown) =>
  cause instanceof RequestError ? cause.message : "That did not work. Try again.";
/** After the #, so no server along the way ever sees the code. */
const linkFor = (invite: ClientInvite) => `${window.location.origin}/invite#${invite.code}`;

/** The link itself, shown once. Asking again makes a new one and the old one stops working. */
function InviteLink({ invite }: { invite: ClientInvite }) {
  const [copied, setCopied] = useState(false);
  const link = linkFor(invite);
  return (
    <div className="space-y-3 rounded-panel border border-paper-line bg-white p-4 sm:p-5">
      <label className="grid gap-1.5 font-medium">
        Invitation link for {invite.client.display_name}
        <input readOnly value={link} onFocus={(event) => event.target.select()} className={`${inputClass} font-normal`} />
      </label>
      <Button
        variant="solid"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(link);
            setCopied(true);
          } catch {
            // Clipboard access is off. The link is right there to select.
          }
        }}
      >
        {copied ? <Check aria-hidden size={18} /> : <Copy aria-hidden size={18} />}
        {copied ? "Copied" : "Copy link"}
      </Button>
      <span role="status" className="sr-only">
        {copied ? "Link copied" : ""}
      </span>
      <p className="max-w-prose text-[0.9375rem] text-ink-2">
        Send it to {invite.client.display_name} yourself. It works once, until {formatDate(invite.expires_at)}, and
        whoever opens it signs in as them.
      </p>
    </div>
  );
}

export function AddPatient({ onAdded }: { onAdded: () => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState<ClientInvite | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  async function add(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = new FormData(event.currentTarget).get("name");
    setBusy(true);
    setProblem(null);
    try {
      setInvite(await api<ClientInvite>("/clients", { body: { display_name: name } }));
      setOpen(false);
      onAdded();
    } catch (cause) {
      setProblem(messageOf(cause));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 space-y-4">
      {invite ? <InviteLink key={invite.code} invite={invite} /> : null}
      {open ? (
        <form onSubmit={add} aria-label="Add a patient" className="max-w-md space-y-4">
          <label className="grid gap-1.5 font-medium">
            Name
            <input name="name" required maxLength={80} autoComplete="off" autoFocus className={`${inputClass} font-normal`} />
          </label>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" variant="solid" disabled={busy}>
              {busy ? "Adding" : "Add and get a link"}
            </Button>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Close
            </Button>
          </div>
          {problem ? <p role="alert">{problem}</p> : null}
        </form>
      ) : (
        <Button onClick={() => setOpen(true)}>
          <UserPlus aria-hidden size={18} />
          Add a patient
        </Button>
      )}
    </div>
  );
}

/** For someone who is already on the list and has no sign-in yet. */
export function InvitePatient({ client }: { client: ClientRef }) {
  const [busy, setBusy] = useState(false);
  const [invite, setInvite] = useState<ClientInvite | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  async function ask() {
    setBusy(true);
    setProblem(null);
    try {
      setInvite(await api<ClientInvite>(`/clients/${client.id}/invite`, { body: {} }));
    } catch (cause) {
      setProblem(messageOf(cause));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="mt-4 space-y-3">
      {invite ? (
        <InviteLink key={invite.code} invite={invite} />
      ) : (
        <Button disabled={busy} onClick={ask}>
          <UserPlus aria-hidden size={18} />
          {busy ? "Making a link" : "Invite to SignMind"}
        </Button>
      )}
      {problem ? <p role="alert">{problem}</p> : null}
    </div>
  );
}
