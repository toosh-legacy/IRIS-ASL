"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { api, RequestError } from "@/lib/api";
import type { ConsentState, Role, SessionState } from "@/lib/types";
import { ConsentFields, type ScopeChoices } from "./consent-fields";
import { consentOf, hasScope, scopesFor } from "./scopes";

export function ConsentSheet({
  session,
  role,
  open,
  onOpenChange,
  onProcessingRevoked,
}: {
  session: SessionState;
  role: Role;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onProcessingRevoked: () => void;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={onOpenChange}
      title="Your consent"
      description="These are your own choices. You can change them at any time."
    >
      <Editor
        session={session}
        role={role}
        onProcessingRevoked={onProcessingRevoked}
        onSaved={() => onOpenChange(false)}
      />
    </Sheet>
  );
}

function Editor({
  session,
  role,
  onProcessingRevoked,
  onSaved,
}: {
  session: SessionState;
  role: Role;
  onProcessingRevoked: () => void;
  onSaved: () => void;
}) {
  const [scopes, setScopes] = useState<ScopeChoices>({ ...consentOf(session, role)?.scopes });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const other = role === "client" ? "therapist" : "client";
  const otherName = session.participants.find((person) => person.role === other)?.display_name ?? `The ${other}`;
  const revoking = hasScope(session, role, "live_processing") && !scopes.live_processing;

  const save = async () => {
    setSaving(true);
    setError(null);
    if (revoking) onProcessingRevoked();
    try {
      const allowed = scopesFor(role, session.mode).map(({ scope }) => [scope, scopes[scope] ?? false]);
      await api<ConsentState>(`/sessions/${session.id}/consent`, {
        body: { scopes: Object.fromEntries(allowed) as ScopeChoices },
      });
      onSaved();
    } catch (cause) {
      setError(cause instanceof RequestError ? cause.message : "Your choices weren't saved. Try again.");
      setSaving(false);
    }
  };

  return (
    <>
      <ConsentFields role={role} mode={session.mode} value={scopes} onChange={setScopes} dark />
      {revoking && <p className="mt-4 text-[0.9375rem] text-amber">Saving this stops all captions straight away.</p>}
      {error && (
        <p role="alert" className="mt-4 text-[0.9375rem] text-stop">
          {error}
        </p>
      )}
      <Button variant="primary" className="mt-5 w-full" onClick={save} disabled={saving}>
        {saving ? "Saving" : "Save choices"}
      </Button>
      <h3 className="mt-8 font-medium">{otherName}&apos;s choices</h3>
      <ul className="mt-2 space-y-1 text-[0.9375rem] text-mist">
        {scopesFor(other, session.mode).map(({ scope, label }) => (
          <li key={scope} className="flex justify-between gap-4">
            <span>{label}</span>
            <span>{hasScope(session, other, scope) ? "On" : "Off"}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
