import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'
import { api, post, type Team } from '../api'
import { TeamForm } from '../ui/forms'
import { Foot } from '../ui/Foot'
import { Dialog, Empty, Failed, Skeleton, useNotices, useTitle } from '../ui/kit'

export default function Teams() {
  const client = useQueryClient()
  const { say } = useNotices()
  const [adding, setAdding] = useState(false)
  const { data, error, refetch } = useQuery({ queryKey: ['teams'], queryFn: () => api<Team[]>('/teams') })
  useTitle('Teams')
  if (error && !data) return <Failed error={error} retry={refetch} />
  if (!data) return <Skeleton />
  return (
    <>
      <div className="page">
        <div className="in">
          <div className="page-head">
            <h1>Teams</h1>
            {data.length > 0 && (
              <button type="button" className="btn red" onClick={() => setAdding(true)}>
                New team
              </button>
            )}
          </div>
          {data.length ? (
            <ul className="rows">
              {data.map((t) => (
                <li key={t.id}>
                  <Link className="cover" to={`/teams/${t.id}`}>
                    <b>{t.name}</b>
                    <small>{t.players.map((p) => p.name).join(', ') || 'No players yet'}</small>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="No teams yet">
              <p>Save a team once and use it in every game and tournament. Its results are kept together.</p>
              <button type="button" className="btn red" onClick={() => setAdding(true)}>
                New team
              </button>
            </Empty>
          )}
        </div>
      </div>
      <Foot />
      {adding && (
        <Dialog title="New team" onClose={() => setAdding(false)}>
          <TeamForm
            save="Save the team"
            saved
            submit={async (team) => {
              await post('/teams', team)
              await client.invalidateQueries({ queryKey: ['teams'] })
              void client.invalidateQueries({ queryKey: ['players'] })
              say('Team saved')
              setAdding(false)
            }}
          />
        </Dialog>
      )}
    </>
  )
}
