import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session extends DefaultSession {
    accessToken?: string;
    /** Set when the refresh token was rejected; the client must sign out. */
    error?: "RefreshFailed";
    /** Set when an admin is in this account through support access (one hour, no refresh token). */
    supportAccess?: {
      sessionId: string;
      /** When it ends, in ms. */
      expiresAt: number;
      adminName?: string;
    };
    user: DefaultSession["user"] & {
      id?: string;
      firstName?: string;
      lastName?: string;
    };
  }

  interface User {
    id?: string;
    accessToken: string;
    refreshToken: string;
    firstName?: string;
    lastName?: string;
    supportSessionId?: string;
    supportExpiresAt?: number;
    supportAdminName?: string;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    accessToken?: string;
    refreshToken?: string;
    accessTokenExpiresAt?: number;
    userId?: string;
    firstName?: string;
    lastName?: string;
    supportSessionId?: string;
    supportExpiresAt?: number;
    supportAdminName?: string;
    error?: "RefreshFailed";
  }
}
