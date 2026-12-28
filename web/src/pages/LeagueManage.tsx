import './games.css'
import './manage.css'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useState } from 'react'
import { Link, NavLink, useNavigate, useParams } from 'react-router'
import { type Link as AccessLink, api, del, type League, type LeagueCard, type LeagueFields, patch, post, put } from '../api'
import { addressFrom, LEAGUE_COLORS, readable } from '../color'
import { Banner } from '../ui/Banner'
import { Check, CopyButton, Failed, Field, Skeleton, useAction, useNotices, useTitle } from '../ui/kit'
import { useLeague } from './League'

export function NewLeague() {
  const go = useNavigate()
  const client = useQueryClient()
  useTitle('New league')
  return (
    <div className="page manage">
      <div className="in">
        <div className="page-head">
          <h1>Start a league</h1>
        </div>
        <LeagueForm
          save="Start the league"
          submit={async (fields) => {
            const made = await post<LeagueCard>('/leagues', fields)
            void client.invalidateQueries({ queryKey: ['leagues'] })
            go(`/l/${made.slug}/manage/staff`, { replace: true })
          }}
        />
      </div>
    </div>
  )
}

export function ManageLeague() {
  const { slug = '', tab } = useParams()
  const { data: l, error, refetch } = useLeague(slug)
  useTitle(l && `Manage ${l.name}`)
  if (error && !l) return <Failed error={error} retry={refetch} />
  if (!l) return <Skeleton />
  if (l.role !== 'owner' && l.role !== 'manager')
    return (
      <div className="page">
        <div className="in form">
          <h1>For organizers only</h1>
          <p>You can see {l.name}, but not change it.</p>
          <div>
            <Link className="btn red" to={`/l/${slug}`}>
              See the league
            </Link>
          </div>
        </div>
      </div>
    )
  const tabs = l.role === 'owner' ? { staff: 'Staff', settings: 'Settings' } : { staff: 'Staff' }
  const now = l.role === 'owner' && tab === 'settings' ? 'settings' : 'staff'
  return (
    <div className="page manage">
      <div className="in">
        <div className="page-head">
          <h1>{l.name}</h1>
          <Link className="btn small plain" to={`/l/${slug}`}>
            See the league
          </Link>
        </div>
        <nav className="seg" aria-label="Manage">
          {Object.entries(tabs).map(([key, label]) => (
            <NavLink key={key} to={`/l/${slug}/manage/${key}`} aria-current={key === now ? 'page' : undefined}>
              {label}
            </NavLink>
          ))}
        </nav>
        {now === 'staff' ? <Staff l={l} /> : <Settings l={l} />}
      </div>
    </div>
  )
}

const BLANK: LeagueFields = { name: '', slug: '', description: '', color: LEAGUE_COLORS[0][0], published: false }

function LeagueForm({ start, save, submit }: { start?: League; save: string; submit: (f: LeagueFields) => Promise<unknown> }) {
  const [f, setF] = useState<LeagueFields>(() =>
    start
      ? { name: start.name, slug: start.slug, description: start.description, color: start.color, published: start.published }
      : BLANK,
  )
  const [ownAddress, setOwnAddress] = useState(!!start)
  const [busy, act, error] = useAction()
  const set = (change: Partial<LeagueFields>) => setF({ ...f, ...change })
  const dark = readable(f.color)
  const taken = error?.code === 'slug_taken' ? error.message : undefined
  const send = (e: FormEvent) => {
    e.preventDefault()
    if (dark) void act(() => submit(f))
  }
  return (
    <form onSubmit={send} style={{ maxWidth: 720 }}>
      <Field
        label="Name"
        required
        maxLength={80}
        autoComplete="off"
        value={f.name}
        error={error?.fields.name}
        onChange={(e) => set({ name: e.target.value, ...(ownAddress ? {} : { slug: addressFrom(e.target.value) }) })}
      />
      <Field
        label="Web address"
        required
        minLength={3}
        maxLength={40}
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        value={f.slug}
        error={error?.fields.slug ?? taken}
        hint={
          start && f.slug !== start.slug
            ? 'Links to the old address stop working.'
            : `${location.host}/l/${f.slug || 'your-league'}`
        }
        onChange={(e) => {
          setOwnAddress(true)
          set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })
        }}
      />
      <Field label="About the league" hint="Shown at the top of its page.">
        {(props) => (
          <textarea {...props} maxLength={4000} value={f.description} onChange={(e) => set({ description: e.target.value })} />
        )}
      </Field>
      <fieldset>
        <legend>Colour</legend>
        <div className="swatches">
          {LEAGUE_COLORS.map(([hex, name]) => (
            <button
              key={hex}
              type="button"
              aria-label={name}
              aria-pressed={f.color === hex}
              style={{ background: hex }}
              onClick={() => set({ color: hex })}
            />
          ))}
          <input type="color" aria-label="Another colour" value={f.color} onChange={(e) => set({ color: e.target.value })} />
        </div>
        <p className={`hint ${dark ? '' : 'bad'}`} role="status">
          {dark
            ? 'Used at the top of the league’s page and its tournaments.'
            : 'White text cannot be read on this colour. Choose a darker one.'}
        </p>
      </fieldset>
      <Check
        label="Everyone can see this league"
        hint="Off: only you and the league’s staff. Each tournament has its own switch too."
        checked={f.published}
        onChange={(published) => set({ published })}
      />
      {error && !taken && (
        <p className="alert" role="alert">
          {error.message}
        </p>
      )}
      <div className="row">
        <button className="btn red" disabled={busy || !dark}>
          {busy ? 'Saving' : save}
        </button>
      </div>
    </form>
  )
}

/** The league is part of many pages, so all of them load again. */
function useLeagueRefresh() {
  const client = useQueryClient()
  return () =>
    Promise.all(['leagues', 'league', 'tournaments', 'tournament'].map((key) => client.invalidateQueries({ queryKey: [key] })))
}

function Settings({ l }: { l: League }) {
  const refresh = useLeagueRefresh()
  const client = useQueryClient()
  const go = useNavigate()
  const { ask, say } = useNotices()
  return (
    <div className="settings">
      <LeagueForm
        start={l}
        save="Save the settings"
        submit={async (fields) => {
          const saved = await put<LeagueCard>(`/leagues/${l.id}`, fields)
          client.setQueryData<League>(['league', saved.slug], { ...l, ...saved })
          if (saved.slug !== l.slug) go(`/l/${saved.slug}/manage/settings`, { replace: true })
          void refresh()
          say('Settings saved')
        }}
      />
      <LogoPicker l={l} refresh={refresh} />
      <section>
        <h2>Delete</h2>
        <p className="soft">Removes the league’s page, staff and rankings. Its tournaments stay, and belong to you.</p>
        <button
          type="button"
          className="link danger"
          onClick={() =>
            ask({
              title: `Delete ${l.name}?`,
              text: 'The league’s page and rankings are gone, and its staff can no longer open its tournaments. This cannot be undone.',
              yes: 'Delete the league',
              run: async () => {
                await del(`/leagues/${l.id}`)
                go('/', { replace: true })
                client.removeQueries({ queryKey: ['league', l.slug] })
                void refresh()
              },
            })
          }
        >
          Delete this league
        </button>
      </section>
    </div>
  )
}

/** Any picture from a phone, made small enough to load quickly at the court. */
async function smallPicture(file: File): Promise<string> {
  const picture = await createImageBitmap(file)
  const scale = Math.min(1, 256 / Math.max(picture.width, picture.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(picture.width * scale))
  canvas.height = Math.max(1, Math.round(picture.height * scale))
  const pen = canvas.getContext('2d')!
  pen.imageSmoothingQuality = 'high'
  pen.drawImage(picture, 0, 0, canvas.width, canvas.height)
  picture.close()
  return canvas.toDataURL('image/png')
}

function LogoPicker({ l, refresh }: { l: League; refresh: () => Promise<unknown> }) {
  const [busy, act, error] = useAction()
  const [unread, setUnread] = useState(false)
  const choose = async (file: File | undefined) => {
    if (!file) return
    const image = await smallPicture(file).catch(() => null)
    setUnread(!image)
    if (image) await act(() => put(`/leagues/${l.id}/logo`, { image }).then(refresh))
  }
  return (
    <section>
      <h2>Logo</h2>
      <Banner league={l}>{l.logo ? <img className="league-logo" src={l.logo} alt="The logo now" /> : <p>No logo yet</p>}</Banner>
      <div style={{ marginTop: 18 }}>
        <Field
          label="Choose a picture"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          disabled={busy}
          error={unread ? 'That file could not be read as a picture. Try a PNG or JPEG.' : error?.message}
          onChange={(e) => {
            void choose(e.target.files?.[0])
            e.target.value = ''
          }}
        />
      </div>
      {l.logo && (
        <button type="button" className="link danger" disabled={busy} onClick={() => act(() => del(`/leagues/${l.id}/logo`).then(refresh))}>
          Remove the logo
        </button>
      )}
    </section>
  )
}

type StaffRole = 'manager' | 'scorer'
interface People {
  owner: string
  members: { user_id: string; name: string; role: StaffRole }[]
  links: AccessLink[]
}
const DUTIES: Record<StaffRole, { name: string; can: string }> = {
  manager: { name: 'Organizer', can: 'Creates and runs every tournament of the league' },
  scorer: { name: 'Scorer', can: 'Scores every game of the league' },
}

function Staff({ l }: { l: League }) {
  const client = useQueryClient()
  const { ask } = useNotices()
  const [busy, act, error] = useAction()
  const key = ['league-staff', l.id]
  const { data, error: failed } = useQuery({ queryKey: key, queryFn: () => api<People>(`/leagues/${l.id}/members`) })
  if (failed && !data) return <p className="alert">{failed.message}</p>
  if (!data) return <Skeleton />
  const refresh = () => client.invalidateQueries({ queryKey: key })
  const owner = l.role === 'owner'
  const setRole = (id: string, role: StaffRole) => patch(`/leagues/${l.id}/members/${id}`, { role }).then(refresh)
  return (
    <div className="stack">
      {error && (
        <p className="alert" role="alert">
          {error.message}
        </p>
      )}
      <section>
        <h2>Staff</h2>
        <p className="soft">Their role counts in every tournament of the league, also in new ones.</p>
        <ul className="rows">
          <li>
            <div>
              <b>{data.owner}</b>
              <small>Owner. Also changes the league, its staff and its settings</small>
            </div>
          </li>
          {data.members.map((m) => (
            <li key={m.user_id}>
              <div>
                <b>{m.name}</b>
                <small>
                  {DUTIES[m.role].name}. {DUTIES[m.role].can}
                </small>
              </div>
              {owner && (
                <div className="row tight">
                  <button
                    type="button"
                    className="link"
                    disabled={busy}
                    onClick={() =>
                      m.role === 'scorer'
                        ? act(() => setRole(m.user_id, 'manager'))
                        : ask({
                            title: `Make ${m.name} a scorer?`,
                            text: 'They can then only score games. Open invitations to the league and its tournaments stop working, so make new ones if you need them.',
                            yes: 'Make scorer',
                            run: () => setRole(m.user_id, 'scorer'),
                          })
                    }
                  >
                    {m.role === 'scorer' ? 'Make organizer' : 'Make scorer'}
                  </button>
                  <button
                    type="button"
                    className="link danger"
                    onClick={() =>
                      ask({
                        title: `Remove ${m.name}?`,
                        text: 'They lose access to every tournament of the league. Open invitations stop working too, so make new ones if you need them. Court scoring links keep working until you stop them.',
                        yes: 'Remove',
                        run: () => del(`/leagues/${l.id}/members/${m.user_id}`).then(refresh),
                      })
                    }
                  >
                    Remove
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
      {owner && (
        <section>
          <h2>Invitations</h2>
          <p className="soft">Send a link. Whoever opens it signs in and joins the league with that role.</p>
          <ul className="rows">
            {(['manager', 'scorer'] as const).map((role) => {
              const link = data.links.find((x) => x.role === role)
              return (
                <li key={role}>
                  <div>
                    <b>{DUTIES[role].name}</b>
                    <small>{DUTIES[role].can}</small>
                  </div>
                  <div className="row tight">
                    {link ? (
                      <>
                        <CopyButton text={`${location.origin}/join/${link.token}`} label="Copy link" className="btn small blue" />
                        <button
                          type="button"
                          className="link danger"
                          onClick={() =>
                            ask({
                              title: 'Stop this invitation?',
                              text: 'The link stops working. People who have already joined stay.',
                              yes: 'Stop the link',
                              run: () => del(`/links/${link.token}`).then(refresh),
                            })
                          }
                        >
                          Stop
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn small plain"
                        disabled={busy}
                        onClick={() => act(() => post(`/leagues/${l.id}/links`, { role }).then(refresh))}
                      >
                        Make a link
                      </button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      )}
    </div>
  )
}
