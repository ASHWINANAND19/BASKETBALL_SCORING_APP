/** Pages people reach from a link they were sent. */
import './games.css'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { api, type GameSummary, type LeagueRef, post, rememberScorer } from '../api'
import { useMe } from '../auth'
import { byDay } from '../data'
import { dateRange, dayOf, myZone } from '../time'
import { TeamForm } from '../ui/forms'
import { GameRow } from '../ui/games'
import { Empty, Failed, Pick, Skeleton, useAction, useTitle } from '../ui/kit'

const Page = ({ title, children }: { title: string; children: ReactNode }) => {
  useTitle(title)
  return (
    <div className="page">
      <div className="in form" style={{ maxWidth: 760 }}>
        <h1>{title}</h1>
        {children}
      </div>
    </div>
  )
}

interface Opened {
  role: 'manager' | 'scorer' | 'court' | 'game'
  tournament: { id: string; name: string } | null
  league: LeagueRef | null
  games: GameSummary[]
  timezone?: string | null
  court?: string
}

/** The scorer's own page: the games this link opens, next one first. */
export function ScorerLink() {
  const { token = '' } = useParams()
  const link = useQuery({
    queryKey: ['link', token],
    queryFn: async () => {
      const found = await api<Opened>(`/links/${token}`)
      for (const g of found.games) rememberScorer(g.id, token)
      return found
    },
    refetchOnMount: 'always',
    refetchInterval: 30_000,
  })
  const data = link.data
  if (link.error && !data)
    return link.error.message && (link.error as { status?: number }).status === 404 ? (
      <Page title="This link has stopped">
        <p>Ask the organizer for a new one.</p>
      </Page>
    ) : (
      <Failed error={link.error} retry={link.refetch} />
    )
  if (!data) return <Skeleton />
  const zone = data.timezone ?? myZone()
  const open = data.games.filter((g) => g.status !== 'finished')
  const done = data.games.filter((g) => g.status === 'finished')
  const list = (games: GameSummary[], score: boolean) =>
    byDay(games, (iso) => dayOf(iso, zone)).map(([day, rows]) => (
      <div key={day}>
        {day && <h3 className="games-day">{day}</h3>}
        <ul className="games">
          {rows.map((g) => (
            <GameRow key={g.id} game={g} zone={zone}>
              {score && g.team_a.id && g.team_b.id && (
                <Link className={`btn small ${g === open[0] ? 'red' : 'plain'}`} style={{ margin: '10px 0' }} to={`/g/${g.id}/score`}>
                  {g.status === 'live' ? 'Go on scoring' : 'Score this game'}
                </Link>
              )}
            </GameRow>
          ))}
        </ul>
      </div>
    ))
  return (
    <Page title={data.court ?? 'Score a game'}>
      {data.tournament && <p>{data.tournament.name}. You can score the games below. No account needed.</p>}
      {open.length ? (
        <section>{list(open, true)}</section>
      ) : (
        <Empty title={done.length ? 'All games are finished' : 'No games here yet'}>
          <p>{done.length ? 'Thank you for scoring.' : 'Games show up here once the organizer puts them on this court.'}</p>
        </Empty>
      )}
      {done.length > 0 && (
        <section>
          <h2>Finished</h2>
          {list(done, false)}
        </section>
      )}
    </Page>
  )
}

/** An invitation to help run a tournament or a league. */
export function Join() {
  const { token = '' } = useParams()
  const me = useMe()
  const go = useNavigate()
  const client = useQueryClient()
  const [busy, act, error] = useAction()
  const link = useQuery({ queryKey: ['link', token], queryFn: () => api<Opened>(`/links/${token}`) })
  if (link.error) return <Failed error={link.error} retry={link.refetch} />
  if (!link.data || me.isPending) return <Skeleton />
  const { role, tournament, league } = link.data
  if (role === 'court' || role === 'game') return <ScorerLink />
  return (
    <Page title={`Help run ${(league ?? tournament)?.name}`}>
      <p>
        {role === 'manager'
          ? `You are invited as an organizer. You can change teams, the draw, the schedule and results${league ? ' of every tournament in the league' : ''}.`
          : `You are invited as a scorer. You can score every game of this ${league ? 'league' : 'tournament'}.`}
      </p>
      {error && <p className="alert">{error.message}</p>}
      <div className="row">
        {me.data ? (
          <button
            type="button"
            className="btn red"
            disabled={busy}
            onClick={() =>
              act(async () => {
                const joined = await post<{ tournament_id: string | null; league: string | null }>(`/links/${token}/accept`)
                for (const key of ['tournaments', 'leagues', 'league', 'tournament']) void client.invalidateQueries({ queryKey: [key] })
                go(joined.league ? `/l/${joined.league}` : `/t/${joined.tournament_id}`, { replace: true })
              })
            }
          >
            Accept
          </button>
        ) : (
          <>
            <Link className="btn red" to={`/signin?next=/join/${token}`}>
              Sign in to accept
            </Link>
            <Link className="btn plain" to={`/signup?next=/join/${token}`}>
              Create an account
            </Link>
          </>
        )}
      </div>
    </Page>
  )
}

interface SignUpPage {
  name: string
  description: string
  location: string
  starts_on: string | null
  ends_on: string | null
  organizer: string
  open: boolean
  roster_min: number
  roster_max: number
  categories: { id: string; name: string }[]
}

/** A team signs itself up. */
export function Register() {
  const { code = '' } = useParams()
  const me = useMe()
  const page = useQuery({ queryKey: ['register', code], queryFn: () => api<SignUpPage>(`/register/${code}`) })
  const [category, setCategory] = useState('')
  const [done, setDone] = useState<string | null>(null)
  const p = page.data
  useEffect(() => {
    if (p && !p.categories.some((c) => c.id === category)) setCategory(p.categories[0]?.id ?? '')
  }, [p, category])
  if (page.error) return <Failed error={page.error} retry={page.refetch} />
  if (!p) return <Skeleton />
  if (done)
    return (
      <Page title={`${done} signed up`}>
        <p>{p.organizer} sees your team now and lets you know if you are in, using the phone or email you gave.</p>
        <div className="row">
          <button type="button" className="btn plain" onClick={() => setDone(null)}>
            Sign up another team
          </button>
        </div>
      </Page>
    )
  return (
    <Page title={p.name}>
      <p>{[dateRange(p.starts_on, p.ends_on), p.location].filter(Boolean).join(', ')}</p>
      {p.description && <p style={{ whiteSpace: 'pre-line' }}>{p.description}</p>}
      {!p.open || !p.categories.length ? (
        <p className="note">Sign-up is closed. Ask {p.organizer} if there is still a place.</p>
      ) : (
        <>
          <h2>Sign up your team</h2>
          {p.categories.length > 4 ? (
            <div>
              <label htmlFor="category">Category</label>
              <select id="category" value={category} onChange={(e) => setCategory(e.target.value)}>
                {p.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            p.categories.length > 1 && (
              <Pick legend="Category" value={category} options={p.categories.map((c) => [c.id, c.name])} onChange={setCategory} />
            )
          )}
          <TeamForm
            save="Sign up"
            contact
            saved={!!me.data}
            min={p.roster_min}
            max={p.roster_max}
            submit={async (team, contact) => {
              await post(`/register/${code}`, { ...team, contact, category_id: category })
              setDone(team.name)
            }}
          />
        </>
      )}
    </Page>
  )
}

/** "This player is me": from then on their games count in this person's stats. */
export function Claim() {
  const { code = '' } = useParams()
  const me = useMe()
  const go = useNavigate()
  const [busy, act, error] = useAction()
  const claim = useQuery({ queryKey: ['claim', code], queryFn: () => api<{ name: string }>(`/claims/${code}`) })
  if (claim.error) return <Failed error={claim.error} retry={claim.refetch} />
  if (!claim.data || me.isPending) return <Skeleton />
  return (
    <Page title={`Are you ${claim.data.name}?`}>
      <p>Then add this player to your account. Every game they played, and every game to come, counts in your stats.</p>
      {error && <p className="alert">{error.message}</p>}
      <div className="row">
        {me.data ? (
          <button
            type="button"
            className="btn red"
            disabled={busy}
            onClick={() =>
              act(async () => {
                await post(`/claims/${code}`)
                go('/me', { replace: true })
              })
            }
          >
            Yes, that is me
          </button>
        ) : (
          <>
            <Link className="btn red" to={`/signup?next=/claim/${code}`}>
              Create an account
            </Link>
            <Link className="btn plain" to={`/signin?next=/claim/${code}`}>
              Sign in
            </Link>
          </>
        )}
      </div>
    </Page>
  )
}
