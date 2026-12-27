import './landing.css'
import { type RefObject, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import type { GameSummary } from '../api'
import { drawFlat } from '../landing/flat'
import { Bracket } from '../ui/games'
import { calm, Flip, useTitle } from '../ui/kit'
import { clockText } from '../time'
import { Foot } from '../ui/Foot'

export default function Landing() {
  useTitle(undefined)
  return (
    <div className="landing">
      <Story />
      <section className="band paint">
        <div className="in">
          <div className="head">
            <h2>Make the draw. We move the winners.</h2>
            <p>Finish a game and the winner is already in the next one. Tables, times and the bracket follow by themselves.</p>
          </div>
          <SampleBracket />
        </div>
      </section>
      <section className="band">
        <div className="in split">
          <div>
            <h2>One link for everyone at the court.</h2>
            <p className="lede">Nobody watching needs an account. The score they see is the score being tapped in.</p>
            <dl className="who">
              <div>
                <dt>Organizer</dt>
                <dd>Teams, draw, courts, times and any correction.</dd>
              </div>
              <div>
                <dt>Scorer</dt>
                <dd>Opens their court from a link and can’t change the rest.</dd>
              </div>
              <div>
                <dt>Player</dt>
                <dd>Next game, team page and a record of every point.</dd>
              </div>
              <div>
                <dt>Fan</dt>
                <dd>Live scores, table and bracket on any screen.</dd>
              </div>
            </dl>
            <Link className="btn blue" to="/explore">
              See tournaments
            </Link>
          </div>
          <SamplePhone />
        </div>
      </section>
      <section className="band ink last">
        <div className="in">
          <h2>Start with two teams and a ball.</h2>
          <div className="row">
            <Link className="btn red" to="/new">
              Create a tournament
            </Link>
            <Link className="btn ghost" to="/play">
              Score a single game
            </Link>
          </div>
        </div>
      </section>
      <Foot />
    </div>
  )
}

/* The story: one shot, played by scrolling */

function Story() {
  const story = useRef<HTMLElement>(null)
  const stage = useRef<HTMLDivElement>(null)
  const still = useRef<HTMLCanvasElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [still3d, setStill] = useState(true)
  const [beat, setBeat] = useState(0)
  const [scored, setScored] = useState(false)
  const [gone, setGone] = useState(false)
  const quiet = useCalm()

  useEffect(() => {
    const el = stage.current!
    const draw = () => still.current && drawFlat(still.current, el.clientWidth, el.clientHeight)
    draw()
    const watch = new ResizeObserver(draw)
    watch.observe(el)
    return () => watch.disconnect()
  }, [])

  useEffect(() => {
    if (quiet) return setStill(true)
    const progress = () => progressOf(story)
    const follow = () => {
      const p = progress()
      setBeat(p < 0.12 ? 0 : p < 0.64 ? 1 : 2)
      setScored(p >= 0.47)
      setGone(p > 0.7)
    }
    follow()
    addEventListener('scroll', follow, { passive: true })

    let stop: (() => void) | undefined
    let left = false
    // Loaded after the text. If it fails, the flat drawing simply stays.
    import('../landing/scene')
      .then(({ startScene }) => {
        if (!left)
          stop = startScene({ canvas: canvas.current!, stage: stage.current!, progress, onReady: (ready) => setStill(!ready) })
      })
      .catch(() => setStill(true))
    return () => {
      left = true
      stop?.()
      removeEventListener('scroll', follow)
    }
  }, [quiet])

  const shown = (n: number) => ({ className: `beat ${quiet || beat === n ? 'on' : ''}`, inert: !quiet && beat !== n })
  return (
    <section className="story" id="story" ref={story}>
      <div className={`stage ${still3d ? '' : 'gl-on'}`} ref={stage}>
        <canvas className="still" ref={still} aria-hidden="true" />
        <canvas className="gl" ref={canvas} aria-hidden="true" />
        <div {...shown(0)}>
          <h1>Run your own 3v3 tournament.</h1>
          <p>Add teams, make the draw and score every game live, from the phone in your hand.</p>
          <div className="row">
            <Link className="btn red" to="/new">
              Create a tournament
            </Link>
            <Link className="btn white" to="/play">
              Score a game
            </Link>
          </div>
        </div>
        <div {...shown(1)}>
          <h2>From outside the arc, it counts two.</h2>
          <p>First to 21, a 12 second shot clock, team fouls and overtime. Play by FIBA 3x3 rules, or set your own.</p>
        </div>
        <div {...shown(2)}>
          <h2>Half a court is all you need.</h2>
          <p>Run one hoop in the park or six side by side. Every game gets a court, a time and its own scorer.</p>
          <div className="row">
            <Link className="btn red" to="/new">
              Set up yours
            </Link>
          </div>
        </div>
        <div className={`hang ${gone && !quiet ? 'gone' : ''}`} role="img" aria-label="Sample score">
          <div>
            <b>Rimfire</b>
            <Flip side="a" value={scored ? 21 : 19} />
          </div>
          <div>
            <b>Night Shift</b>
            <Flip side="b" value={18} />
          </div>
        </div>
      </div>
    </section>
  )
}

function progressOf(story: RefObject<HTMLElement | null>): number {
  const el = story.current
  if (!el) return 0
  return Math.min(1, Math.max(0, -el.getBoundingClientRect().top / Math.max(1, el.offsetHeight - innerHeight)))
}

function useCalm(): boolean {
  const [quiet, setQuiet] = useState(calm)
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const change = () => setQuiet(media.matches)
    media.addEventListener('change', change)
    return () => media.removeEventListener('change', change)
  }, [])
  return quiet
}

/* A bracket to play with. Tapping a team sends it through. */

const FIRST = [
  ['Tall Order', 'Sunday Legs'],
  ['Loose Rims', 'Rimfire'],
  ['Night Shift', 'Backdoor'],
  ['Half Moon', 'Chalk'],
]
type Won = (0 | 1 | null)[][]

function SampleBracket() {
  const [won, setWon] = useState<Won>([[0, 1, 0, null], [null, null], [null]])
  const pair = (r: number, i: number): (string | null)[] =>
    r === 0 ? FIRST[i] : [0, 1].map((k) => (won[r - 1][i * 2 + k] === null ? null : pair(r - 1, i * 2 + k)[won[r - 1][i * 2 + k]!]))
  const send = (r: number, i: number, k: 0 | 1) => {
    const next = won.map((row) => [...row])
    if (next[r][i] !== k) {
      next[r][i] = k
      for (let q = r + 1, j = i >> 1; q < 3; q++, j >>= 1) next[q][j] = null
    }
    setWon(next)
  }
  const games = won.flatMap((row, r) =>
    row.map((w, i) => {
      const [a, b] = pair(r, i)
      const from = (k: number) => (r ? { kind: 'winner' as const, game: `${r - 1}-${i * 2 + k}` } : null)
      const side = (name: string | null) => ({ id: name, name: name ?? 'Not decided' })
      return {
        id: `${r}-${i}`,
        stage: 'bracket',
        round: r + 1,
        position: i,
        title: ['Quarterfinal', 'Semifinal', 'Final'][r],
        team_a: side(a),
        team_b: side(b),
        source_a: from(0),
        source_b: from(1),
        status: 'scheduled',
        winner: w === null ? null : w === 0 ? 'A' : 'B',
      } as GameSummary
    }),
  )
  const champion = won[2][0] === null ? null : pair(2, 0)[won[2][0]]
  return (
    <>
      <Bracket
        games={games}
        onPick={(g, side) => {
          const [r, i] = g.id.split('-').map(Number)
          send(r, i, side === 'A' ? 0 : 1)
        }}
      />
      <p className="champ" aria-live="polite">
        {champion ? `${champion} win it.` : 'A sample. Tap a team to send it through.'}
      </p>
    </>
  )
}

/* A sample game, only while it is on screen */

type Line = { text: string; side: 'a' | 'b'; score: string }
const PLAYS: ['a' | 'b', string, 1 | 2][] = [
  ['a', 'Dev', 2],
  ['b', 'Rahul', 1],
  ['a', 'Arjun', 1],
  ['b', 'Sameer', 2],
  ['a', 'Kiran', 1],
  ['b', 'Rahul', 1],
  ['a', 'Dev', 2],
  ['a', 'Arjun', 1],
]
const OPENING = {
  step: 0,
  a: 14,
  b: 13,
  left: 161,
  seen: [
    { text: 'Rahul, 1 point', side: 'b', score: '14–13' },
    { text: 'Arjun, 2 points', side: 'a', score: '14–12' },
    { text: 'Nikhil, 1 point', side: 'b', score: '12–12' },
    { text: 'Dev, 1 point', side: 'a', score: '12–11' },
  ] as Line[],
}

function SamplePhone() {
  const box = useRef<HTMLDivElement>(null)
  const [g, setG] = useState(OPENING)
  const quiet = useCalm()
  useEffect(() => {
    if (quiet) return
    let timer: ReturnType<typeof setInterval> | undefined
    const watch = new IntersectionObserver(
      ([e]) => {
        clearInterval(timer)
        if (e.isIntersecting) timer = setInterval(() => setG(nextPlay), 2300)
      },
      { threshold: 0.35 },
    )
    watch.observe(box.current!)
    return () => {
      clearInterval(timer)
      watch.disconnect()
    }
  }, [quiet])
  return (
    <div className="phone" ref={box} role="img" aria-label="A sample live game on a phone, with the score and each play">
      <div className="phead">
        <span className="live">Live</span>
        <span>Court 1</span>
        <time>{clockText(g.left * 1000)}</time>
      </div>
      <div className="pscore">
        <div>
          <Flip side="a" value={g.a} />
          <b>Rimfire</b>
        </div>
        <div>
          <Flip side="b" value={g.b} />
          <b>Night Shift</b>
        </div>
      </div>
      <ol>
        {g.seen.slice(0, 6).map((l) => (
          <li key={l.score}>
            <i className={l.side} />
            {l.text}
            <b>{l.score}</b>
          </li>
        ))}
      </ol>
    </div>
  )
}

function nextPlay(g: typeof OPENING): typeof OPENING {
  const play = PLAYS[g.step]
  if (!play) return OPENING
  const [side, name, value] = play
  const now = { ...g, step: g.step + 1, left: g.left - 11, [side]: g[side] + value }
  const line: Line = { text: `${name}, ${value === 1 ? '1 point' : '2 points'}`, side, score: `${now.a}–${now.b}` }
  return { ...now, seen: [line, ...g.seen] }
}
