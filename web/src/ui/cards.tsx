import { Link } from 'react-router'
import type { LeagueCard, TournamentCard } from '../api'
import { dateRange } from '../time'

/** Tournaments as rows, on the home page, in Explore and on a league's page. */
export function TournamentRows({ items, inLeague }: { items: TournamentCard[]; inLeague?: boolean }) {
  return (
    <ul className="rows">
      {items.map((t) => (
        <li key={t.id}>
          <Link className="cover" to={`/t/${t.id}`}>
            <b>{t.name}</b>
            <small>{[!inLeague && t.league?.name, dateRange(t.starts_on, t.ends_on), t.location].filter(Boolean).join(', ') || 'No date yet'}</small>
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

const DUTY = { owner: 'Your league', manager: 'You are an organizer', scorer: 'You are a scorer' }

export function LeagueRows({ items }: { items: LeagueCard[] }) {
  if (!items.length) return null
  return (
    <ul className="rows">
      {items.map((l) => (
        <li key={l.id}>
          <Link className="cover" to={`/l/${l.slug}`}>
            <b>{l.name}</b>
            <small>{l.role && DUTY[l.role]}</small>
          </Link>
          <small>{!l.published && <span className="tag">Private</span>}</small>
        </li>
      ))}
    </ul>
  )
}
