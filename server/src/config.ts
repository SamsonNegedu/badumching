export interface Config {
  supabaseUrl: string
  /** The public key: every read and write is made as the signed-in person, under row security. */
  publishableKey: string
  /** This server's address as clients reach it, without a trailing slash. */
  publicUrl: string
}

/** Null until every setting is present: the server still starts, and says it is not set up. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config | null {
  const { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, PUBLIC_URL, TZ } = env
  // TZ decides what "today" and "this week" mean, so it is required, never assumed.
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY || !PUBLIC_URL || !TZ) return null
  const trim = (url: string) => url.replace(/\/+$/, '')
  return { supabaseUrl: trim(SUPABASE_URL), publishableKey: SUPABASE_PUBLISHABLE_KEY, publicUrl: trim(PUBLIC_URL) }
}
