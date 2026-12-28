import './new.css'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { api, type Category, type Format, type LeagueCard, post, type Tournament } from '../api'
import { useMe } from '../auth'
import { FIBA, type Rules } from '../game/rules'
import { dateRange, myZone } from '../time'
import { leagueStyle } from '../ui/Banner'
import { RulesForm } from '../ui/forms'
import { rulesText } from '../ui/games'
import { Court, Field, Pick, useAction, useNotices, useTitle } from '../ui/kit'

export const FORMATS: [Format, string][] = [
  ['pools_knockout', 'Pools, then knockout'],
  ['league', 'Everyone plays everyone'],
  ['knockout', 'Knockout'],
]

/** Pools of about four, which gives everyone three games. */
export const poolsFor = (teams: number) => Math.max(2, Math.min(16, Math.round(teams / 4)))

interface Draft {
  name: string
  date: string
  place: string
  format: Format
  rules: Rules
  teams: string[]
  published: 'yes' | 'no'
  league: string
}
const BLANK: Draft = { name: '', date: '', place: '', format: 'pools_knockout', rules: FIBA, teams: [], published: 'yes', league: '' }

// The form can be filled in before signing in. It waits here meanwhile.
const KEY = 'new-tournament'
const stored = (): Draft => {
  try {
    return { ...BLANK, ...JSON.parse(sessionStorage.getItem(KEY) ?? '{}') }
  } catch {
    return BLANK
  }
}

export default function NewTournament() {
  const me = useMe()
  const go = useNavigate()
  const client = useQueryClient()
  const { say } = useNotices()
  const [d, setDraft] = useState(stored)
  const [team, setTeam] = useState('')
  const [hint, setHint] = useState<{ text: string; bad?: boolean }>({ text: 'You can add teams and players later too.' })
  const [busy, act, error] = useAction()
  const teamBox = useRef<HTMLInputElement>(null)
  const done = useRef(false)
  const set = (change: Partial<Draft>) => setDraft((old) => ({ ...old, ...change }))
  const [query] = useSearchParams()
  const leagues = useQuery({ queryKey: ['leagues'], queryFn: () => api<LeagueCard[]>('/leagues'), enabled: !!me.data })
  const mine = (leagues.data ?? []).filter((l) => l.role !== 'scorer')
  const league = mine.find((l) => l.id === d.league)
  useTitle('New tournament')
  useEffect(() => {
    const id = query.get('league')
    if (id) set({ league: id })
  }, [query])
  useEffect(() => {
    if (done.current) return
    try {
      sessionStorage.setItem(KEY, JSON.stringify(d))
    } catch {
      // Without storage the form still works, it just is not kept.
    }
  }, [d])

  const addTeams = (text: string): string[] => {
    // Pasting a list, one team per line, adds them all.
    const names = text.split(/[\n\t]/).map((n) => n.trim().slice(0, 60)).filter(Boolean)
    if (!names.length) {
      setHint({ text: 'Type a team name first.', bad: true })
      return d.teams
    }
    const teams = [...d.teams]
    for (const n of names) if (!teams.some((x) => x.toLowerCase() === n.toLowerCase())) teams.push(n)
    if (teams.length === d.teams.length) {
      setHint({ text: `${names[0]} is already in.`, bad: true })
      return d.teams
    }
    const kept = teams.slice(0, 64)
    set({ teams: kept })
    setTeam('')
    setHint(teams.length > 64 ? { text: '64 teams is the most for one draw.', bad: true } : { text: 'Players can be added later.' })
    return kept
  }

  const create = (e: FormEvent) => {
    e.preventDefault()
    const teams = team.trim() ? addTeams(team) : d.teams
    if (!me.data) return go('/signup?next=/new')
    void act(async () => {
      const t = await post<Tournament>('/tournaments', {
        name: d.name.trim(),
        location: d.place.trim(),
        starts_on: d.date || null,
        ends_on: d.date || null,
        timezone: myZone(),
        published: d.published === 'yes',
        rules: d.rules,
        league_id: league?.id ?? null,
      })
      done.current = true
      sessionStorage.removeItem(KEY)
      void client.invalidateQueries({ queryKey: ['tournaments'] })
      try {
        const c = await post<Category>(`/tournaments/${t.id}/categories`, {
          name: 'Open',
          format: d.format,
          pool_count: poolsFor(teams.length),
        })
        for (const name of teams) await post(`/categories/${c.id}/entries`, { name })
      } catch {
        // The tournament exists, so carry on there rather than make a second one.
        say('The tournament is saved, but not every team was. Add the missing ones here.', true)
      }
      go(`/t/${t.id}/manage/teams`, { replace: true })
    })
  }
  const format = FORMATS.find((f) => f[0] === d.format)![1]
  return (
    <div className="page">
      <div className="in make">
        <div>
          <h1>New tournament</h1>
          <form onSubmit={create}>
            <Field
              label="Name"
              required
              maxLength={100}
              autoComplete="off"
              value={d.name}
              error={error?.fields.name}
              onChange={(e) => set({ name: e.target.value })}
            />
            <div className="two">
              <Field label="Date" type="date" value={d.date} onChange={(e) => set({ date: e.target.value })} />
              <Field
                label="Place"
                maxLength={160}
                placeholder="Court or park"
                autoComplete="off"
                value={d.place}
                onChange={(e) => set({ place: e.target.value })}
              />
            </div>
            {mine.length > 0 && (
              <Field label="League">
                {(props) => (
                  <select {...props} value={league?.id ?? ''} onChange={(e) => set({ league: e.target.value })}>
                    <option value="">None, just this tournament</option>
                    {mine.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            )}
            <Pick legend="Format" value={d.format} options={FORMATS} onChange={(f) => set({ format: f })} />
            <RulesForm value={d.rules} onChange={(rules) => set({ rules })} error={error} />
            <div>
              <label htmlFor="team">Teams</label>
              <div className="addrow">
                <input
                  id="team"
                  ref={teamBox}
                  maxLength={4000}
                  autoComplete="off"
                  placeholder="Team name"
                  aria-describedby="team-note"
                  aria-invalid={hint.bad || undefined}
                  value={team}
                  onChange={(e) => setTeam(e.target.value)}
                  onPaste={(e) => {
                    const text = e.clipboardData.getData('text')
                    if (!text.trim().includes('\n')) return
                    e.preventDefault()
                    addTeams(text)
                  }}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return
                    e.preventDefault()
                    addTeams(team)
                  }}
                />
                <button
                  type="button"
                  className="btn blue"
                  onClick={() => {
                    addTeams(team)
                    teamBox.current?.focus()
                  }}
                >
                  Add
                </button>
              </div>
              <p id="team-note" className={`hint ${hint.bad ? 'bad' : ''}`} aria-live="polite">
                {hint.text}
              </p>
              <ul className="chips">
                {d.teams.map((n) => (
                  <li key={n}>
                    {n}
                    <button type="button" aria-label={`Remove ${n}`} onClick={() => set({ teams: d.teams.filter((x) => x !== n) })}>
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <Pick
              legend="Who can see it"
              value={d.published}
              options={[
                ['yes', 'Everyone, also in Explore'],
                ['no', league ? 'Only the league’s staff for now' : 'Only me for now'],
              ]}
              onChange={(published) => set({ published })}
            />
            {error && (
              <p className="alert" role="alert">
                {error.message}
              </p>
            )}
            <div className="row">
              <button className="btn red" disabled={busy || me.isPending}>
                {busy ? 'Creating' : 'Create the tournament'}
              </button>
              {me.isSuccess && !me.data && <p className="hint">You make a free account next. The form is kept.</p>}
            </div>
          </form>
        </div>
        <aside className="poster" aria-label="Preview">
          <div className={`top ${league ? 'league' : ''}`} style={leagueStyle(league)}>
            <Court plain={!!league} />
            <b className="t">{d.name.trim() || 'Your tournament'}</b>
            <p>{[dateRange(d.date || null, null), d.place.trim()].filter(Boolean).join(', ') || 'Date and place'}</p>
          </div>
          <div className="pools">
            <p>
              {format}. {rulesText(d.rules)}.
            </p>
            {d.teams.length > 0 && (
              <ul>
                {d.teams.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </div>
  )
}
