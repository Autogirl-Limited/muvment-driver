import type { HandoverCode } from "@/lib/api/handoverTypes";
import { parseLagosMs } from "@/lib/utils/lagosTime";
import { storage } from "@/lib/utils/storage";

/**
 * The server returns the code only once. It is kept on the outgoing driver's
 * phone until it expires, so a reload doesn't use up one of the 3 new codes.
 */
const key = (handoverId: string) => `handover-code:${handoverId}`;

export const saveHandoverCode = (code: HandoverCode) => storage.setJSON(key(code.handoverId), code);

export const clearHandoverCode = (handoverId: string) => storage.remove(key(handoverId));

export const readHandoverCode = (handoverId: string, now = Date.now()) => {
  const saved = storage.getJSON<HandoverCode>(key(handoverId));
  return saved && (parseLagosMs(saved.expiresAt) ?? 0) > now ? saved : undefined;
};
