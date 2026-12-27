import './games.css'
import { useParams } from 'react-router'
import { useGame } from '../data'
import { Board, boardClock, BoardSides } from '../ui/Board'
import { Failed, Skeleton, useTitle } from '../ui/kit'
import { Lost } from './Tournament'

export default function GameScreen() {
  const { id = '' } = useParams()
  const { data: g, error, refetch, lost } = useGame(id)
  useTitle(g && `${g.team_a.name} v ${g.team_b.name}`)
  if (error && !g) return <Failed error={error} retry={refetch} />
  if (!g) return <Skeleton />
  return (
    <Board back={`/g/${id}`} middle={boardClock(g)} end={lost ? <Lost since={lost} /> : g.court?.name}>
      <h1 className="sr">
        {g.team_a.name} against {g.team_b.name}
      </h1>
      <BoardSides game={g} />
    </Board>
  )
}
