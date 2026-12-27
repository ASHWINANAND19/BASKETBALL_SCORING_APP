/** Forms used in more than one place: a team's players, and the rules of play. */
import { useQuery } from '@tanstack/react-query'
import { type FormEvent, useRef, useState } from 'react'
import { api, type ApiError, type Player } from '../api'
import { FIBA, type Rules } from '../game/rules'
import { Check, Field, Pick, useAction } from './kit'

export interface Member {
  id?: string
  name: string
  number: string
}
export interface TeamDraft {
  name: string
  players: { id?: string; name: string; number: string | null }[]
}

const MOST = 8

export function TeamForm({
  start,
  save,
  submit,
  contact,
  min = 0,
  max = MOST,
  saved = false,
}: {
  start?: { name: string; players: { id: string; name: string; number: string | null }[] }
  /** The label of the button. */
  save: string
  submit: (team: TeamDraft, contact: string) => Promise<unknown>
  /** Ask how to reach the team, for sign-ups. */
  contact?: boolean
  min?: number
  max?: number
  /** Offer players this person has used before. */
  saved?: boolean
}) {
  const key = useRef(0)
  const blank = () => ({ key: key.current++, name: '', number: '' })
  const [name, setName] = useState(start?.name ?? '')
  const [reach, setReach] = useState('')
  const [rows, setRows] = useState<(Member & { key: number })[]>(() => {
    const known = (start?.players ?? []).map((p) => ({ key: key.current++, id: p.id, name: p.name, number: p.number ?? '' }))
    return [...known, ...Array.from({ length: Math.max(start ? 0 : 4, min) - known.length }, blank)]
  })
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, act, error] = useAction()
  const list = useRef<HTMLUListElement>(null)
  const mine = useQuery({ queryKey: ['players'], queryFn: () => api<Player[]>('/players'), enabled: saved })
  const spare = (mine.data ?? []).filter((p) => !rows.some((r) => r.id === p.id))

  const set = (at: number, change: Partial<Member>) => setRows(rows.map((r) => (r.key === at ? { ...r, ...change } : r)))
  const add = (row = blank() as Member & { key: number }) => {
    setRows(row.name ? [...rows.filter((r) => r.name.trim() || r.id), row] : [...rows, row])
    if (!row.name) requestAnimationFrame(() => list.current?.querySelector<HTMLInputElement>('li:last-child input')?.focus())
  }
  const send = (e: FormEvent) => {
    e.preventDefault()
    const players = rows.filter((r) => r.name.trim()).map((r) => ({ id: r.id, name: r.name.trim(), number: r.number || null }))
    if (!name.trim()) return setProblem('Give the team a name.')
    if (players.length < min || players.length > max) return setProblem(`Enter ${min} to ${max} players.`)
    setProblem(null)
    void act(() => submit({ name: name.trim(), players }, reach.trim()))
  }
  return (
    <form onSubmit={send}>
      <Field label="Team name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" required />
      <fieldset>
        <legend>Players</legend>
        <ul className="members" ref={list}>
          {rows.map((r, i) => (
            <li key={r.key}>
              <input
                aria-label={`Player ${i + 1}, name`}
                placeholder="Name"
                maxLength={80}
                autoComplete="off"
                value={r.name}
                onChange={(e) => set(r.key, { name: e.target.value })}
              />
              <input
                aria-label={`Player ${i + 1}, number`}
                placeholder="No."
                inputMode="numeric"
                maxLength={3}
                autoComplete="off"
                value={r.number}
                onChange={(e) => set(r.key, { number: e.target.value.replace(/\D/g, '') })}
              />
              <button
                type="button"
                aria-label={`Remove ${r.name || `player ${i + 1}`}`}
                onClick={() => setRows(rows.filter((x) => x.key !== r.key))}
              >
                <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
        <div className="row">
          {rows.length < max && (
            <button type="button" className="btn small plain" onClick={() => add()}>
              Add a player
            </button>
          )}
          {spare.length > 0 && rows.filter((r) => r.name).length < max && (
            <select
              aria-label="Add a player you have used before"
              className="small"
              value=""
              onChange={(e) => {
                const p = spare.find((x) => x.id === e.target.value)
                if (p) add({ key: key.current++, id: p.id, name: p.name, number: '' })
              }}
            >
              <option value="">Add a saved player</option>
              {spare.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
        </div>
        <p className="hint">Players do not need an account. A name is enough.</p>
      </fieldset>
      {contact && (
        <Field
          label="Phone or email"
          hint="Only the organizer sees this."
          maxLength={190}
          minLength={3}
          required
          value={reach}
          onChange={(e) => setReach(e.target.value)}
        />
      )}
      {(problem || error) && (
        <p className="alert" role="alert">
          {problem ?? error!.message}
        </p>
      )}
      <div className="row">
        <button className="btn red" disabled={busy}>
          {busy ? 'Saving' : save}
        </button>
      </div>
    </form>
  )
}

export const PRESETS: Record<'fiba' | 'short' | 'park', { label: string; rules: Rules }> = {
  fiba: { label: 'FIBA 3x3: first to 21, 10 minutes', rules: FIBA },
  short: { label: 'Short: first to 15, 8 minutes', rules: { ...FIBA, target_score: 15, minutes: 8 } },
  park: {
    label: 'Park: first to 11, no clock',
    rules: { ...FIBA, target_score: 11, minutes: 0, shot_clock: 0, timeouts: 0, bonus_fouls: 0, double_bonus_fouls: 0 },
  },
}
const presetOf = (r: Rules) =>
  (Object.keys(PRESETS) as (keyof typeof PRESETS)[]).find((k) =>
    (Object.keys(FIBA) as (keyof Rules)[]).every((f) => PRESETS[k].rules[f] === r[f]),
  ) ?? 'own'

/** Where the server's message about a rule belongs. */
const errorFor = (error: ApiError | null | undefined, name: string) => error?.fields[`rules.${name}`] ?? error?.fields[name]

export function RulesForm({ value: r, onChange, error }: { value: Rules; onChange: (r: Rules) => void; error?: ApiError | null }) {
  const preset = presetOf(r)
  const [open, setOpen] = useState(preset === 'own')
  const num = (name: { [K in keyof Rules]: Rules[K] extends number ? K : never }[keyof Rules], label: string, min: number, max: number, hint?: string) => (
    <NumberField
      label={label}
      hint={hint}
      error={errorFor(error, name)}
      min={min}
      max={max}
      value={r[name]}
      onChange={(v) => onChange({ ...r, [name]: v })}
    />
  )
  return (
    <div className="form">
      <Pick
        legend="Rules"
        value={open ? 'own' : preset}
        options={[...(['fiba', 'short', 'park'] as const).map((k): [string, string] => [k, PRESETS[k].label]), ['own', 'Set your own']]}
        onChange={(k) => {
          setOpen(k === 'own')
          if (k !== 'own') onChange(PRESETS[k as keyof typeof PRESETS].rules)
        }}
      />
      {open && (
        <div className="rules">
          <div className="two">
            {num('target_score', 'Points to win', 0, 200, '0 plays the full time')}
            {num('minutes', 'Minutes', 0, 60, '0 plays without a clock')}
            {num('win_by', 'Win by', 1, 10)}
            {num('score_cap', 'Score cap', 0, 300, '0 for none')}
            {num('shot_clock', 'Shot clock, seconds', 0, 35, '0 for none')}
            {num('timeouts', 'Time-outs per team', 0, 10)}
            {num('bonus_fouls', 'Team fouls until 2 shots', 0, 30, '0 for never')}
            {num('double_bonus_fouls', 'Team fouls until 2 shots and ball', 0, 30, '0 for never')}
            {num('max_player_fouls', 'Fouls until a player is out', 0, 10, '0 for never')}
            {num('roster_min', 'Fewest players', 1, 5)}
            {num('roster_max', 'Most players', 3, 8)}
          </div>
          <Pick
            legend="Tied at the end of the time"
            value={r.overtime}
            options={[
              ['first_to', 'First to a few points'],
              ['timed', 'Extra minutes'],
              ['none', 'A tie counts'],
            ]}
            onChange={(overtime) => onChange({ ...r, overtime })}
          />
          <div className="two">
            {r.overtime === 'first_to' && num('overtime_points', 'Overtime points to win', 1, 20)}
            {r.overtime === 'timed' && num('overtime_minutes', 'Overtime minutes', 1, 20)}
          </div>
          <Check label="Count rebounds" checked={r.track_rebounds} onChange={(track_rebounds) => onChange({ ...r, track_rebounds })} />
          <Check label="Count assists" checked={r.track_assists} onChange={(track_assists) => onChange({ ...r, track_assists })} />
        </div>
      )}
    </div>
  )
}

/** A number that can be emptied while typing. It settles inside its limits when you leave it. */
export function NumberField({
  label,
  value,
  min,
  max,
  onChange,
  hint,
  error,
}: {
  label: string
  value: number
  min: number
  max: number
  onChange: (v: number) => void
  hint?: string
  error?: string
}) {
  const [text, setText] = useState<string | null>(null)
  const settle = (t: string) => Math.min(max, Math.max(min, Number(t) || 0))
  return (
    <Field
      label={label}
      hint={hint}
      error={error}
      inputMode="numeric"
      autoComplete="off"
      value={text ?? String(value)}
      onChange={(e) => {
        const t = e.target.value.replace(/\D/g, '').slice(0, 4)
        setText(t)
        if (t !== '' && settle(t) === Number(t)) onChange(Number(t))
      }}
      onBlur={() => {
        if (text !== null) onChange(text === '' ? value : settle(text))
        setText(null)
      }}
    />
  )
}
