/** Signing in and up, and setting a new password. */
import { type FormEvent, type ReactNode, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router'
import { post, type User } from '../api'
import { safeNext, useMe, useSignIn } from '../auth'
import { Court, Field, useAction, useTitle } from '../ui/kit'
import './account.css'

function Frame({ title, children }: { title: string; children: ReactNode }) {
  useTitle(title)
  return (
    <div className="account">
      <div className="art">
        <Court />
      </div>
      <div className="narrow">
        <h1>{title}</h1>
        {children}
      </div>
    </div>
  )
}

/** Signing in goes back to the page that asked for it. */
function useNext() {
  const [query] = useSearchParams()
  const next = safeNext(query.get('next'))
  return { next, keep: next === '/' ? '' : `?next=${encodeURIComponent(next)}` }
}

export function SignIn() {
  const me = useMe()
  const signIn = useSignIn()
  const { next, keep } = useNext()
  const [login, setLogin] = useState('')
  const [password, setPassword] = useState('')
  const [busy, act, error] = useAction()
  if (me.data) return <Navigate to={next} replace />
  const send = (e: FormEvent) => {
    e.preventDefault()
    void act(async () => signIn(await post<User>('/auth/login', { login, password })))
  }
  return (
    <Frame title="Sign in">
      <form onSubmit={send}>
        <Field
          label="Email or username"
          required
          autoComplete="username"
          autoCapitalize="none"
          value={login}
          onChange={(e) => setLogin(e.target.value)}
        />
        <Password label="Password" autoComplete="current-password" value={password} onChange={setPassword} />
        <Problem text={error?.message} />
        <button className="btn red" disabled={busy}>
          {busy ? 'Signing in' : 'Sign in'}
        </button>
      </form>
      <div className="row between">
        <Link className="link" to={`/signup${keep}`}>
          Create an account
        </Link>
        <Link className="link" to="/forgot">
          Forgot your password?
        </Link>
      </div>
    </Frame>
  )
}

export function SignUp() {
  const me = useMe()
  const signIn = useSignIn()
  const { next, keep } = useNext()
  const [f, setF] = useState({ name: '', email: '', password: '' })
  const [busy, act, error] = useAction()
  if (me.data) return <Navigate to={next} replace />
  const send = (e: FormEvent) => {
    e.preventDefault()
    void act(async () => signIn(await post<User>('/auth/signup', f)))
  }
  const fields = error?.fields ?? {}
  return (
    <Frame title="Create an account">
      <p>Free, for running tournaments and keeping your own stats. Watching and scoring from a link need none.</p>
      <form onSubmit={send}>
        <Field
          label="Your name"
          required
          maxLength={80}
          autoComplete="name"
          error={fields.name}
          value={f.name}
          onChange={(e) => setF({ ...f, name: e.target.value })}
        />
        <Field
          label="Email"
          type="email"
          required
          autoComplete="email"
          error={fields.email}
          value={f.email}
          onChange={(e) => setF({ ...f, email: e.target.value })}
        />
        <Password
          label="Password"
          hint="At least 8 characters."
          error={fields.password}
          minLength={8}
          autoComplete="new-password"
          value={f.password}
          onChange={(password) => setF({ ...f, password })}
        />
        <Problem text={Object.keys(fields).length ? undefined : error?.message} />
        <button className="btn red" disabled={busy}>
          {busy ? 'Creating' : 'Create the account'}
        </button>
      </form>
      <Link className="link" to={`/signin${keep}`}>
        I have an account
      </Link>
    </Frame>
  )
}

export function Forgot() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, act, error] = useAction()
  const send = (e: FormEvent) => {
    e.preventDefault()
    void act(async () => {
      await post('/auth/forgot', { email })
      setSent(true)
    })
  }
  return (
    <Frame title={sent ? 'Check your email' : 'New password'}>
      {sent ? (
        <p>If {email} has an account here, a link to set a new password is on its way. Look in the spam folder too.</p>
      ) : (
        <form onSubmit={send}>
          <Field
            label="Email"
            type="email"
            required
            autoComplete="email"
            hint="We send you a link to set a new password."
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <Problem text={error?.message} />
          <button className="btn red" disabled={busy}>
            {busy ? 'Sending' : 'Send the link'}
          </button>
        </form>
      )}
      <Link className="link" to="/signin">
        Back to sign in
      </Link>
    </Frame>
  )
}

export function Reset() {
  const { hash } = useLocation()
  // Read once, so the token can leave the address bar.
  const [token] = useState(() => hash.slice(1))
  const go = useNavigate()
  const signIn = useSignIn()
  const [password, setPassword] = useState('')
  const [busy, act, error] = useAction()
  const send = (e: FormEvent) => {
    e.preventDefault()
    void act(async () => {
      signIn(await post<User>('/auth/reset', { token, password }))
      go('/', { replace: true })
    })
  }
  return (
    <Frame title="Set a new password">
      {token ? (
        <form onSubmit={send}>
          <Password
            label="New password"
            hint="At least 8 characters."
            error={error?.fields.password}
            minLength={8}
            autoComplete="new-password"
            value={password}
            onChange={setPassword}
          />
          <Problem text={error?.fields.password ? undefined : error?.message} />
          <button className="btn red" disabled={busy}>
            {busy ? 'Saving' : 'Save the password'}
          </button>
        </form>
      ) : (
        <>
          <p>This link is not complete. Open it again from the email, or ask for a new one.</p>
          <Link className="btn red" to="/forgot">
            Get a new link
          </Link>
        </>
      )}
    </Frame>
  )
}

const Problem = ({ text }: { text?: string }) =>
  text ? (
    <p className="alert" role="alert">
      {text}
    </p>
  ) : null

function Password({
  label,
  value,
  onChange,
  ...rest
}: {
  label: string
  value: string
  onChange: (v: string) => void
  hint?: string
  error?: string
  minLength?: number
  autoComplete: string
}) {
  const [shown, setShown] = useState(false)
  return (
    <div className="password">
      <Field
        label={label}
        type={shown ? 'text' : 'password'}
        required
        maxLength={200}
        autoCapitalize="none"
        spellCheck={false}
        {...rest}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
      <button type="button" aria-pressed={shown} aria-label="Show the password" onClick={() => setShown(!shown)}>
        {shown ? 'Hide' : 'Show'}
      </button>
    </div>
  )
}
