import { Link } from 'react-router'
import type { TournamentCard } from '../api'
import { dateRange } from '../time'

/** Tournaments as rows, on the home page and in Explore. */
export function TournamentRows({ items }: { items: TournamentCard[] }) {
  return (
    <ul className="rows">
      {items.map((t) => (
        <li key={t.id}>
          <Link className="cover" to={`/t/${t.id}`}>
            <b>{t.name}</b>
            <small>{[dateRange(t.starts_on, t.ends_on), t.location].filter(Boolean).join(', ') || 'No date yet'}</small>
          </Link>
          <small>
            {t.live > 0 ? (
              <span className="live">{t.live} live</span>
            ) : t.games > 0 && t.finished === t.games ? (
              'Finished'
            ) : t.finished > 0 ? (
              `${t.finished} of ${t.games} games played`
            ) : (
              `${t.teams} team${t.teams === 1 ? '' : 's'}`
            )}
            {t.role && !t.published && <span className="tag">Private</span>}
          </small>
        </li>
      ))}
    </ul>
  )
}
