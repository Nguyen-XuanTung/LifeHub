export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  ENVIRONMENT?: string;
  DEFAULT_TIMEZONE?: string;
  AUTH_DEV_BYPASS_ENABLED?: string;
  OWNER_EMAIL?: string;
  ACCESS_KEY_HASH?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  VAPID_SUBJECT?: string;
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  AI_COCKPIT?: Fetcher;
  AI_COCKPIT_PUBLIC_URL?: string;
  AI_COCKPIT_API_URL?: string;
  AI_COCKPIT_SERVICE_TOKEN?: string;
  AI_COCKPIT_WEBHOOK_SECRET?: string;
}

export interface AuthenticatedContext {
  userId: string;
  email: string;
  displayName: string;
  sessionId: string;
}
