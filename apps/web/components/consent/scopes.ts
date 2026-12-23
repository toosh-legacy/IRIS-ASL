import type { ConsentState, Mode, Role, Scope, SessionState } from "@/lib/types";

export interface ScopeInfo {
  scope: Scope;
  label: string;
  detail: string;
  note: string;
}

/** One plain sentence each. Clip retention is absent because this build has no way to keep a clip. */
export function scopesFor(role: Role, mode: Mode): ScopeInfo[] {
  const signer = role === "client";
  const processing =
    mode === "fixture"
      ? "Shows simulated captions in this session, without sending your video or sound to any caption service."
      : signer
        ? "Sends your camera video to Sign-Speak while captions are on, so your signing can be captioned."
        : "Sends your microphone sound to Sign-Speak while captions are on, so your speech can be captioned.";
  const scopes: ScopeInfo[] = [
    { scope: "live_processing", label: "Live processing", detail: processing, note: "Needed for captions" },
    {
      scope: "transcript_persistence",
      label: "Save confirmed captions",
      detail: "Saves only the lines you confirm or correct, and turning it off deletes what this session saved.",
      note: "Optional",
    },
  ];
  if (signer)
    scopes.push({
      scope: "memory_retrieval",
      label: "Use in memory search",
      detail: "Shows your therapist your earlier saved lines during this session, and lets them look back at the ones you save today.",
      note: "Optional",
    });
  return scopes;
}

export const consentOf = (session: SessionState, role: Role): ConsentState | undefined =>
  session.consents.find((consent) => consent.role === role);
export const hasScope = (session: SessionState, role: Role, scope: Scope) =>
  consentOf(session, role)?.scopes[scope] ?? false;
