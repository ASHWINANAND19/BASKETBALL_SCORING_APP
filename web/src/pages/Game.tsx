import './games.css'
import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { del, type Game, type Side } from '../api'
import { useGame } from '../data'
import { feedOf, foulText, sentence, sideName } from '../game/words'
import { dayOf, myZone, timeOf } from '../time'
import { Foot } from '../ui/Foot'
import { Fouls, GameClock, resultText, rulesText } from '../ui/games'
import { GameTools } from '../ui/GameTools'
import { Empty, Failed, Flip, Seg, ShareButton, Skeleton, useNotices, useTitle } from '../ui/kit'
import { Lost } from './Tournament'

const SIDES = ['A', 'B'] as const

export default function GamePage() {
  const { id = '' } = useParams()
  const { data: g, error, refetch, lost } = useGame(id)
  const { ask } = useNotices()
  const client = useQueryClient()
  const go = useNavigate()
  const names = g && `${g.team_a.name} v ${g.team_b.name}`
  useTitle(g && (g.status === 'scheduled' ? names : `${g.score_a}–${g.score_b} ${names}`))
  if (error && !g) return <Failed error={error} retry={refetch} />
  if (!g) return <Skeleton />

  const started = g.status !== 'scheduled'
  return (
    <>
      <section className="gtop">
        <p className="meta">
          {g.status === 'live' && <span className="live">Live</span>}
          {g.tournament && <Link to={`/t/${g.tournament.id}?c=${g.category_id}`}>{g.tournament.name}</Link>}
          <span>{g.title}</span>
          {g.court && <span>{g.court.name}</span>}
        </p>
        <div className="now">
          {g.status === 'live' && <GameClock game={g} />}
          {g.status === 'finished' && 'Final'}
          {g.status === 'scheduled' && g.scheduled_at && timeOf(g.scheduled_at, myZone())}
        </div>
        <div className="pair">
          {SIDES.map((s) => (
            <TeamTop key={s} game={g} side={s} />
          ))}
        </div>
        <div className="row">
          {lost && g.status === 'live' && <Lost since={lost} />}
          {g.status === 'finished' && <strong>{resultText(g)}</strong>}
          {g.status === 'scheduled' && g.scheduled_at && <span>{dayOf(g.scheduled_at, myZone())}, in your time</span>}
        </div>
        <div className="row">
          {g.role && g.status !== 'finished' && g.team_a.id && g.team_b.id && (
            <Link className="btn red" to={`/g/${id}/score`}>
              {started ? 'Go on scoring' : 'Score this game'}
            </Link>
          )}
          {started && (
            <Link className="btn white" to={`/g/${id}/screen`}>
              Big screen
            </Link>
          )}
          <ShareButton title={names!} path={`/g/${id}`} className="btn white" />
        </div>
      </section>
      <div className="page">
        <div className="in stack">
          {g.role === 'manage' && (
            <section>
              <GameTools game={g} rules={g.rules} />
              {!g.tournament && (
                <button
                  type="button"
                  className="link danger"
                  onClick={() =>
                    ask({
                      title: 'Delete this game?',
                      text: `${names} and everything scored in it is deleted, also from player stats. This cannot be undone.`,
                      yes: 'Delete the game',
                      run: async () => {
                        await del(`/games/${id}`)
                        void client.invalidateQueries({ queryKey: ['friendlies'] })
                        go('/play', { replace: true })
                      },
                    })
                  }
                >
                  Delete this game
                </button>
              )}
            </section>
          )}
          {started && g.players.length > 0 ? <Details game={g} /> : <Before game={g} />}
          <p className="soft">{rulesText(g.rules)}.</p>
        </div>
      </div>
      <Foot />
    </>
  )
}

function TeamTop({ game: g, side }: { game: Game; side: Side }) {
  const team = side === 'A' ? g.team_a : g.team_b
  const link = team.id && g.tournament
  return (
    <div>
      {g.status !== 'scheduled' && g.result_type !== 'forfeit' && (
        <Flip side={side === 'A' ? 'a' : 'b'} value={side === 'A' ? g.score_a : g.score_b} />
      )}
      <h2>{link ? <Link to={`/teams/${team.id}`}>{team.name}</Link> : team.name}</h2>
      {g.status === 'live' && g.state && (
        <>
          <Fouls game={g} side={side} />
          <small>{foulText(g, g.state[side].fouls)}</small>
        </>
      )}
    </div>
  )
}

const Before = ({ game: g }: { game: Game }) => (
  <Empty title={g.status === 'finished' ? 'Only the result was entered' : 'Not started yet'}>
    <p>
      {g.status === 'finished'
        ? 'This game was not scored play by play, so there are no player stats.'
        : 'The score shows up here by itself as soon as the game starts. Nothing to reload.'}
    </p>
  </Empty>
)

function Details({ game: g }: { game: Game }) {
  const [tab, setTab] = useState<'feed' | 'box'>(g.status === 'live' ? 'feed' : 'box')
  const feed = feedOf(g)
  return (
    <section>
      <Seg
        label="Show"
        value={tab}
        options={[
          ['feed', 'Play by play'],
          ['box', 'Player stats'],
        ]}
        onChange={setTab}
      />
      {tab === 'feed' ? (
        feed.length ? (
          <ol className="feed">
            {feed.map(({ event, score }) => (
              <li key={event.id}>
                <i className={event.side?.toLowerCase()} />
                {sentence(g, event)}
                {score && <b>{score}</b>}
              </li>
            ))}
          </ol>
        ) : (
          <p className="soft">The first play shows up here.</p>
        )
      ) : (
        SIDES.map((s) => <Box key={s} game={g} side={s} />)
      )}
    </section>
  )
}

function Box({ game: g, side }: { game: Game; side: Side }) {
  if (!g.state) return null
  const { track_rebounds: reb, track_assists: ast } = g.rules
  const rows = g.players.filter((p) => p.side === side)
  const given = rows.reduce((n, p) => n + g.state!.players[p.id].points, 0)
  const rest = g.state[side].score - given
  return (
    <div className="scroll">
      <table>
        <caption>{sideName(g, side)}</caption>
        <thead>
          <tr>
            <th scope="col">Player</th>
            <th scope="col">Points</th>
            <th scope="col">1s</th>
            <th scope="col">2s</th>
            <th scope="col">Free throws</th>
            {reb && <th scope="col">Rebounds</th>}
            {ast && <th scope="col">Assists</th>}
            <th scope="col">Fouls</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((p) => {
            const l = g.state!.players[p.id]
            return (
              <tr key={p.id}>
                <td>{p.name}</td>
                <td>{l.points}</td>
                <td>{l.ones}</td>
                <td>{l.twos}</td>
                <td>{l.free_throws}</td>
                {reb && <td>{l.rebounds}</td>}
                {ast && <td>{l.assists}</td>}
                <td>{l.fouls}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {rest > 0 && (
        <p className="key">
          {rest} more point{rest === 1 ? '' : 's'} scored without naming a player.
        </p>
      )}
    </div>
  )
}
