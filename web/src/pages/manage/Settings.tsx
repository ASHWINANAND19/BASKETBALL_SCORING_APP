import { useQuery, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useState } from 'react'
import { useNavigate } from 'react-router'
import { api, del, type LeagueCard, put, type Tournament, type TournamentFields } from '../../api'
import { useRefresh } from '../../data'
import { zones } from '../../time'
import { RulesForm } from '../../ui/forms'
import { Check, Field, Pick, useAction, useNotices } from '../../ui/kit'
import { editable } from './Teams'

export function Settings({ t }: { t: Tournament }) {
  const refresh = useRefresh(t.id)
  const client = useQueryClient()
  const go = useNavigate()
  const { ask, say } = useNotices()
  const [f, setF] = useState<TournamentFields>(() => editable(t))
  const [busy, act, error] = useAction()
  const set = (change: Partial<TournamentFields>) => setF({ ...f, ...change })
  const send = (e: FormEvent) => {
    e.preventDefault()
    void act(async () => {
      // Sign-up has its own switch, which may have changed since this page opened.
      await put(`/tournaments/${t.id}`, { ...f, registration_open: t.registration_open })
      await refresh()
      void client.invalidateQueries({ queryKey: ['tournaments'] })
      say('Settings saved')
    })
  }
  const started = t.games.some((g) => g.status !== 'scheduled')
  return (
    <div className="settings">
      <form onSubmit={send}>
        <Field label="Name" required maxLength={100} value={f.name} error={error?.fields.name} onChange={(e) => set({ name: e.target.value })} />
        <Field label="About" hint="Shown at the top of the public page: prizes, parking, what to bring.">
          {(props) => <textarea {...props} maxLength={4000} value={f.description} onChange={(e) => set({ description: e.target.value })} />}
        </Field>
        <Field label="Place" maxLength={160} value={f.location} onChange={(e) => set({ location: e.target.value })} />
        <div className="two">
          <Field label="First day" type="date" value={f.starts_on ?? ''} onChange={(e) => set({ starts_on: e.target.value || null })} />
          <Field
            label="Last day"
            type="date"
            min={f.starts_on ?? undefined}
            value={f.ends_on ?? ''}
            onChange={(e) => set({ ends_on: e.target.value || null })}
          />
        </div>
        <Field label="Time zone" hint="All times on the schedule are in this zone." error={error?.fields.timezone}>
          {(props) => (
            <select {...props} value={f.timezone} onChange={(e) => set({ timezone: e.target.value })}>
              {[...new Set([f.timezone, ...zones()])].map((z) => (
                <option key={z} value={z}>
                  {z.replaceAll('_', ' ')}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Check
          label="Everyone can see this tournament"
          hint="It has a public page and is listed in Explore. Off: only you and your helpers."
          checked={f.published}
          onChange={(published) => set({ published })}
        />
        <Pick
          legend="Player names on public pages"
          value={f.name_display}
          options={[
            ['full', 'Full name'],
            ['first', 'First name only'],
            ['number', 'Shirt number only'],
          ]}
          onChange={(name_display) => set({ name_display })}
        />
        <p className="hint">For young players, show first names or numbers.</p>
        <RulesForm value={f.rules} onChange={(rules) => set({ rules })} error={error} />
        {started && <p className="note">Games that have started keep the rules they started with.</p>}
        {error && (
          <p className="alert" role="alert">
            {error.message}
          </p>
        )}
        <div className="row">
          <button className="btn red" disabled={busy}>
            {busy ? 'Saving' : 'Save the settings'}
          </button>
        </div>
      </form>
      {t.role === 'owner' && <LeagueChoice t={t} />}
      {t.role === 'owner' && (
        <section>
          <h2>Delete</h2>
          <p className="soft">Removes the tournament with all its games, results and stats. Your teams stay.</p>
          <button
            type="button"
            className="link danger"
            onClick={() =>
              ask({
                title: `Delete ${t.name}?`,
                text: 'All games, results and player stats of this tournament are deleted. This cannot be undone.',
                yes: 'Delete the tournament',
                run: async () => {
                  await del(`/tournaments/${t.id}`)
                  void client.invalidateQueries({ queryKey: ['tournaments'] })
                  go('/', { replace: true })
                },
              })
            }
          >
            Delete this tournament
          </button>
        </section>
      )}
    </div>
  )
}

/** Puts the tournament in a league, or takes it out. */
function LeagueChoice({ t }: { t: Tournament }) {
  const refresh = useRefresh(t.id)
  const client = useQueryClient()
  const { ask } = useNotices()
  const [picked, setPicked] = useState('')
  const leagues = useQuery({ queryKey: ['leagues'], queryFn: () => api<LeagueCard[]>('/leagues') })
  const open = (leagues.data ?? []).filter((l) => l.role !== 'scorer' && l.id !== t.league?.id)
  const move = async (league_id: string | null) => {
    await put(`/tournaments/${t.id}/league`, { league_id })
    await refresh()
    for (const key of ['tournaments', 'league', 'rankings']) void client.invalidateQueries({ queryKey: [key] })
    setPicked('')
  }
  if (!t.league && !open.length) return null
  const to = open.find((l) => l.id === picked)
  return (
    <section>
      <h2>League</h2>
      {t.league ? (
        <>
          <p>This tournament is part of {t.league.name}. The league’s staff can help run it, and its results count in the rankings.</p>
          <button
            type="button"
            className="link danger"
            onClick={() =>
              ask({
                title: `Take it out of ${t.league!.name}?`,
                text: 'The league’s staff can no longer open or change it, and its results leave the rankings. The tournament stays yours.',
                yes: 'Take it out',
                run: () => move(null),
              })
            }
          >
            Take it out of the league
          </button>
        </>
      ) : (
        <div className="addrow">
          <select aria-label="League" value={picked} onChange={(e) => setPicked(e.target.value)}>
            <option value="">Choose a league</option>
            {open.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn blue"
            disabled={!to}
            onClick={() =>
              to &&
              ask({
                title: `Move it to ${to.name}?`,
                text:
                  to.role === 'owner'
                    ? 'The league’s staff can then help run this tournament, and its results count in the rankings.'
                    : 'The tournament then belongs to the league’s owner. You can still run it as one of the league’s organizers, but not delete it or take it out again.',
                yes: 'Move it',
                run: () => move(to.id),
              })
            }
          >
            Move
          </button>
        </div>
      )}
    </section>
  )
}
