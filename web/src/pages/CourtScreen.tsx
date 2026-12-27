import './games.css'
import { useEffect, useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import type { GameSummary } from '../api'
import { useGame, useTournament } from '../data'
import { timeOf } from '../time'
import { Board, boardClock, BoardSides } from '../ui/Board'
import { Failed, Skeleton, useTitle } from '../ui/kit'
import { Lost } from './Tournament'

/** Follows one court all day: the live game, the last result for two minutes, then what is next. */
export default function CourtScreen() {
  const { id = '' } = useParams()
  const { data: t, error, refetch, lost } = useTournament(id)
  const [query, setQuery] = useSearchParams()
  const [held, setHeld] = useState<string | null>(null)
  useTitle(t?.name)

  const live = t?.games.filter((g) => g.status === 'live') ?? []
  const court = query.get('court') ?? ''
  const current = live.find((g) => !court || g.court?.id === court)
  useEffect(() => {
    if (current) return setHeld(current.id)
    const t = setTimeout(() => setHeld(null), 120_000)
    return () => clearTimeout(t)
  }, [current?.id])

  if (error && !t) return <Failed error={error} retry={refetch} />
  if (!t) return <Skeleton />

  const next = t.games.find((g) => g.status === 'scheduled' && g.team_a.id && g.team_b.id && (!court || g.court?.id === court))
  const picker = (
    <>
      {lost ? (
        <Lost since={lost} />
      ) : (
        t.courts.length > 1 && (
          <select aria-label="Court" value={court} onChange={(e) => setQuery(e.target.value ? { court: e.target.value } : {}, { replace: true })}>
            <option value="">Any court</option>
            {t.courts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )
      )}
    </>
  )
  const showing = current?.id ?? (t.games.find((g) => g.id === held && (!court || g.court?.id === court)) ? held : null)
  if (showing) return <Showing key={showing} id={showing} back={`/t/${id}`} picker={picker} />
  return (
    <Board back={`/t/${id}`} end={picker}>
      <Next game={next} zone={t.timezone} name={t.name} />
    </Board>
  )
}

function Showing({ id, back, picker }: { id: string; back: string; picker: React.ReactNode }) {
  const { data: g } = useGame(id)
  return (
    <Board back={back} middle={g && boardClock(g)} end={picker}>
      <h1 className="sr">Live score</h1>
      {g && <BoardSides game={g} />}
    </Board>
  )
}

const Next = ({ game: g, zone, name }: { game?: GameSummary; zone: string; name: string }) => (
  <div className="next">
    <h2>{g ? `${g.team_a.name} v ${g.team_b.name}` : name}</h2>
    <p>
      {g
        ? ['Next', g.scheduled_at && timeOf(g.scheduled_at, zone), g.court?.name].filter(Boolean).join(', ')
        : 'No more games to play here.'}
    </p>
  </div>
)
