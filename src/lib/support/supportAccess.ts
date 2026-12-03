/**
 * Support access: an admin opened this driver's account from the admin portal ("Access Driver Account") to help
 * them. It lasts one hour, has no refresh token and works only in this app (driver.muvment.ng).
 *
 * While it is on, this browser is the admin's, not the driver's phone, so it must not act as the driver's phone:
 * no live trip location, no GPS evidence on ride actions and no push notifications. The flag is kept in
 * localStorage (with its end time) so code that runs before the session has loaded already knows.
 */
import { apiFetchClient, AUTH_SUPPORT_ACCESS_REDEEM_PATH } from "@/lib/api/client";

const KEY = "mv_support_access_until";

export const SUPPORT_ACCESS_REDEEM_PATH = AUTH_SUPPORT_ACCESS_REDEEM_PATH;
export const SUPPORT_ACCESS_END_PATH = "/auth/support-access/end";

export type SupportAccessRedeemResponse = {
  accessToken: string;
  userId: string;
  email: string;
  firstName?: string;
  lastName?: string;
  sessionId: string;
  /** ISO instant (UTC). */
  expiresAt: string;
  adminName?: string;
  accountType?: "HOST" | "DRIVER";
};

let until: number | null = null;

const read = (): number | null => {
  if (until !== null) return until;
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    const value = raw ? Number(raw) : NaN;
    until = Number.isFinite(value) ? value : null;
  } catch {
    until = null;
  }
  return until;
};

/** True while an admin is in this account through support access. */
export const isSupportAccessActive = () => {
  const end = read();
  return end !== null && end > Date.now();
};

/** Called with the session's support access end time (ms), or null when this is the driver's own sign-in. */
export const setSupportAccessUntil = (endMs: number | null) => {
  until = endMs;
  if (typeof window === "undefined") return;
  try {
    if (endMs === null) window.localStorage.removeItem(KEY);
    else window.localStorage.setItem(KEY, String(endMs));
  } catch {
    // Private mode: the in-memory value still applies to this tab.
  }
};

/** Tells the backend the admin is done, so the link's token stops working at once. Best effort. */
export const endSupportAccessOnServer = async () => {
  await apiFetchClient.post(SUPPORT_ACCESS_END_PATH, {}).catch(() => undefined);
};
