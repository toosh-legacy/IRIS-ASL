import { type Identity, RequestError, api, getIdentity, setIdentity } from "@/lib/api";
import type { Role, User } from "@/lib/types";
import { clearPrefs } from "@/components/meeting/prefs";

/**
 * Both people of the fictional demo, shared by every tab of this browser so that choosing the other
 * door in a second tab lands in the same meeting. Only throwaway demo sign-ins are ever kept here;
 * real accounts stay in their own tab.
 */
type DemoPair = Record<Role, Identity>;
const KEY = "signmind.demo";

export function demoPair(): DemoPair | null {
  try {
    const pair = JSON.parse(localStorage.getItem(KEY) ?? "null") as DemoPair | null;
    return pair?.therapist?.token && pair?.client?.token ? pair : null;
  } catch {
    return null;
  }
}

/** The other person, when this tab is signed in to the demo. */
export function otherDemoPerson(): Identity | null {
  const pair = demoPair();
  const mine = getIdentity();
  if (!pair || !mine || pair[mine.user.role].token !== mine.token) return null;
  return pair[mine.user.role === "client" ? "therapist" : "client"];
}

export function signIn(identity: Identity) {
  clearPrefs();
  setIdentity(identity);
}

export async function enterDemo(role: Role, fresh: boolean): Promise<void> {
  const known = fresh ? null : demoPair();
  if (known) {
    signIn(known[role]);
    try {
      await api<{ user: User }>("/me");
      return;
    } catch (cause) {
      setIdentity(null);
      // The demo was cleared after its 24 hours. Anything else is a real problem to report.
      if (!(cause instanceof RequestError && cause.status === 401)) throw cause;
    }
  }
  const { therapist, client } = await api<DemoPair>("/demo/launch", { body: {} });
  const pair = { therapist, client };
  try {
    localStorage.setItem(KEY, JSON.stringify(pair));
  } catch {
    // Storage is off: this tab still works, a second one gets its own demo.
  }
  signIn(pair[role]);
}
