import './games.css'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { api, type Game, type GameSummary, post, type Team } from '../api'
import { FIBA } from '../game/rules'
import { myZone } from '../time'
import { Foot } from '../ui/Foot'
import { RulesForm, TeamForm } from '../ui/forms'
import { GameRow } from '../ui/games'
import { Dialog, Failed, Field, Skeleton, useAction, useNotices, useTitle } from '../ui/kit'

/** One game outside any tournament. */
export default function Play() {
  const client = useQueryClient()
  const go = useNavigate()
  const { say } = useNotices()
  const teams = useQuery({ queryKey: ['teams'], queryFn: () => api<Team[]>('/teams') })
  const games = useQuery({ queryKey: ['friendlies'], queryFn: () => api<GameSummary[]>('/games') })
  const [picked, setPicked] = useState({ a: '', b: '' })
  const [rules, setRules] = useState(FIBA)
  const [adding, setAdding] = useState<'a' | 'b' | null>(null)
  const [busy, act, error] = useAction()
  useTitle('Score a single game')
  if (teams.error && !teams.data) return <Failed error={teams.error} retry={teams.refetch} />
  if (!teams.data) return <Skeleton />
  const all = teams.data
  const choice = (side: 'a' | 'b', label: string) => (
    <div>
      <Field label={label}>
        {(props) => (
          <select {...props} value={picked[side]} onChange={(e) => setPicked({ ...picked, [side]: e.target.value })}>
            <option value="">Choose a team</option>
            {all
              .filter((t) => t.id !== picked[side === 'a' ? 'b' : 'a'])
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
          </select>
        )}
      </Field>
      <button type="button" className="link" onClick={() => setAdding(side)}>
        New team
      </button>
    </div>
  )
  return (
    <>
      <div className="page">
        <div className="in stack">
          <section style={{ maxWidth: 760 }}>
            <h1 style={{ marginBottom: 34 }}>Score a single game</h1>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void act(async () => {
                  const g = await post<Game>('/games', { team_a_id: picked.a, team_b_id: picked.b, rules })
                  void client.invalidateQueries({ queryKey: ['friendlies'] })
                  go(`/g/${g.id}/score`)
                })
              }}
            >
              <div className="two">
                {choice('a', 'Red')}
                {choice('b', 'Blue')}
              </div>
              <RulesForm value={rules} onChange={setRules} error={error} />
              {error && (
                <p className="alert" role="alert">
                  {error.message}
                </p>
              )}
              <div className="row">
                <button className="btn red" disabled={busy || !picked.a || !picked.b}>
                  {busy ? 'Opening' : 'Go to the scorer'}
                </button>
              </div>
            </form>
          </section>
          {games.data && games.data.length > 0 && (
            <section>
              <h2>Single games so far</h2>
              <ul className="games">
                {games.data.map((g) => (
                  <GameRow key={g.id} game={g} zone={myZone()} />
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
      <Foot />
      {adding && (
        <Dialog title="New team" onClose={() => setAdding(null)}>
          <TeamForm
            save="Save the team"
            saved
            min={rules.roster_min}
            submit={async (team) => {
              const made = await post<Team>('/teams', team)
              await client.invalidateQueries({ queryKey: ['teams'] })
              void client.invalidateQueries({ queryKey: ['players'] })
              setPicked({ ...picked, [adding]: made.id })
              say('Team saved')
              setAdding(null)
            }}
          />
        </Dialog>
      )}
    </>
  )
}
