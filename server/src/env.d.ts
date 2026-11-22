interface Env {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_JWT_SECRET?: string;
  /** "true" enforces daily caps. Any other value, including a missing var, leaves them off. */
  DAILY_CAPS_ENABLED?: string;
}
