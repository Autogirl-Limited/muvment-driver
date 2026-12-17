import { Phone } from "lucide-react";

/** What to do when the app can't help and the support chat is switched off. */
export const CallDispatcher = ({ children }: { children: string }) => (
  <p
    role="alert"
    className="anim-fade-in mt-5 flex items-center gap-3 rounded-[18px] bg-warning-soft p-4 text-left text-[17px] font-semibold leading-snug text-warning-text"
  >
    <Phone size={24} className="shrink-0" aria-hidden /> {children}
  </p>
);
