import { type FormEvent, useState } from 'react'
import { Link } from 'react-router'
import { del, type GameSummary, patch, post, put, type Tournament } from '../../api'
import { byDay, useRefresh } from '../../data'
import { dayOf, localInput } from '../../time'
import { NumberField } from '../../ui/forms'
import { GameRow } from '../../ui/games'
import { GameTools } from '../../ui/GameTools'
import { Empty, Field, Seg, useAction, useNotices } from '../../ui/kit'

const CLASH = {
  court: 'Another game is on this court at the same time.',
  team: 'One of these teams plays another game at the same time.',
  order: 'This starts before a game that decides who plays here.',
}

export function Schedule({ t }: { t: Tournament }) {
  const [show, setShow] = useState<'open' | 'finished' | 'all'>('open')
  const games = t.games.filter((g) => show === 'all' || (show === 'finished') === (g.status === 'finished'))
  const days = byDay(games, (iso) => dayOf(iso, t.timezone))
  const clashes = Object.keys(t.clashes).length
  const untouched = t.games.length > 0 && t.games.every((g) => g.status === 'scheduled')
  return (
    <div className="stack">
      <Courts t={t} />
      {untouched && <Planner t={t} />}
      <section>
        <h2>Games</h2>
        {t.games.length ? (
          <>
            <Seg
              label="Which games"
              value={show}
              options={[
                ['open', 'To play'],
                ['finished', 'Finished'],
                ['all', 'All'],
              ]}
              onChange={setShow}
            />
            {clashes > 0 && (
              <p className="alert">
                {clashes} games have a problem with their time or court. They are marked below.
              </p>
            )}
            {!games.length && <p className="soft">{show === 'open' ? 'Every game is finished.' : 'No finished games yet.'}</p>}
            {days.map(([day, list]) => (
              <div key={day}>
                <h3 className="games-day">{day || 'No time yet'}</h3>
                <ul className="games">
                  {list.map((g) => (
                    <GameRow key={g.id} game={g} zone={t.timezone}>
                      {t.clashes[g.id]?.map((c) => (
                        <p key={c} className="hint bad">
                          {CLASH[c]}
                        </p>
                      ))}
                      <Slot t={t} game={g} />
                      <GameTools game={g} rules={t.rules} />
                    </GameRow>
                  ))}
                </ul>
              </div>
            ))}
          </>
        ) : (
          <Empty title="No games yet">
            <p>Games are made by the draw.</p>
            <Link className="btn red" to={`/t/${t.id}/manage/teams`}>
              Go to the draw
            </Link>
          </Empty>
        )}
      </section>
    </div>
  )
}

function Slot({ t, game: g }: { t: Tournament; game: GameSummary }) {
  const refresh = useRefresh(t.id)
  const { say } = useNotices()
  const saved = g.scheduled_at ? localInput(g.scheduled_at, t.timezone) : ''
  const [time, setTime] = useState<string | null>(null)
  const move = (change: object) =>
    patch(`/games/${g.id}/slot`, change)
      .then(refresh)
      .catch((e) => say(e.message, true))
  if (g.status === 'finished') return null
  return (
    <div className="slot">
      <input
        type="datetime-local"
        aria-label={`Time of ${g.title}`}
        value={time ?? saved}
        onChange={(e) => setTime(e.target.value)}
        onBlur={() => {
          if (time !== null && time !== saved) void move({ scheduled_at: time || null }).then(() => setTime(null))
          else setTime(null)
        }}
      />
      <select aria-label={`Court of ${g.title}`} value={g.court?.id ?? ''} onChange={(e) => move({ court_id: e.target.value || null })}>
        <option value="">No court</option>
        {t.courts.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
    </div>
  )
}

function Courts({ t }: { t: Tournament }) {
  const refresh = useRefresh(t.id)
  const { ask } = useNotices()
  const [busy, act, error] = useAction()
  const [name, setName] = useState('')
  const add = (e: FormEvent) => {
    e.preventDefault()
    void act(async () => {
      await post(`/tournaments/${t.id}/courts`, { name: name.trim() || `Court ${t.courts.length + 1}` })
      setName('')
      await refresh()
    })
  }
  return (
    <section>
      <h2>Courts</h2>
      <ul className="courts">
        {t.courts.map((c) => (
          <li key={c.id}>
            <input
              key={c.name}
              aria-label={`Name of ${c.name}`}
              defaultValue={c.name}
              maxLength={40}
              onBlur={(e) => {
                const value = e.target.value.trim()
                if (value && value !== c.name) void act(() => put(`/courts/${c.id}`, { name: value }).then(refresh))
                else e.target.value = c.name
              }}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
            <button
              type="button"
              className="link danger"
              onClick={() =>
                ask({
                  title: `Remove ${c.name}?`,
                  text: 'Games on it stay, without a court. Its scoring link stops working.',
                  yes: 'Remove the court',
                  run: () => del(`/courts/${c.id}`).then(refresh),
                })
              }
            >
              Remove
            </button>
          </li>
        ))}
      </ul>
      <form className="addcourt" onSubmit={add}>
        <input
          aria-label="Name of the new court"
          placeholder={`Court ${t.courts.length + 1}`}
          maxLength={40}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button className="btn small blue" disabled={busy}>
          Add a court
        </button>
      </form>
      {error && (
        <p className="alert" role="alert">
          {error.message}
        </p>
      )}
    </section>
  )
}

function Planner({ t }: { t: Tournament }) {
  const refresh = useRefresh(t.id)
  const { say } = useNotices()
  const [busy, act, error] = useAction()
  const planned = t.games.some((g) => g.scheduled_at)
  const [f, setF] = useState({
    day: t.starts_on ?? '',
    start: '09:00',
    end: '18:00',
    slot_minutes: t.rules.minutes ? Math.max(15, t.rules.minutes * 2) : 20,
    rest_slots: 1,
  })
  const send = (e: FormEvent) => {
    e.preventDefault()
    void act(async () => {
      await post(`/tournaments/${t.id}/schedule`, f)
      await refresh()
      say('Every game has a time and a court')
    })
  }
  return (
    <section>
      <h2>{planned ? 'Plan again' : 'Plan the day'}</h2>
      <p className="soft">
        Spreads all {t.games.length} games over {t.courts.length === 1 ? 'your court' : `your ${t.courts.length} courts`}, with rest between a
        team’s games. If one day is too short, it goes on the next day at the same hours. You can move single games afterwards.
      </p>
      <form className="plan" onSubmit={send}>
        <div className="two">
          <Field label="First day" type="date" required value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} />
          <Field label="First game" type="time" required value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} />
          <Field label="Courts close" type="time" required value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} />
          <NumberField
            label="Minutes per game"
            hint="With warm-up and stops"
            min={5}
            max={120}
            value={f.slot_minutes}
            onChange={(slot_minutes) => setF({ ...f, slot_minutes })}
          />
          <NumberField
            label="Games of rest"
            hint="Between two games of a team"
            min={0}
            max={5}
            value={f.rest_slots}
            onChange={(rest_slots) => setF({ ...f, rest_slots })}
          />
        </div>
        {error && (
          <p className="alert" role="alert">
            {error.message}
          </p>
        )}
        <div className="row">
          <button className="btn red" disabled={busy}>
            {busy ? 'Planning' : planned ? 'Plan all games again' : 'Plan all games'}
          </button>
        </div>
      </form>
    </section>
  )
}
