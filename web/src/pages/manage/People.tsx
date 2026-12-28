import { useQuery, useQueryClient } from '@tanstack/react-query'
import { type Link as AccessLink, api, del, post, type Tournament } from '../../api'
import { CopyButton, Skeleton, useAction, useNotices } from '../../ui/kit'

interface Helpers {
  helpers: { user_id: string; name: string; role: 'manager' | 'scorer' }[]
  links: AccessLink[]
}

const linkUrl = (l: AccessLink) => `${location.origin}/${l.role === 'court' || l.role === 'game' ? 's' : 'join'}/${l.token}`

function LinkRow({ link, name, about, stop }: { link: AccessLink; name: string; about: string; stop?: () => void }) {
  return (
    <li>
      <div>
        <b>{name}</b>
        <small>{about}</small>
      </div>
      <div className="row tight">
        <CopyButton text={linkUrl(link)} label="Copy link" className="btn small blue" />
        {stop && (
          <button type="button" className="link danger" onClick={stop}>
            Stop
          </button>
        )}
      </div>
    </li>
  )
}

export function People({ t }: { t: Tournament }) {
  const client = useQueryClient()
  const { ask } = useNotices()
  const [busy, act, error] = useAction()
  const key = ['helpers', t.id]
  const { data, error: failed } = useQuery({ queryKey: key, queryFn: () => api<Helpers>(`/tournaments/${t.id}/helpers`) })
  if (failed && !data) return <p className="alert">{failed.message}</p>
  if (!data) return <Skeleton />
  const refresh = () => client.invalidateQueries({ queryKey: key })
  const make = (body: object) => act(() => post(`/tournaments/${t.id}/links`, body).then(refresh))
  const stop = (l: AccessLink, name: string) =>
    ask({
      title: 'Stop this link?',
      text: `The link for ${name} stops working at once, also for people who have it open. You can make a new one.`,
      yes: 'Stop the link',
      run: () => del(`/links/${l.token}`).then(refresh),
    })
  const row = (l: AccessLink, name: string, about: string) => (
    <LinkRow key={l.token} link={l} name={name} about={about} stop={l.role !== 'manager' || t.role === 'owner' ? () => stop(l, name) : undefined} />
  )
  const of = (role: AccessLink['role']) => data.links.filter((l) => l.role === role)
  const gameName = (id: string | null) => {
    const g = t.games.find((x) => x.id === id)
    return g ? `${g.team_a.name} v ${g.team_b.name}` : 'One game'
  }
  return (
    <div className="stack">
      {error && (
        <p className="alert" role="alert">
          {error.message}
        </p>
      )}
      <section>
        <h2>Scorers</h2>
        <p className="soft">
          Give each court its own link. Whoever has it can score the games on that court, without an account, and change nothing else. For a
          single game, use “Scoring link” next to the game.
        </p>
        <ul className="rows">
          {t.courts.map((c) => {
            const links = of('court').filter((l) => l.court_id === c.id)
            return links.length ? (
              links.map((l) => row(l, c.name, 'All games on this court'))
            ) : (
              <li key={c.id}>
                <div>
                  <b>{c.name}</b>
                  <small>No link yet</small>
                </div>
                <button type="button" className="btn small plain" disabled={busy} onClick={() => make({ role: 'court', court_id: c.id })}>
                  Make a link
                </button>
              </li>
            )
          })}
          {of('game').map((l) => row(l, gameName(l.game_id), 'This game only'))}
        </ul>
      </section>
      <section>
        <h2>Helpers</h2>
        <p className="soft">
          People with an account who help run the whole tournament.
          {t.league && ` The staff of ${t.league.name} can do so already.`}
        </p>
        <ul className="rows">
          {data.helpers.map((h) => (
            <li key={h.user_id}>
              <div>
                <b>{h.name}</b>
                <small>{h.role === 'manager' ? 'Can change everything except delete the tournament' : 'Can score every game'}</small>
              </div>
              {t.role === 'owner' && (
                <button
                  type="button"
                  className="link danger"
                  onClick={() =>
                    ask({
                      title: `Remove ${h.name}?`,
                      text: 'They can no longer help run this tournament. Stop the invitation link too if they should not come back.',
                      yes: 'Remove',
                      run: () => del(`/tournaments/${t.id}/helpers/${h.user_id}`).then(refresh),
                    })
                  }
                >
                  Remove
                </button>
              )}
            </li>
          ))}
          {of('scorer').map((l) => row(l, 'Invitation for scorers', 'Anyone who opens it can score every game'))}
          {of('manager').map((l) => row(l, 'Invitation for organizers', 'Anyone who opens it can change the tournament'))}
        </ul>
        <div className="row" style={{ marginTop: 18 }}>
          {!of('scorer').length && (
            <button type="button" className="btn small plain" disabled={busy} onClick={() => make({ role: 'scorer' })}>
              Invite scorers
            </button>
          )}
          {t.role === 'owner' && !of('manager').length && (
            <button type="button" className="btn small plain" disabled={busy} onClick={() => make({ role: 'manager' })}>
              Invite another organizer
            </button>
          )}
        </div>
      </section>
    </div>
  )
}
