"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

interface PasswordResetContextValue {
  email: string;
  otp: string;
  setEmail: (email: string) => void;
  setOtp: (otp: string) => void;
  clearResetState: () => void;
}

type ResetState = { email: string; otp: string };

const PasswordResetContext = createContext<PasswordResetContextValue | null>(null);

const SESSION_KEY = "muvment-driver:password-reset";

const readInitial = () => {
  if (typeof window === "undefined") {
    return { email: "", otp: "" };
  }

  try {
    const raw = sessionStorage.getItem(SESSION_KEY);

    return raw ? (JSON.parse(raw) as { email: string; otp: string }) : { email: "", otp: "" };
  } catch {
    return { email: "", otp: "" };
  }
};

export const PasswordResetProvider = ({ children }: { children: ReactNode }) => {
  const [state, setState] = useState(readInitial);

  // Every change builds on the latest state, so two changes in a row both stick. The reset screen sets the email and
  // then clears the code in one go; building each from the same stale snapshot wiped the email, so the code screen
  // had no email and Verify sent the driver back to the start.
  const update = useCallback((patch: Partial<ResetState>) => {
    setState((previous) => {
      const next = { ...previous, ...patch };

      try {
        sessionStorage.setItem(SESSION_KEY, JSON.stringify(next));
      } catch {
        // Best effort only.
      }

      return next;
    });
  }, []);

  const value = useMemo(
    () => ({
      email: state.email,
      otp: state.otp,
      setEmail: (email: string) => update({ email }),
      setOtp: (otp: string) => update({ otp }),
      clearResetState: () => update({ email: "", otp: "" }),
    }),
    [state, update],
  );

  return <PasswordResetContext.Provider value={value}>{children}</PasswordResetContext.Provider>;
};

export const usePasswordReset = () => {
  const context = useContext(PasswordResetContext);

  if (!context) {
    throw new Error("usePasswordReset must be used within a PasswordResetProvider.");
  }

  return context;
};
