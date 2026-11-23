interface Env {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_JWT_SECRET?: string;
  /** "true" enforces daily caps. Any other value, including a missing var, leaves them off. */
  DAILY_CAPS_ENABLED?: string;
  /** Base64 of 32 bytes. Set with `npx wrangler secret put WEBHOOK_ENC_KEY`. Never commit it. */
  WEBHOOK_ENC_KEY?: string;
  /** Seconds between scans for one account. Defaults to 600. */
  SCAN_COOLDOWN_SECONDS?: string;
  /** Comma-separated webhook hosts. Defaults to api2.cursor.sh. */
  WEBHOOK_HOSTS?: string;
  /** Comma-separated browser origins allowed to call /scan. */
  SCAN_ALLOWED_ORIGINS?: string;
}
