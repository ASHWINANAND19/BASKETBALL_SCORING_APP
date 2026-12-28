import { useQuery, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useState } from 'react'
import { Link } from 'react-router'
import { api, type Category, type CategoryFields, del, type Entry, patch, post, put, type Team, type Tournament } from '../../api'
import { useRefresh } from '../../data'
import { NumberField, TeamForm } from '../../ui/forms'
import { Check, CopyButton, Dialog, Empty, Field, Pick as Choice, Seg, useAction, useNotices } from '../../ui/kit'
import { FORMATS, poolsFor } from '../NewTournament'

type Known = Pick<Team, 'id' | 'name'> & { players: { id: string; name: string }[] }

export function TeamsAndDraw({ t }: { t: Tournament }) {
  const [picked, setPicked] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const c = t.categories.find((x) => x.id === picked) ?? t.categories[0]
  return (
    <div className="stack">
      <div className="row between">
        {t.categories.length > 1 ? (
          <Seg label="Category" value={c.id} options={t.categories.map((x) => [x.id, x.name])} onChange={setPicked} />
        ) : (
          <span />
        )}
        {t.categories.length > 0 && (
          <button type="button" className="link" onClick={() => setAdding(true)}>
            Add a category
          </button>
        )}
      </div>
      {c ? (
        <CategoryPanel key={c.id} t={t} c={c} />
      ) : (
        <Empty title="Start with a category">
          <p>A category has its own teams, draw and winner. Most tournaments need just one, for example Open or Under 18.</p>
          <button type="button" className="btn red" onClick={() => setAdding(true)}>
            Add a category
          </button>
        </Empty>
      )}
      {adding && (
        <Dialog title="New category" onClose={() => setAdding(false)}>
          <CategoryForm
            t={t}
            onDone={(id) => {
              setAdding(false)
              if (id) setPicked(id)
            }}
          />
        </Dialog>
      )}
    </div>
  )
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

function CategoryPanel({ t, c }: { t: Tournament; c: Category }) {
  const refresh = useRefresh(t.id)
  const client = useQueryClient()
  const { ask, say } = useNotices()
  const [busy, act, error] = useAction()
  const [open, setOpen] = useState<'format' | 'add' | Entry | null>(null)
  const { roster_min: min } = t.rules
  const approved = c.entries.filter((e) => e.status === 'approved')
  const pending = c.entries.filter((e) => e.status === 'pending')
  const rejected = c.entries.filter((e) => e.status === 'rejected')
  const short = approved.filter((e) => e.players.length < min)
  const games = t.games.filter((g) => g.category_id === c.id)
  const started = games.some((g) => g.status !== 'scheduled')

  const change = (run: () => Promise<unknown>, message?: string) =>
    act(async () => {
      await run()
      await refresh()
      if (message) say(message)
    })
  const row = (e: Entry) => (
    <li key={e.id}>
      <div>
        <b>{e.team.name}</b>
        <small className={e.players.length < min ? 'bad' : ''}>
          {e.players.length
            ? e.players.map((p) => p.name).join(', ')
            : e.status === 'approved'
              ? 'No players yet'
              : ''}
          {e.players.length > 0 && e.players.length < min && `, needs ${min}`}
        </small>
        {e.contact && <small>Contact: {e.contact}</small>}
      </div>
      <div className="row tight">
        {e.status === 'approved' && (
          <>
            {!c.drawn && <Seed entry={e} save={(seed) => change(() => patch(`/entries/${e.id}`, { seed }))} />}
            <button type="button" className="link" onClick={() => setOpen(e)}>
              Edit
            </button>
          </>
        )}
        {e.status !== 'approved' && !c.drawn && (
          <button
            type="button"
            className="btn small blue"
            disabled={busy}
            onClick={() => change(() => patch(`/entries/${e.id}`, { status: 'approved' }), `${e.team.name} is in`)}
          >
            Accept
          </button>
        )}
        {e.status === 'pending' && !c.drawn && (
          <button
            type="button"
            className="link"
            disabled={busy}
            onClick={() => change(() => patch(`/entries/${e.id}`, { status: 'rejected' }))}
          >
            Decline
          </button>
        )}
        {!c.drawn && e.status !== 'pending' && (
          <button
            type="button"
            className="link danger"
            onClick={() =>
              ask({
                title: `Take out ${e.team.name}?`,
                text: 'The team leaves this category. It stays in the list of teams it belongs to.',
                yes: 'Take it out',
                run: () => del(`/entries/${e.id}`).then(refresh),
              })
            }
          >
            Remove
          </button>
        )}
      </div>
    </li>
  )
  return (
    <>
      <section>
        <div className="row between">
          <h2>{c.name}</h2>
          <button type="button" className="link" onClick={() => setOpen('format')}>
            Change
          </button>
        </div>
        <p>{formatText(c)}</p>
      </section>

      <section>
        <div className="row between">
          <h2>{approved.length ? count(approved.length, 'team') : 'Teams'}</h2>
          {!c.drawn && (
            <button type="button" className="btn small blue" onClick={() => setOpen('add')}>
              Add a team
            </button>
          )}
        </div>
        {pending.length > 0 && (
          <div className="waiting">
            <h3>Signed up, waiting for you</h3>
            <ul className="rows">{pending.map(row)}</ul>
          </div>
        )}
        {approved.length ? (
          <ul className="rows">{approved.map(row)}</ul>
        ) : (
          <p className="soft">Add teams yourself, or let them sign up with a link.</p>
        )}
        {rejected.length > 0 && (
          <details>
            <summary>Declined ({rejected.length})</summary>
            <ul className="rows">{rejected.map(row)}</ul>
          </details>
        )}
        <SignUpLink t={t} drawn={c.drawn} />
      </section>

      <section>
        <h2>Draw</h2>
        {error && (
          <p className="alert" role="alert">
            {error.message}
          </p>
        )}
        {c.drawn ? (
          <>
            <ul className="drawn">
              {c.pools.map((p) => (
                <li key={p.id}>
                  <h3>{p.name === 'Table' ? c.name : p.name}</h3>
                  {p.rows.map((r) => (
                    <p key={r.team.id}>{r.team.name}</p>
                  ))}
                </li>
              ))}
              {!c.pools.length &&
                games
                  .filter((g) => g.stage === 'bracket' && (g.team_a.id || g.team_b.id))
                  .map((g) => (
                    <li key={g.id}>
                      <h3>{g.title}</h3>
                      <p>{g.team_a.name}</p>
                      <p>{g.team_b.name}</p>
                    </li>
                  ))}
            </ul>
            <p className="soft">
              {count(games.length, 'game')} made.{' '}
              {started ? 'Games have started, so the draw is fixed.' : 'Clear the draw to change the teams or the format.'}
            </p>
            <div className="row" style={{ marginTop: 18 }}>
              <Link className="btn red" to={`/t/${t.id}/manage/schedule`}>
                Set courts and times
              </Link>
              {!started && (
                <button
                  type="button"
                  className="btn plain"
                  onClick={() =>
                    ask({
                      title: 'Clear the draw?',
                      text: 'All games of this category and their times are deleted. The teams stay.',
                      yes: 'Clear the draw',
                      run: () => del(`/categories/${c.id}/draw`).then(refresh),
                    })
                  }
                >
                  Clear the draw
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <p>
              Teams are drawn at random. Give the strongest teams a seed (1 is the best) to keep them apart
              {c.format === 'league' ? ' in the running order' : ''}.
            </p>
            {short.length > 0 && (
              <p className="hint">
                {count(short.length, 'team')} still need{short.length === 1 ? 's' : ''} players. You can draw now and add them before they
                play.
              </p>
            )}
            {pending.length > 0 && <p className="hint">Teams that are still waiting are left out of the draw.</p>}
            <button
              type="button"
              className="btn red"
              style={{ marginTop: 18 }}
              disabled={busy || approved.length < 2}
              onClick={() => change(() => post(`/categories/${c.id}/draw`), 'The draw is made')}
            >
              {busy ? 'Drawing' : 'Make the draw'}
            </button>
            {approved.length < 2 && <p className="hint">You need at least 2 teams.</p>}
          </>
        )}
      </section>

      {open === 'format' && (
        <Dialog title="Change the category" onClose={() => setOpen(null)}>
          <CategoryForm t={t} c={c} onDone={() => setOpen(null)} />
        </Dialog>
      )}
      {open === 'add' && (
        <Dialog title="Add a team" onClose={() => setOpen(null)}>
          <AddTeam t={t} c={c} added={() => Promise.all([refresh(), client.invalidateQueries({ queryKey: ['league-teams'] })])} onClose={() => setOpen(null)} />
        </Dialog>
      )}
      {open && typeof open === 'object' && (
        <Dialog title={open.team.name} onClose={() => setOpen(null)}>
          <TeamForm
            start={{ name: open.team.name, players: open.players }}
            save="Save the team"
            saved
            submit={async (team) => {
              await patch(`/entries/${open.id}`, { team })
              await refresh()
              say('Team saved')
              setOpen(null)
            }}
          />
        </Dialog>
      )}
    </>
  )
}

function formatText(c: Category): string {
  const third = c.third_place ? ', with a game for third place' : ''
  if (c.format === 'league') return `Everyone plays everyone ${c.double_round ? 'twice' : 'once'}. The top of the table wins.`
  if (c.format === 'knockout') return `Knockout${third}.`
  return `${count(c.pool_count, 'pool')}, ${c.double_round ? 'played twice, ' : ''}then the best ${
    c.advance_per_pool === 1 ? 'team' : c.advance_per_pool
  } of each play a knockout${third}.`
}

function Seed({ entry, save }: { entry: Entry; save: (seed: number | null) => void }) {
  const [text, setText] = useState<string | null>(null)
  const now = entry.seed ? String(entry.seed) : ''
  return (
    <label className="seed">
      Seed
      <input
        inputMode="numeric"
        aria-label={`Seed of ${entry.team.name}`}
        value={text ?? now}
        onChange={(e) => setText(e.target.value.replace(/\D/g, '').slice(0, 3))}
        onBlur={() => {
          if (text !== null && text !== now) save(Number(text) || null)
          setText(null)
        }}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
    </label>
  )
}

function CategoryForm({ t, c, onDone }: { t: Tournament; c?: Category; onDone: (id?: string) => void }) {
  const refresh = useRefresh(t.id)
  const { ask } = useNotices()
  const [busy, act, error] = useAction()
  const teams = c?.entries.filter((e) => e.status === 'approved').length ?? 0
  const [f, setF] = useState<CategoryFields>({
    name: c?.name ?? '',
    format: c?.format ?? 'pools_knockout',
    pool_count: c?.pool_count ?? 2,
    advance_per_pool: c?.advance_per_pool ?? 2,
    double_round: c?.double_round ?? false,
    third_place: c?.third_place ?? true,
  })
  const set = (change: Partial<CategoryFields>) => setF({ ...f, ...change })
  const send = (e: FormEvent) => {
    e.preventDefault()
    void act(async () => {
      if (c) await put(`/categories/${c.id}`, f)
      const made = c ?? (await post<Category>(`/tournaments/${t.id}/categories`, f))
      await refresh()
      onDone(made.id)
    })
  }
  return (
    <form onSubmit={send}>
      <Field
        label="Name"
        placeholder="Open, Women, Under 18"
        required
        maxLength={60}
        value={f.name}
        onChange={(e) => set({ name: e.target.value })}
      />
      {c?.drawn ? (
        <p className="note">The draw is made. Clear it to change the format.</p>
      ) : (
        <>
          <Choice legend="Format" value={f.format} options={FORMATS} onChange={(format) => set({ format })} />
          {f.format === 'pools_knockout' && (
            <div className="two">
              <NumberField
                label="Pools"
                min={1}
                max={16}
                value={f.pool_count}
                onChange={(pool_count) => set({ pool_count })}
                hint={teams >= 6 && poolsFor(teams) !== f.pool_count ? `${poolsFor(teams)} pools suit ${teams} teams.` : undefined}
              />
              <NumberField
                label="Through from each"
                min={1}
                max={4}
                value={f.advance_per_pool}
                onChange={(advance_per_pool) => set({ advance_per_pool })}
              />
            </div>
          )}
          {f.format !== 'knockout' && (
            <Check
              label="Play everyone twice"
              checked={f.double_round}
              onChange={(double_round) => set({ double_round })}
            />
          )}
          {f.format !== 'league' && (
            <Check
              label="Game for third place"
              checked={f.third_place}
              onChange={(third_place) => set({ third_place })}
            />
          )}
        </>
      )}
      {error && (
        <p className="alert" role="alert">
          {error.message}
        </p>
      )}
      <div className="row between">
        <button className="btn red" disabled={busy}>
          {busy ? 'Saving' : c ? 'Save' : 'Add the category'}
        </button>
        {c && t.categories.length > 1 && (
          <button
            type="button"
            className="link danger"
            onClick={() => {
              onDone()
              ask({
                title: `Delete ${c.name}?`,
                text: 'Its teams leave the tournament and its games are deleted. This cannot be undone.',
                yes: 'Delete the category',
                run: () => del(`/categories/${c.id}`).then(refresh),
              })
            }}
          >
            Delete
          </button>
        )}
      </div>
    </form>
  )
}

function AddTeam({ t, c, added, onClose }: { t: Tournament; c: Category; added: () => Promise<unknown>; onClose: () => void }) {
  const [how, setHow] = useState<'new' | 'mine' | 'league'>('new')
  const [again, setAgain] = useState(0)
  const { say } = useNotices()
  const [busy, act, error] = useAction()
  const mine = useQuery({ queryKey: ['teams'], queryFn: () => api<Known[]>('/teams') })
  const league = useQuery({
    queryKey: ['league-teams', t.league?.id],
    queryFn: () => api<Known[]>(`/leagues/${t.league!.id}/teams`),
    enabled: !!t.league,
  })
  const entered = new Set(c.entries.map((e) => e.team.id))
  const notYet = (teams: Known[] | undefined) => (teams ?? []).filter((x) => !entered.has(x.id))
  const known = { mine: notYet(mine.data), league: notYet(league.data) }
  const listed = how === 'new' ? [] : known[how]
  const choices: [typeof how, string][] = [['new', 'New team']]
  if (known.league.length) choices.push(['league', 'Played in this league'])
  if (known.mine.length) choices.push(['mine', 'One of my teams'])
  return (
    <>
      {choices.length > 1 && <Seg label="Which team" value={listed.length ? how : 'new'} options={choices} onChange={setHow} />}
      {t.league && how === 'new' && choices.length > 1 && (
        <p className="hint">Has the team played in the league before? Choose it from the list, so its results add up in the rankings.</p>
      )}
      {!listed.length ? (
        <TeamForm
          key={again}
          save="Add the team"
          saved
          submit={async (team) => {
            await post(`/categories/${c.id}/entries`, team)
            await added()
            say(`${team.name} is in`)
            setAgain(again + 1) // ready for the next one
          }}
        />
      ) : (
        <>
          {error && <p className="alert">{error.message}</p>}
          <ul className="rows">
            {listed.map((x) => (
              <li key={x.id}>
                <div>
                  <b>{x.name}</b>
                  <small>{x.players.map((p) => p.name).join(', ')}</small>
                </div>
                <button
                  type="button"
                  className="btn small blue"
                  disabled={busy}
                  onClick={() =>
                    act(async () => {
                      await post(`/categories/${c.id}/entries`, { team_id: x.id })
                      await added()
                    })
                  }
                >
                  Add
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      <button type="button" className="link" onClick={onClose}>
        Done
      </button>
    </>
  )
}

function SignUpLink({ t, drawn }: { t: Tournament; drawn: boolean }) {
  const refresh = useRefresh(t.id)
  const [busy, act, error] = useAction()
  const url = `${location.origin}/register/${t.registration_code}`
  if (drawn && !t.registration_open) return null
  return (
    <div className="signup-link">
      <Check
        label="Let teams sign up with a link"
        hint="They need no account, and you accept each team before it is in."
        checked={t.registration_open}
        onChange={(registration_open) =>
          !busy && act(() => put(`/tournaments/${t.id}`, { ...editable(t), registration_open }).then(refresh))
        }
      />
      {error && <p className="alert">{error.message}</p>}
      {t.registration_open && (
        <div className="row">
          <input readOnly value={url} aria-label="Sign-up link" onFocus={(e) => e.target.select()} />
          <CopyButton text={url} label="Copy link" className="btn small blue" />
        </div>
      )}
    </div>
  )
}

/** Only what the settings form may send back. */
export const editable = (t: Tournament) => ({
  name: t.name,
  description: t.description,
  location: t.location,
  starts_on: t.starts_on,
  ends_on: t.ends_on,
  timezone: t.timezone,
  published: t.published,
  name_display: t.name_display,
  registration_open: t.registration_open,
  rules: t.rules,
})
