import './scorer.css'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Link, useParams } from 'react-router'
import { api, type FoulKind, type Game, post, scoringLink, type Side, stamped } from '../api'
import { gameKey } from '../data'
import { type GameEvent, lastPlay, lastUndone, remainingMs, untimed } from '../game/rules'
import { type NewEvent, ScorerStore } from '../game/store'
import { awardText, foulText, sentence, sideName } from '../game/words'
import { useLive } from '../live'
import { clockText } from '../time'
import { useAwake } from '../ui/awake'
import { BackIcon, calm, Check, Dialog, Failed, Field, Flip, Pips, Skeleton, useAction, useNotices, useTitle } from '../ui/kit'

const SIDES = ['A', 'B'] as const

export default function Scorer() {
  const { id = '' } = useParams()
  const client = useQueryClient()
  // Always from the server: taps still waiting on this device are added to the newest copy.
  const { data: game, error, refetch, isFetchedAfterMount } = useQuery({
    queryKey: gameKey(id),
    queryFn: () => api<Game>(`/games/${id}`),
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
  })
  useTitle(game ? `Score ${game.team_a.name} v ${game.team_b.name}` : 'Scorer')
  const loaded = useCallback((g: Game) => client.setQueryData(gameKey(id), g), [client, id])

  if (error && !game) return <Failed error={error} retry={refetch} />
  if (!game || !isFetchedAfterMount) return <Skeleton />
  if (!game.role)
    return (
      <Notice title="This game needs a scoring link">
        <p>Ask the organizer for a link, or sign in if you help run this tournament.</p>
        <div className="row">
          <Link className="btn red" to={`/g/${id}`}>
            Watch the game
          </Link>
          <Link className="btn white" to={`/signin?next=/g/${id}/score`}>
            Sign in
          </Link>
        </div>
      </Notice>
    )
  if (game.status === 'scheduled') return <Lineups game={game} started={loaded} />
  if (game.result_type === 'manual' || game.result_type === 'forfeit')
    return (
      <Notice title="This game has a result">
        <p>The organizer entered it without scoring the game here.</p>
        <Link className="btn red" to={homeOf(game)}>
          Back
        </Link>
      </Notice>
    )
  return <Pad key={id} first={game} />
}

/** Where the scorer came from: their link's list of games, the tournament, or their own games. */
function homeOf(g: Game): string {
  const token = scoringLink(g.id)
  if (token) return `/s/${token}`
  return g.tournament ? `/t/${g.tournament.id}` : '/play'
}

const Notice = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="lineups">
    <div className="in form">
      <h1>{title}</h1>
      {children}
    </div>
  </div>
)

/* Before the game: who plays */

function Lineups({ game, started }: { game: Game; started: (g: Game) => void }) {
  const { roster_min: min, roster_max: max } = game.rules
  const rosters = game.rosters ?? { A: [], B: [] }
  const [out, setOut] = useState<Set<string>>(
    () => new Set(SIDES.flatMap((s) => rosters[s].slice(max).map((p) => `${s}${p.id}`))),
  )
  const [busy, act, error] = useAction()
  const known = game.team_a.id && game.team_b.id
  const playing = (s: Side) => rosters[s].filter((p) => !out.has(s + p.id))
  const short = SIDES.filter((s) => playing(s).length < min || playing(s).length > max)
  const toggle = (key: string) => {
    const next = new Set(out)
    if (!next.delete(key)) next.add(key)
    setOut(next)
  }
  if (!known)
    return (
      <Notice title="The teams are not decided yet">
        <p>
          {game.team_a.name} plays {game.team_b.name}. This game opens as soon as the earlier ones are finished.
        </p>
        <Link className="btn red" to={homeOf(game)}>
          Back
        </Link>
      </Notice>
    )
  return (
    <div className="lineups">
      <div className="in">
        <Link className="back" to={homeOf(game)} aria-label="Back">
          <BackIcon />
        </Link>
        <h1>Who is playing?</h1>
        <p>
          {game.title}
          {game.court && `, ${game.court.name}`}
        </p>
        <div className="sides">
          {SIDES.map((s) => (
            <section key={s} className={s.toLowerCase()}>
              <h2>{sideName(game, s)}</h2>
              {rosters[s].map((p) => (
                <Check
                  key={p.id}
                  label={p.number ? `${p.number}  ${p.name}` : p.name}
                  checked={!out.has(s + p.id)}
                  onChange={() => toggle(s + p.id)}
                />
              ))}
              <p className={short.includes(s) ? 'bad' : ''}>
                {playing(s).length < min
                  ? `Needs at least ${min} players. The organizer can add them.`
                  : playing(s).length > max
                    ? `At most ${max} can play. Untick ${playing(s).length - max}.`
                    : `${playing(s).length} playing`}
              </p>
            </section>
          ))}
        </div>
        {error && (
          <p className="alert" role="alert">
            {error.message}
          </p>
        )}
        <button
          type="button"
          className="btn red"
          disabled={busy || short.length > 0}
          onClick={() =>
            act(async () => {
              const ids = (s: Side) => playing(s).map((p) => p.id)
              started(await post<Game>(`/games/${game.id}/start`, { players_a: ids('A'), players_b: ids('B') }))
            })
          }
        >
          {busy ? 'Opening' : 'Open the scorer'}
        </button>
      </div>
    </div>
  )
}

/* The scoring pad */

type Pick = { side: Side; player?: string }
interface Action {
  key: string
  label: string
  name: string
  event: (p: Pick) => NewEvent
  /** Needs a player, not just a team. */
  personal?: boolean
}
const foul = (kind: FoulKind) => (p: Pick): NewEvent => ({ type: 'foul', kind, ...p })
const ACTIONS: Action[] = [
  { key: 'p1', label: '+1', name: '1 point', event: (p) => ({ type: 'point', value: 1, ...p }) },
  { key: 'p2', label: '+2', name: '2 points', event: (p) => ({ type: 'point', value: 2, ...p }) },
  { key: 'ft', label: 'Free throw', name: 'Free throw', event: (p) => ({ type: 'point', value: 1, free: true, ...p }) },
  { key: 'foul', label: 'Foul', name: 'Foul', event: foul('personal') },
  { key: 'reb', label: 'Rebound', name: 'Rebound', event: (p) => ({ type: 'rebound', ...p }), personal: true },
  { key: 'ast', label: 'Assist', name: 'Assist', event: (p) => ({ type: 'assist', ...p }), personal: true },
  { key: 'tech', label: 'Technical', name: 'Technical foul', event: foul('technical') },
  { key: 'uns', label: 'Unsports.', name: 'Unsportsmanlike foul', event: foul('unsportsmanlike') },
]

function Pad({ first }: { first: Game }) {
  const client = useQueryClient()
  const { say } = useNotices()
  const [store] = useState(
    () =>
      new ScorerStore(first, {
        send: (events) => post<Game>(`/games/${first.id}/events`, { events }),
        reload: () => api<Game>(`/games/${first.id}`),
        onProblem: (m) => say(m, true),
      }),
  )
  const { game, events, state, waiting, offline } = useSyncExternalStore(store.subscribe, store.read)
  const [pick, setPick] = useState<Pick | null>(null)
  const [more, setMore] = useState(false)
  /** The scorer closed the "game over" card to add a late basket. */
  const [late, setLate] = useState(false)
  const [busy, act, error] = useAction()
  const pad = useRef<HTMLDivElement>(null)
  const shot = useShotClock(game.rules.shot_clock)
  const live = game.status === 'live'
  const over = state.needs !== null
  const running = state.clock.running_since !== null
  const free = untimed(game.rules, state)

  useLive('game', game.id, (data) => data.game && store.receive(stamped(data.game)))
  useAwake(live)

  useEffect(() => {
    store.resume()
    return () => {
      store.dispose()
      void client.invalidateQueries({ queryKey: gameKey(first.id) })
    }
  }, [store])
  useEffect(() => {
    if (!waiting) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    addEventListener('beforeunload', warn)
    return () => removeEventListener('beforeunload', warn)
  }, [waiting > 0])

  // The horn. Whoever scores sends it, so everyone's clock stops at zero.
  useEffect(() => {
    if (!live || !running) return
    const left = remainingMs(state.clock, store.now())
    const t = setTimeout(() => {
      store.add({ type: 'period_end' })
      navigator.vibrate?.([200, 80, 200])
    }, left)
    return () => clearTimeout(t)
  }, [live, running, state.clock.remaining_ms, state.clock.running_since])
  // The shot clock follows the game clock.
  useEffect(() => {
    if (!free) shot.run(running)
  }, [running, free])
  useEffect(() => {
    if (over) shot.run(false)
    else setLate(false)
  }, [over])

  // The organizer cleared the game: back to choosing who plays.
  const cleared = game.status === 'scheduled'
  useEffect(() => {
    if (cleared) void client.invalidateQueries({ queryKey: gameKey(game.id) })
  }, [cleared])

  const play = (event: NewEvent) => {
    if (!store.add(event)) return
    navigator.vibrate?.(12)
    if (event.type === 'point' || event.type === 'rebound') shot.reset()
    setPick(null)
  }
  const press = (a: Action) => {
    if (!pick || (a.personal && !pick.player)) {
      if (!calm())
        pad.current?.querySelectorAll('.five').forEach((f) =>
          f.animate([{ transform: 'none' }, { transform: 'translateY(-7px)' }, { transform: 'none' }], {
            duration: 320,
            easing: 'ease-out',
          }),
        )
      return
    }
    play(a.event(pick))
  }
  const last = useMemo(() => lastPlay(events), [events])
  const undone = useMemo(() => lastUndone(events), [events])
  const undo = () => {
    if (!last || !live) return
    store.add({ type: 'void', target: last.id })
    setPick(null)
  }
  const redo = () => undone && live && store.add({ type: 'restore', target: undone.id })
  const toggleClock = () => {
    if (!live || (over && !state.period_over)) return
    if (free) return shot.run(!shot.running)
    if (running) store.add({ type: 'clock_stop' })
    else if (store.add({ type: 'clock_start' })) {
      if (shot.left() <= 0) shot.reset()
      shot.run(true)
    }
  }
  const nudge = (ms: number) => {
    const now = remainingMs(state.clock, store.now())
    const most = (state.phase === 'overtime' ? game.rules.overtime_minutes : game.rules.minutes) * 60_000
    store.add({ type: 'clock_set', remaining_ms: Math.round(Math.min(most, Math.max(1000, now + ms))) })
  }
  const finish = (early: boolean) =>
    act(async () => {
      if (!(await store.flush())) {
        say('No connection yet. Everything is kept on this device; save again once you are online.', true)
        return
      }
      store.receive(await post<Game>(`/games/${game.id}/finish`, { early }))
      setMore(false)
    })

  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return
      if (e.key === 'u') undo()
      if (e.key === ' ' && !(e.target as Element).closest('button, a, input')) {
        e.preventDefault()
        toggleClock()
      }
    }
    addEventListener('keydown', keys)
    return () => removeEventListener('keydown', keys)
  })

  if (cleared) return <Skeleton />

  const actions = ACTIONS.filter(
    (a) => (a.key !== 'reb' || game.rules.track_rebounds) && (a.key !== 'ast' || game.rules.track_assists),
  )
  const chosen = pick && (game.players.find((p) => p.id === pick.player)?.name ?? sideName(game, pick.side))
  const message = chosen
    ? `${chosen}: what happened?`
    : state.award
      ? awardText(game, state.award)
      : last
        ? sentence(game, last)
        : 'Tap a player, then what they did.'

  return (
    <div className="scorer" ref={pad}>
      <h1 className="sr">
        {game.team_a.name} against {game.team_b.name}, scorer
      </h1>
      <div className="clock">
        <Link className="back" to={homeOf(game)} aria-label="Back">
          <BackIcon />
        </Link>
        {!free && (
          <button type="button" className="nudge" aria-label="Take 1 second off the clock" onClick={() => nudge(-1000)}>
            −1
          </button>
        )}
        {free && !game.rules.shot_clock ? (
          <p className="time">
            <span>{state.phase === 'overtime' ? 'Overtime' : `First to ${game.rules.target_score}`}</span>
          </p>
        ) : (
          <TimeButton
            on={free ? shot.running : running}
            text={() =>
              free ? (state.phase === 'overtime' ? 'OT' : 'Play') : clockText(remainingMs(state.clock, store.now()))
            }
            onClick={toggleClock}
          />
        )}
        {!free && (
          <button type="button" className="nudge" aria-label="Add 1 second to the clock" onClick={() => nudge(1000)}>
            +1
          </button>
        )}
        {game.rules.shot_clock > 0 && <ShotButton clock={shot} length={game.rules.shot_clock} />}
      </div>

      {SIDES.map((s) => (
        <Team
          key={s}
          game={game}
          side={s}
          fouls={state[s].fouls}
          score={state[s].score}
          timeouts={game.rules.timeouts - state[s].timeouts}
          picked={pick?.side === s && !pick.player}
          onPick={() => setPick(pick?.side === s && !pick.player ? null : { side: s })}
          onTimeout={() => play({ type: 'timeout', side: s })}
        />
      ))}

      {SIDES.map((s) => (
        <div key={s} className={`five ${s.toLowerCase()}`} role="group" aria-label={`${sideName(game, s)} players`}>
          {game.players
            .filter((p) => p.side === s)
            .map((p) => {
              const line = state.players[p.id]
              const on = pick?.player === p.id
              return (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={on}
                  disabled={line.out}
                  onClick={() => setPick(on ? null : { side: s, player: p.id })}
                >
                  <span>
                    <b>{p.name}</b>
                    <small>
                      {p.number && `No. ${p.number}, `}
                      {line.out
                        ? 'out of the game'
                        : line.fouls
                          ? `${line.fouls} foul${line.fouls > 1 ? 's' : ''}`
                          : 'no fouls'}
                    </small>
                  </span>
                  <em aria-label={`${line.points} points`}>{line.points}</em>
                </button>
              )
            })}
        </div>
      ))}

      <div className="dock ink">
        <div className="lastly">
          <p aria-live="polite" className={state.award && !pick ? 'award' : ''}>
            {message}
          </p>
          {undone && (
            <button type="button" onClick={redo}>
              Redo
            </button>
          )}
          <button type="button" onClick={undo} disabled={!last}>
            Undo
          </button>
          <button type="button" onClick={() => setMore(true)} aria-label="More: other fouls, set the clock, end the game">
            More
          </button>
        </div>
        {over && late ? (
          <button type="button" className="btn red end" onClick={() => setLate(false)}>
            No more late baskets
          </button>
        ) : (
          (offline || waiting > 3) && (
            <p className="kept" role="status">
              {offline ? 'No connection. ' : 'Sending. '}
              {waiting} action{waiting === 1 ? ' is' : 's are'} kept on this device.
            </p>
          )
        )}
        <div className={`acts ${pick ? '' : 'off'}`}>
          {actions.map((a) => (
            <button key={a.key} type="button" aria-label={a.name} onClick={() => press(a)}>
              {a.label}
            </button>
          ))}
        </div>
      </div>

      {(!live || (over && !late)) && (
        <Over
          game={game}
          state={state}
          last={last}
          busy={busy}
          error={error?.message}
          onFinish={() => finish(false)}
          onOvertime={() => store.add({ type: 'overtime_start' })}
          onUndo={undo}
          onLate={() => setLate(true)}
          onReopen={() => act(async () => store.receive(await post<Game>(`/games/${game.id}/reopen`)))}
        />
      )}
      {more && live && (
        <More
          game={game}
          tied={state.A.score === state.B.score}
          timed={!free}
          left={remainingMs(state.clock, store.now())}
          busy={busy}
          error={error?.message}
          onClose={() => setMore(false)}
          onSendOff={(p) => {
            play({ type: 'foul', kind: 'disqualifying', ...p })
            setMore(false)
          }}
          onSet={(remaining_ms) => {
            if (store.add({ type: 'clock_set', remaining_ms })) setMore(false)
          }}
          onEnd={() => finish(!over)}
        />
      )}
    </div>
  )
}

function Team({
  game,
  side,
  score,
  fouls,
  timeouts,
  picked,
  onPick,
  onTimeout,
}: {
  game: Game
  side: Side
  score: number
  fouls: number
  timeouts: number
  picked: boolean
  onPick: () => void
  onTimeout: () => void
}) {
  const name = sideName(game, side)
  return (
    <div className={`side ${side.toLowerCase()}`}>
      <Flip side={side === 'A' ? 'a' : 'b'} value={score} />
      <h2>
        <button type="button" aria-pressed={picked} onClick={onPick} title="Score for the team, without a player">
          {name}
        </button>
      </h2>
      <Pips fouls={fouls} bonus={game.rules.bonus_fouls} double={game.rules.double_bonus_fouls} />
      <p>{foulText(game, fouls)}</p>
      {game.rules.timeouts > 0 && (
        <button type="button" className="to" disabled={timeouts <= 0} onClick={onTimeout} aria-label={`${name}, time-out`}>
          Time-out{game.rules.timeouts > 1 && ` (${timeouts})`}
        </button>
      )}
    </div>
  )
}

function TimeButton({ on, text, onClick }: { on: boolean; text: () => string; onClick: () => void }) {
  useTick(on)
  return (
    <button type="button" className={`time ${on ? 'go' : ''}`} aria-label={`${text()}. ${on ? 'Stop' : 'Start'} the clock`} onClick={onClick}>
      <b>{text()}</b>
      <span>{on ? 'Stop' : 'Start'}</span>
    </button>
  )
}

type ShotClock = ReturnType<typeof useShotClock>

function ShotButton({ clock, length }: { clock: ShotClock; length: number }) {
  useTick(clock.running)
  const left = Math.ceil(clock.left() / 1000)
  const was = useRef(left)
  useEffect(() => {
    if (left === 0 && was.current > 0) navigator.vibrate?.(150)
    was.current = left
  }, [left])
  return (
    <button type="button" className={`shot ${left <= 3 ? 'low' : ''}`} aria-label={`Shot clock ${left}. Reset to ${length}`} onClick={clock.reset}>
      <b>{left}</b>
      <span>Shot</span>
    </button>
  )
}

/** Kept on this device only: it is over in seconds, and viewers see the game clock. */
function useShotClock(seconds: number) {
  const full = seconds * 1000
  const [s, set] = useState<{ left: number; since: number | null }>({ left: full, since: null })
  const left = () => Math.max(0, s.since === null ? s.left : s.left - (Date.now() - s.since))
  return {
    left,
    running: s.since !== null,
    reset: () => set((c) => ({ left: full, since: c.since === null ? null : Date.now() })),
    run: (on: boolean) =>
      set((c) => {
        if (on === (c.since !== null)) return c
        const now = c.since === null ? c.left : Math.max(0, c.left - (Date.now() - c.since))
        return on ? { left: now > 0 ? now : full, since: Date.now() } : { left: now, since: null }
      }),
  }
}

function useTick(on: boolean) {
  const [, tick] = useState(0)
  useEffect(() => {
    if (!on) return
    const t = setInterval(() => tick((n) => n + 1), 100)
    return () => clearInterval(t)
  }, [on])
}

/* When the game is decided, tied, or saved */

function Over({
  game,
  state,
  last,
  busy,
  error,
  onFinish,
  onOvertime,
  onUndo,
  onLate,
  onReopen,
}: {
  game: Game
  state: ReturnType<ScorerStore['read']>['state']
  last?: GameEvent
  busy: boolean
  error?: string
  onFinish: () => void
  onOvertime: () => void
  onUndo: () => void
  onLate: () => void
  onReopen: () => void
}) {
  const saved = game.status === 'finished'
  const tied = !saved && state.needs === 'overtime'
  const winner = saved ? game.winner : state.winner
  const score = winner === 'B' ? [state.B.score, state.A.score] : [state.A.score, state.B.score]
  const main = useRef<HTMLHeadingElement>(null)
  useEffect(() => main.current?.focus({ preventScroll: true }), [saved, tied])
  return (
    <div className={`done ${winner ? winner.toLowerCase() : 'none'}`} role="region" aria-label="Game over">
      <h2 ref={main} tabIndex={-1}>
        {tied ? `Tied at ${state.A.score}.` : winner ? `${sideName(game, winner)} win.` : 'It is a tie.'}
      </h2>
      <p>
        {tied
          ? game.rules.overtime === 'first_to'
            ? `Overtime: first to ${game.rules.overtime_points} points wins.`
            : `Overtime: ${game.rules.overtime_minutes} more minutes.`
          : `${score[0]} to ${score[1]}${state.phase === 'overtime' ? ', in overtime' : ''}${saved ? '. Result saved.' : ''}`}
      </p>
      {error && <p role="alert">{error}</p>}
      {saved ? (
        <div className="row">
          <Link className="btn white" to={homeOf(game)}>
            {game.tournament ? 'Next game' : 'Back to my games'}
          </Link>
          <Link className="btn ghost" to={`/g/${game.id}`}>
            Box score
          </Link>
          {game.role === 'manage' && (
            <button type="button" className="btn ghost" disabled={busy} onClick={onReopen}>
              Reopen to correct
            </button>
          )}
        </div>
      ) : (
        <div className="row">
          <button type="button" className="btn white" disabled={busy} onClick={tied ? onOvertime : onFinish}>
            {tied ? 'Start overtime' : busy ? 'Saving' : 'Save the result'}
          </button>
          {last && (
            <button type="button" className="btn ghost" disabled={busy} onClick={onUndo}>
              Undo last tap
            </button>
          )}
          {state.period_over && (
            <button type="button" className="btn ghost" disabled={busy} onClick={onLate}>
              Late basket or more time
            </button>
          )}
        </div>
      )}
    </div>
  )
}

/** The things a game needs once in a while. */
function More({
  game,
  tied,
  timed,
  left,
  busy,
  error,
  onClose,
  onSendOff,
  onSet,
  onEnd,
}: {
  game: Game
  tied: boolean
  timed: boolean
  left: number
  busy: boolean
  error?: string
  onClose: () => void
  onSendOff: (p: Pick) => void
  onSet: (ms: number) => void
  onEnd: () => void
}) {
  const [minutes, setMinutes] = useState(String(Math.floor(Math.ceil(left / 1000) / 60)))
  const [seconds, setSeconds] = useState(String(Math.ceil(left / 1000) % 60).padStart(2, '0'))
  const [who, setWho] = useState('')
  const [sure, setSure] = useState(false)
  const total = (Number(minutes) * 60 + Number(seconds)) * 1000
  const digits = (t: string) => t.replace(/\D/g, '').slice(0, 2)
  return (
    <Dialog title="More" onClose={onClose}>
      {timed && (
        <form
          className="line"
          onSubmit={(e) => {
            e.preventDefault()
            onSet(total)
          }}
        >
          <Field label="Minutes" inputMode="numeric" value={minutes} onChange={(e) => setMinutes(digits(e.target.value))} />
          <Field label="Seconds" inputMode="numeric" value={seconds} onChange={(e) => setSeconds(digits(e.target.value))} />
          <button className="btn blue" disabled={total <= 0 || total > 3_600_000 || Number(seconds) > 59}>
            Set the clock
          </button>
        </form>
      )}
      <form
        className="line"
        onSubmit={(e) => {
          e.preventDefault()
          const p = game.players.find((x) => x.id === who)
          if (p) onSendOff({ side: p.side, player: p.id })
        }}
      >
        <Field label="Disqualifying foul">
          {(props) => (
            <select {...props} value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="">Choose a player</option>
              {game.players.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}, {sideName(game, p.side)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <button className="btn blue" disabled={!who}>
          Send off
        </button>
      </form>
      <div>
        <p className="label">End the game now</p>
        <p className="soft">
          {tied ? 'The score is tied, so the game cannot end here.' : 'Saves the score as it stands, for example when a team has to stop.'}
        </p>
        {error && (
          <p className="alert" role="alert">
            {error}
          </p>
        )}
        <button
          type="button"
          className="btn small red"
          style={{ marginTop: 12 }}
          disabled={tied || busy}
          onClick={() => (sure ? onEnd() : setSure(true))}
        >
          {busy ? 'Saving' : sure ? 'Yes, end it and save' : 'End the game'}
        </button>
      </div>
    </Dialog>
  )
}
