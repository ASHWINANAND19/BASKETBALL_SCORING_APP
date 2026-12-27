import './games.css'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router'
import { api, del, type GameSummary, put, type Team } from '../api'
import { myZone } from '../time'
import { Foot } from '../ui/Foot'
import { TeamForm } from '../ui/forms'
import { GameRow } from '../ui/games'
import { CopyButton, Court, Dialog, Empty, Failed, Skeleton, useNotices, useTitle } from '../ui/kit'

interface TeamPageData extends Team {
  is_mine: boolean
  record: { played: number; won: number; tied: number; lost: number }
  games: GameSummary[]
}

export default function TeamPage() {
  const { id = '' } = useParams()
  const client = useQueryClient()
  const go = useNavigate()
  const { ask, say } = useNotices()
  const [editing, setEditing] = useState(false)
  const { data: t, error, refetch } = useQuery({ queryKey: ['team', id], queryFn: () => api<TeamPageData>(`/teams/${id}`) })
  useTitle(t?.name)
  if (error && !t) return <Failed error={error} retry={refetch} />
  if (!t) return <Skeleton />
  const { played, won, tied } = t.record
  return (
    <>
      <section className="ehead">
        <Court />
        <div className="in">
          <h1>{t.name}</h1>
          <p>
            {played
              ? `Won ${won} of ${played} game${played === 1 ? '' : 's'}${tied ? `, tied ${tied}` : ''}`
              : 'No games played yet'}
          </p>
          {t.is_mine && !t.archived && (
            <div className="row" style={{ marginTop: 24 }}>
              <button type="button" className="btn white" onClick={() => setEditing(true)}>
                Edit the team
              </button>
            </div>
          )}
        </div>
      </section>
      <div className="in under egrid">
        <section>
          <h2>Games</h2>
          {t.games.length ? (
            <ul className="games">
              {t.games.map((g) => (
                <GameRow key={g.id} game={g} zone={myZone()} day />
              ))}
            </ul>
          ) : (
            <Empty title="No games yet">
              <p>Games show up here once this team is in a draw or a single game.</p>
            </Empty>
          )}
        </section>
        <section>
          <h2>Players</h2>
          {t.players.length ? (
            <ul className="rows">
              {t.players.map((p) => (
                <li key={p.id}>
                  <div>
                    <b>{p.name}</b>
                    <small>{[p.number && `No. ${p.number}`, p.is_me ? 'You' : p.claimed && 'Has an account'].filter(Boolean).join(', ')}</small>
                  </div>
                  {p.claim_code && (
                    <CopyButton text={`${location.origin}/claim/${p.claim_code}`} label="Copy player link" className="link" />
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <p className="soft">No players yet.</p>
          )}
          {t.players.some((p) => p.claim_code) && (
            <p className="hint">
              Send a player their link and they can keep these stats in their own account. A link works once, so send each one only to its
              player.
            </p>
          )}
          {t.is_mine && !t.archived && (
            <button
              type="button"
              className="link danger"
              style={{ marginTop: 24 }}
              onClick={() =>
                ask({
                  title: `Delete ${t.name}?`,
                  text: 'The team leaves your list. Games it has played stay in their tournaments.',
                  yes: 'Delete the team',
                  run: async () => {
                    await del(`/teams/${id}`)
                    void client.invalidateQueries({ queryKey: ['teams'] })
                    go('/teams', { replace: true })
                  },
                })
              }
            >
              Delete this team
            </button>
          )}
        </section>
      </div>
      <Foot />
      {editing && (
        <Dialog title="Edit the team" onClose={() => setEditing(false)}>
          <TeamForm
            start={t}
            save="Save the team"
            saved
            submit={async (team) => {
              await put(`/teams/${id}`, team)
              await client.invalidateQueries({ queryKey: ['team', id] })
              void client.invalidateQueries({ queryKey: ['teams'] })
              void client.invalidateQueries({ queryKey: ['players'] })
              say('Team saved')
              setEditing(false)
            }}
          />
        </Dialog>
      )}
    </>
  )
}
