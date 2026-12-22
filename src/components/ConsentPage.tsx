import { useEffect, useState, type FormEvent } from 'react'
import { forgetConsent, rememberConsent } from '../consent'
import { supabase } from '../supabase'
import { signIn, signInWithEmailToken } from '../sync'

type Stage =
  | { name: 'loading' }
  | { name: 'signed-out'; sent?: boolean }
  | { name: 'ask'; client: string; redirect: string }
  | { name: 'error'; message: string }

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** "Allow this app?": the one screen an app goes through before it can use the planner. */
export function ConsentPage({ id }: { id: string }) {
  const [stage, setStage] = useState<Stage>({ name: 'loading' })
  const [email, setEmail] = useState('')
  const [code, setCode] = useState('')
  const [problem, setProblem] = useState('')

  const load = async () => {
    if (!supabase) return setStage({ name: 'error', message: 'Sync is not set up on this site.' })
    const { data: auth } = await supabase.auth.getSession()
    if (!auth.session) {
      rememberConsent(id)
      return setStage({ name: 'signed-out' })
    }
    forgetConsent()
    const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(id)
    if (error) return setStage({ name: 'error', message: error.message })
    // Already allowed before: go straight back to the app.
    if (!('authorization_id' in data)) return window.location.assign(data.redirect_url)
    setStage({ name: 'ask', client: data.client.name, redirect: data.redirect_uri })
  }

  useEffect(() => {
    void load()
  }, [])

  const answer = async (allow: boolean) => {
    if (!supabase) return
    const { data, error } = allow
      ? await supabase.auth.oauth.approveAuthorization(id)
      : await supabase.auth.oauth.denyAuthorization(id)
    if (error) return setStage({ name: 'error', message: error.message })
    window.location.assign(data.redirect_url)
  }

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setProblem('')
    try {
      if (code.trim()) {
        await signInWithEmailToken(email.trim(), code)
        await load()
      } else {
        await signIn(email.trim())
        setStage({ name: 'signed-out', sent: true })
      }
    } catch (err) {
      setProblem(message(err))
    }
  }

  return (
    <main style={{ maxWidth: 420, margin: '0 auto', padding: '48px 24px' }}>
      <h1 style={{ fontSize: 22 }}>badumching</h1>
      {stage.name === 'loading' && <p>Checking…</p>}
      {stage.name === 'error' && <p role="alert">{stage.message} Start the connection again from the app.</p>}
      {stage.name === 'ask' && (
        <>
          <p>
            Allow <strong>{stage.client}</strong> to read and change your planner?
          </p>
          <p>It will send you back to {stage.redirect}. Only allow this if you just started connecting that app.</p>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="ghost-btn" onClick={() => void answer(false)}>
              Don’t allow
            </button>
            <button className="primary-btn" onClick={() => void answer(true)}>
              Allow
            </button>
          </div>
        </>
      )}
      {stage.name === 'signed-out' && (
        <form onSubmit={(e) => void submit(e)} style={{ display: 'grid', gap: 8 }}>
          <p>{stage.sent ? 'Check your email. Open the link in this browser, or paste it (or its code) below.' : 'Sign in to continue.'}</p>
          <input className="text-field" type="email" required placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} />
          {stage.sent && <input className="text-field" placeholder="Link or code from the email" value={code} onChange={(e) => setCode(e.target.value)} />}
          <button className="primary-btn" type="submit">
            {code.trim() ? 'Sign in' : 'Email me a sign-in link'}
          </button>
          {problem && <p role="alert">{problem}</p>}
        </form>
      )}
    </main>
  )
}
