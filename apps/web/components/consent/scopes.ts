import type { Role, Scope, SessionState } from "@/lib/types";

/**
 * What joining a session agrees to. It is one decision, said in one sentence beside the Join button
 * (see setup.tsx), so change the two together.
 */
const JOINING: Record<Role, Scope[]> = {
  client: ["live_processing", "transcript_persistence", "memory_retrieval"],
  therapist: ["live_processing", "transcript_persistence"],
};
export const joiningAllows = (role: Role): Partial<Record<Scope, boolean>> =>
  Object.fromEntries(JOINING[role].map((scope) => [scope, true]));

export const hasScope = (session: SessionState, role: Role, scope: Scope) =>
  session.consents.find((consent) => consent.role === role)?.scopes[scope] ?? false;
