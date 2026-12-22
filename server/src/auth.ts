/** The claims of a verified access token, or null when it can't be trusted. */
export type ReadClaims = (token: string) => Promise<Record<string, unknown> | null>

export interface Caller {
  userId: string
  token: string
}

/**
 * Who is calling: an OAuth token (it names the app that asked: client_id) issued by this Supabase
 * project. A web-app session token is not enough. Null when there is no such token.
 */
export async function signedIn(header: string | undefined, read: ReadClaims, supabaseUrl: string): Promise<Caller | null> {
  const token = /^Bearer (\S+)$/i.exec(header ?? '')?.[1]
  if (!token) return null
  const claims = await read(token).catch(() => null)
  if (!claims || claims.iss !== `${supabaseUrl}/auth/v1` || typeof claims.client_id !== 'string') return null
  return typeof claims.sub === 'string' && claims.sub ? { userId: claims.sub, token } : null
}
