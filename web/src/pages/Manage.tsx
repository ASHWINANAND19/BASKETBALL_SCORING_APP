import './games.css'
import './manage.css'
import { NavLink, Link, useParams } from 'react-router'
import { useTournament } from '../data'
import { Failed, ShareButton, Skeleton, useTitle } from '../ui/kit'
import { People } from './manage/People'
import { Schedule } from './manage/Schedule'
import { Settings } from './manage/Settings'
import { TeamsAndDraw } from './manage/Teams'

const TABS = [
  ['teams', 'Teams and draw', TeamsAndDraw],
  ['schedule', 'Schedule and results', Schedule],
  ['people', 'Scorers and helpers', People],
  ['settings', 'Settings', Settings],
] as const

export default function Manage() {
  const { id = '', tab = 'teams' } = useParams()
  const { data: t, error, refetch } = useTournament(id)
  useTitle(t && `Manage ${t.name}`)
  if (error && !t) return <Failed error={error} retry={refetch} />
  if (!t) return <Skeleton />
  if (t.role !== 'owner' && t.role !== 'manager')
    return (
      <div className="page">
        <div className="in form">
          <h1>For organizers only</h1>
          <p>You can watch {t.name}, but not change it.</p>
          <div>
            <Link className="btn red" to={`/t/${id}`}>
              See the tournament
            </Link>
          </div>
        </div>
      </div>
    )
  const View = (TABS.find((x) => x[0] === tab) ?? TABS[0])[2]
  return (
    <div className="page manage">
      <div className="in">
        <div className="page-head">
          <h1>{t.name}</h1>
          <div className="row">
            <Link className="btn small plain" to={`/t/${id}`}>
              See the public page
            </Link>
            {t.published && <ShareButton title={t.name} path={`/t/${id}`} className="btn small plain" />}
          </div>
        </div>
        <nav className="seg" aria-label="Manage">
          {TABS.map(([key, label]) => (
            <NavLink key={key} to={`/t/${id}/manage/${key}`} aria-current={key === tab ? 'page' : undefined}>
              {label}
            </NavLink>
          ))}
        </nav>
        <View t={t} />
      </div>
    </div>
  )
}
