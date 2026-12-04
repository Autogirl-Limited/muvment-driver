"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";

interface PasswordResetContextValue {
  email: string;
  otp: string;
  setEmail: (email: string) => void;
  setOtp: (otp: string) => void;
  clearResetState: () => void;
}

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

  const value = useMemo(() => {
    // Functional update so back-to-back setters (e.g. setEmail then setOtp in
    // the same handler) merge instead of overwriting each other with stale state.
    const persist = (patch: Partial<{ email: string; otp: string }>) => {
      setState((prev) => {
        const next = { ...prev, ...patch };

        try {
          sessionStorage.setItem(SESSION_KEY, JSON.stringify(next));
        } catch {
          // Best effort only.
        }

        return next;
      });
    };

    return {
      email: state.email,
      otp: state.otp,
      setEmail: (email: string) => persist({ email }),
      setOtp: (otp: string) => persist({ otp }),
      clearResetState: () => persist({ email: "", otp: "" }),
    };
  }, [state]);

  return <PasswordResetContext.Provider value={value}>{children}</PasswordResetContext.Provider>;
};

export const usePasswordReset = () => {
  const context = useContext(PasswordResetContext);

  if (!context) {
    throw new Error("usePasswordReset must be used within a PasswordResetProvider.");
  }

  return context;
};
