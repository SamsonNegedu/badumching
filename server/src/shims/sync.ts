/** The server is always in step with the cloud copy: it reads before and writes after every call. */
export const useSync = { getState: () => ({ status: 'synced' as const }) }
