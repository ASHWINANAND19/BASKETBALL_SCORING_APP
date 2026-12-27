/** What an organizer can do with one game: results, corrections and a scoring link. */
import { useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useState } from 'react'
import { Link } from 'react-router'
import { type GameSummary, type Link as AccessLink, post, type Side } from '../api'
import { gameKey, tournamentKey } from '../data'
import type { Rules } from '../game/rules'
import { CopyButton, Dialog, Field, Pick, useAction, useNotices } from './kit'

function useChanged(g: GameSummary) {
  const client = useQueryClient()
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: gameKey(g.id) }),
      g.tournament_id && client.invalidateQueries({ queryKey: tournamentKey(g.tournament_id) }),
      g.tournament_id && client.invalidateQueries({ queryKey: ['leaders', g.tournament_id] }),
      client.invalidateQueries({ queryKey: ['friendlies'] }),
    ])
}

export function GameTools({ game: g, rules }: { game: GameSummary; rules: Rules }) {
  const { ask, say } = useNotices()
  const [open, setOpen] = useState<'result' | 'link' | null>(null)
  const changed = useChanged(g)
  const ready = g.team_a.id && g.team_b.id
  const scored = g.result_type === 'played'
  if (!ready) return null
  return (
    <div className="row tight">
      {g.status !== 'finished' && (
        <Link className="link" to={`/g/${g.id}/score`}>
          Score
        </Link>
      )}
      {g.status !== 'finished' && (
        <button type="button" className="link" onClick={() => setOpen('link')}>
          Scoring link
        </button>
      )}
      {g.status !== 'live' && !scored && (
        <button type="button" className="link" onClick={() => setOpen('result')}>
          {g.status === 'finished' ? 'Change the result' : 'Enter a result'}
        </button>
      )}
      {g.status === 'finished' && (
        <button
          type="button"
          className="link"
          onClick={() =>
            ask({
              title: 'Reopen this game?',
              text: scored
                ? 'It goes back to the scorer with everything that was scored, so you can correct it. Tables and the next game change with it.'
                : 'The result is removed and the game can be played or entered again.',
              yes: 'Reopen the game',
              run: async () => {
                await post(`/games/${g.id}/reopen`)
                await changed()
                say('Game reopened')
              },
            })
          }
        >
          Reopen
        </button>
      )}
      {g.status !== 'scheduled' && (
        <button
          type="button"
          className="link danger"
          onClick={() =>
            ask({
              title: 'Clear this game?',
              text: `Everything scored in ${g.team_a.name} against ${g.team_b.name} is deleted and the game goes back to not started. This cannot be undone.`,
              yes: 'Clear the game',
              run: async () => {
                await post(`/games/${g.id}/reset`)
                await changed()
                say('Game cleared')
              },
            })
          }
        >
          Clear
        </button>
      )}
      {open === 'result' && <ResultDialog game={g} ties={rules.overtime === 'none' && g.stage === 'pool'} onClose={() => setOpen(null)} />}
      {open === 'link' && <LinkDialog game={g} onClose={() => setOpen(null)} />}
    </div>
  )
}

function ResultDialog({ game: g, ties, onClose }: { game: GameSummary; ties: boolean; onClose: () => void }) {
  const [how, setHow] = useState<'score' | 'A' | 'B'>(g.result_type === 'forfeit' ? (g.winner as Side) : 'score')
  const had = g.result_type === 'manual'
  const [a, setA] = useState(had ? String(g.score_a) : '')
  const [b, setB] = useState(had ? String(g.score_b) : '')
  const [busy, act, error] = useAction()
  const { say } = useNotices()
  const changed = useChanged(g)
  const digits = (t: string) => t.replace(/\D/g, '').slice(0, 3)
  const level = how === 'score' && a !== '' && a === b && !ties
  const send = (e: FormEvent) => {
    e.preventDefault()
    void act(async () => {
      await post(
        `/games/${g.id}/result`,
        how === 'score' ? { score_a: Number(a), score_b: Number(b) } : { forfeit_winner: how },
      )
      await changed()
      say('Result saved')
      onClose()
    })
  }
  return (
    <Dialog title="Enter a result" onClose={onClose}>
      <form onSubmit={send}>
        <Pick
          legend="How did it end?"
          value={how}
          options={[
            ['score', 'With a score'],
            ['A', `${g.team_a.name} win by forfeit`],
            ['B', `${g.team_b.name} win by forfeit`],
          ]}
          onChange={setHow}
        />
        {how === 'score' && (
          <div className="two">
            <Field label={g.team_a.name} inputMode="numeric" required value={a} onChange={(e) => setA(digits(e.target.value))} />
            <Field label={g.team_b.name} inputMode="numeric" required value={b} onChange={(e) => setB(digits(e.target.value))} />
          </div>
        )}
        {level && <p className="hint">This game needs a winner. Enter the score after overtime.</p>}
        <p className="hint">Only the score is saved. Player stats come from scoring the game here.</p>
        {error && (
          <p className="alert" role="alert">
            {error.message}
          </p>
        )}
        <div className="row">
          <button className="btn red" disabled={busy || level}>
            {busy ? 'Saving' : 'Save the result'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}

function LinkDialog({ game: g, onClose }: { game: GameSummary; onClose: () => void }) {
  const [link, setLink] = useState<string | null>(null)
  const [busy, act, error] = useAction()
  const client = useQueryClient()
  return (
    <Dialog title="Scoring link" onClose={onClose}>
      <p>
        Whoever opens this link can score {g.team_a.name} against {g.team_b.name}, without an account. It opens nothing else.
      </p>
      {error && <p className="alert">{error.message}</p>}
      {link ? (
        <>
          <input readOnly value={link} aria-label="Link" onFocus={(e) => e.target.select()} />
          <div className="row">
            <CopyButton text={link} label="Copy link" className="btn red" />
          </div>
        </>
      ) : (
        <div className="row">
          <button
            type="button"
            className="btn red"
            disabled={busy}
            onClick={() =>
              act(async () => {
                const made = await post<AccessLink>(`/games/${g.id}/link`)
                setLink(`${location.origin}/s/${made.token}`)
                if (g.tournament_id) void client.invalidateQueries({ queryKey: ['helpers', g.tournament_id] })
              })
            }
          >
            Make a link
          </button>
        </div>
      )}
    </Dialog>
  )
}
