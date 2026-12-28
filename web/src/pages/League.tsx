import './games.css'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { api, type League, type Rankings, type TeamRanking } from '../api'
import { Banner } from '../ui/Banner'
import { TournamentRows } from '../ui/cards'
import { Foot } from '../ui/Foot'
import { Leaders } from '../ui/games'
import { Empty, Failed, Seg, ShareButton, Skeleton, useTitle } from '../ui/kit'

export const useLeague = (slug: string) =>
  useQuery({ queryKey: ['league', slug], queryFn: () => api<League>(`/leagues/${slug}`) })

export default function LeaguePage() {
  const { slug = '' } = useParams()
  const { data: l, error, refetch } = useLeague(slug)
  useTitle(l?.name)
  if (error && !l) return <Failed error={error} retry={refetch} />
  if (!l) return <Skeleton />
  const manage = l.role === 'owner' || l.role === 'manager'
  return (
    <>
      <Banner league={l}>
        {l.logo && <img className="league-logo" src={l.logo} alt="" width="96" height="96" />}
        <h1>{l.name}</h1>
        {l.description && <p className="about">{l.description}</p>}
        <div className="row">
          {manage && (
            <>
              <Link className="btn white" to={`/new?league=${l.id}`}>
                Create a tournament
              </Link>
              <Link className="btn white" to={`/l/${l.slug}/manage`}>
                Manage the league
              </Link>
            </>
          )}
          {l.published ? (
            <ShareButton title={l.name} path={`/l/${l.slug}`} className="btn white" />
          ) : (
            <span className="tag">Only the league’s staff can see this</span>
          )}
        </div>
      </Banner>
      <div className="in under egrid one">
        <section>
          <h2>Tournaments</h2>
          {l.tournaments.length ? (
            <TournamentRows items={l.tournaments} inLeague />
          ) : (
            <Empty title="No tournaments yet">
              <p>Tournaments of this league are listed here.</p>
            </Empty>
          )}
        </section>
        <Ranking slug={l.slug} />
      </div>
      <Foot />
    </>
  )
}

function Ranking({ slug }: { slug: string }) {
  const [category, setCategory] = useState('')
  const [more, setMore] = useState(false)
  const { data, error } = useQuery({
    queryKey: ['rankings', slug, category],
    queryFn: () => api<Rankings>(`/leagues/${slug}/rankings?category=${encodeURIComponent(category)}`),
    placeholderData: keepPreviousData,
  })
  if (error && !data) return <p className="alert">{error.message}</p>
  if (!data?.categories.length) return null
  const scorers = data.players.filter((p) => p.points > 0)
  const count = more ? 200 : 10
  return (
    <section>
      <h2>Rankings</h2>
      <p className="soft">All finished games of the league’s public tournaments.</p>
      {data.categories.length > 1 && (
        <Seg
          label="Category"
          value={category}
          options={[['', 'All'], ...data.categories.map((c): [string, string] => [c, c])]}
          onChange={setCategory}
        />
      )}
      <div className="ranking">
        <TeamTable rows={data.teams.slice(0, count)} />
        {scorers.length > 0 && (
          <div>
            <h3>Top scorers</h3>
            <Leaders rows={scorers.slice(0, count)} />
          </div>
        )}
      </div>
      {Math.max(data.teams.length, scorers.length) > 10 && (
        <button type="button" className="link" onClick={() => setMore(!more)}>
          {more ? 'Show fewer' : 'Show all'}
        </button>
      )}
    </section>
  )
}

const TeamTable = ({ rows }: { rows: TeamRanking[] }) => (
  <div className="scroll">
    <table>
      <caption>Teams, most wins first</caption>
      <thead>
        <tr>
          <th scope="col">Team</th>
          <th scope="col">Played</th>
          <th scope="col">Won</th>
          <th scope="col">Lost</th>
          <th scope="col">Points a game</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.team.id}>
            <td>
              <Link to={`/teams/${r.team.id}`}>{r.team.name}</Link>
            </td>
            <td>{r.played}</td>
            <td>{r.won}</td>
            <td>{r.lost}</td>
            <td>{r.average.toFixed(1)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  </div>
)
