import './games.css'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useState } from 'react'
import { api, type GameSummary, patch, type Side, type StatLine, type User } from '../api'
import { useMe, useSignOut } from '../auth'
import { myZone } from '../time'
import { Foot } from '../ui/Foot'
import { GameRow } from '../ui/games'
import { Empty, Field, Skeleton, useAction, useNotices, useTitle } from '../ui/kit'

interface Stats extends StatLine {
  won: number
  recent: (GameSummary & { side: Side; line: StatLine })[]
}

export default function Me() {
  const me = useMe()
  const signOut = useSignOut()
  const { say } = useNotices()
  const stats = useQuery({ queryKey: ['stats'], queryFn: () => api<Stats>('/me/stats') })
  useTitle('My account and stats')
  if (!me.data) return <Skeleton />
  const s = stats.data
  const per = (n: number) => (s?.games ? (n / s.games).toFixed(1) : '0')
  return (
    <>
      <div className="page">
        <div className="in stack">
          <div className="page-head" style={{ marginBottom: 0 }}>
            <h1>{me.data.name}</h1>
            <button type="button" className="btn plain" onClick={() => signOut().catch((e) => say(e.message, true))}>
              Sign out
            </button>
          </div>
          <section>
            <h2>My stats</h2>
            {stats.error && <p className="alert">{stats.error.message}</p>}
            {s && !s.games && (
              <Empty title="No games linked yet">
                <p>
                  When someone puts you on a team, ask them for your player link. Open it here and all your games count, also the ones you
                  already played.
                </p>
              </Empty>
            )}
            {s && s.games > 0 && (
              <>
                <dl className="figures">
                  <Figure name="Points a game" value={per(s.points)} />
                  <Figure name="Points" value={s.points} />
                  <Figure name={`Won, of ${s.games} played`} value={s.won} />
                  <Figure name="From outside the arc" value={s.twos} />
                  <Figure name="Rebounds" value={s.rebounds} />
                  <Figure name="Assists" value={s.assists} />
                </dl>
                <h3 className="games-day">Latest games</h3>
                <ul className="games">
                  {s.recent.map((g) => (
                    <GameRow key={g.id} game={g} zone={myZone()} day>
                      <small>
                        You: {g.line.points} point{g.line.points === 1 ? '' : 's'}, {g.line.rebounds} rebound
                        {g.line.rebounds === 1 ? '' : 's'}, {g.line.assists} assist{g.line.assists === 1 ? '' : 's'}
                      </small>
                    </GameRow>
                  ))}
                </ul>
              </>
            )}
          </section>
          <Account user={me.data} />
        </div>
      </div>
      <Foot />
    </>
  )
}

const Figure = ({ name, value }: { name: string; value: string | number }) => (
  <div>
    <dt>{name}</dt>
    <dd>{value}</dd>
  </div>
)

function Account({ user }: { user: User }) {
  const client = useQueryClient()
  const { say } = useNotices()
  const [name, setName] = useState(user.name)
  const [email, setEmail] = useState(user.email ?? '')
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [busy, act, error] = useAction()
  const guarded = next !== '' || email.toLowerCase() !== (user.email ?? '')
  const send = (e: FormEvent) => {
    e.preventDefault()
    void act(async () => {
      const saved = await patch<User>('/auth/me', {
        name,
        email: email || null,
        current_password: guarded ? current : null,
        new_password: next || null,
      })
      client.setQueryData(['me'], saved)
      setCurrent('')
      setNext('')
      say('Account saved')
    })
  }
  const fields = error?.fields ?? {}
  return (
    <section className="narrow">
      <h2>Account</h2>
      {!user.email && <p className="note">Add your email, so you can get back in if you forget your password.</p>}
      <form onSubmit={send} style={{ marginTop: 20 }}>
        <Field label="Name" required maxLength={80} autoComplete="name" error={fields.name} value={name} onChange={(e) => setName(e.target.value)} />
        <Field label="Email" type="email" autoComplete="email" error={fields.email} value={email} onChange={(e) => setEmail(e.target.value)} />
        <Field
          label="New password"
          type="password"
          minLength={8}
          maxLength={200}
          autoComplete="new-password"
          hint="Leave empty to keep the one you have."
          error={fields.new_password}
          value={next}
          onChange={(e) => setNext(e.target.value)}
        />
        {guarded && (
          <Field
            label="Current password"
            type="password"
            required
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
        )}
        {error && !Object.keys(fields).length && (
          <p className="alert" role="alert">
            {error.message}
          </p>
        )}
        <div className="row">
          <button className="btn red" disabled={busy}>
            {busy ? 'Saving' : 'Save'}
          </button>
        </div>
      </form>
    </section>
  )
}
