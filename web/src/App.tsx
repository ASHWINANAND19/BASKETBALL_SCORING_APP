import { lazy, type ReactNode, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, type Location, NavLink, Route, Routes, useLocation, useNavigationType } from 'react-router'
import { useMe, useSignOut, SignedIn } from './auth'
import { calm, Failed, Logo, Skeleton, useNotices } from './ui/kit'
import { ApiError } from './api'

const Landing = lazy(() => import('./pages/Landing'))
const Home = lazy(() => import('./pages/Home'))
const Explore = lazy(() => import('./pages/Explore'))
const NewTournament = lazy(() => import('./pages/NewTournament'))
const TournamentPage = lazy(() => import('./pages/Tournament'))
const Manage = lazy(() => import('./pages/Manage'))
const CourtScreen = lazy(() => import('./pages/CourtScreen'))
const GamePage = lazy(() => import('./pages/Game'))
const GameScreen = lazy(() => import('./pages/GameScreen'))
const Scorer = lazy(() => import('./pages/Scorer'))
const Teams = lazy(() => import('./pages/Teams'))
const TeamPage = lazy(() => import('./pages/Team'))
const Play = lazy(() => import('./pages/Play'))
const Me = lazy(() => import('./pages/Me'))
const LeaguePage = lazy(() => import('./pages/League'))
const leagueForms = () => import('./pages/LeagueManage')
const NewLeague = lazy(() => leagueForms().then((m) => ({ default: m.NewLeague })))
const ManageLeague = lazy(() => leagueForms().then((m) => ({ default: m.ManageLeague })))
const account = () => import('./pages/Account')
const SignIn = lazy(() => account().then((m) => ({ default: m.SignIn })))
const SignUp = lazy(() => account().then((m) => ({ default: m.SignUp })))
const Forgot = lazy(() => account().then((m) => ({ default: m.Forgot })))
const Reset = lazy(() => account().then((m) => ({ default: m.Reset })))
const links = () => import('./pages/Links')
const ScorerLink = lazy(() => links().then((m) => ({ default: m.ScorerLink })))
const Join = lazy(() => links().then((m) => ({ default: m.Join })))
const Register = lazy(() => links().then((m) => ({ default: m.Register })))
const Claim = lazy(() => links().then((m) => ({ default: m.Claim })))

const fullScreen = (path: string) => /\/(score|screen)$/.test(path)

/** Pages in the same area change without the turning card, as tabs do. */
const area = (path: string) => {
  const [, first, id, last] = path.split('/')
  if (['signin', 'signup', 'forgot', 'reset'].includes(first)) return 'account'
  return [first, id, fullScreen(path) ? last : ''].join('/')
}

function Front() {
  const me = useMe()
  if (me.isPending) return <Skeleton />
  return me.data ? <Home /> : <Landing />
}

const mine = (page: ReactNode) => <SignedIn>{page}</SignedIn>

export function App() {
  const [shown, turn] = usePageTurn()
  return (
    <>
      {!fullScreen(shown.pathname) && <Bar location={shown} />}
      <main id="main" tabIndex={-1}>
        <Suspense fallback={<Skeleton />}>
          <Routes location={shown}>
            <Route path="/" element={<Front />} />
            <Route path="/signin" element={<SignIn />} />
            <Route path="/signup" element={<SignUp />} />
            <Route path="/forgot" element={<Forgot />} />
            <Route path="/reset" element={<Reset />} />
            <Route path="/explore" element={<Explore />} />
            <Route path="/new" element={<NewTournament />} />
            <Route path="/t/:id" element={<TournamentPage />} />
            <Route path="/t/:id/manage/:tab?" element={mine(<Manage />)} />
            <Route path="/t/:id/screen" element={<CourtScreen />} />
            <Route path="/l/:slug" element={<LeaguePage />} />
            <Route path="/l/:slug/manage/:tab?" element={mine(<ManageLeague />)} />
            <Route path="/leagues/new" element={mine(<NewLeague />)} />
            <Route path="/g/:id" element={<GamePage />} />
            <Route path="/g/:id/score" element={<Scorer />} />
            <Route path="/g/:id/screen" element={<GameScreen />} />
            <Route path="/s/:token" element={<ScorerLink />} />
            <Route path="/join/:token" element={<Join />} />
            <Route path="/register/:code" element={<Register />} />
            <Route path="/claim/:code" element={<Claim />} />
            <Route path="/teams" element={mine(<Teams />)} />
            <Route path="/teams/:id" element={<TeamPage />} />
            <Route path="/play" element={mine(<Play />)} />
            <Route path="/me" element={mine(<Me />)} />
            <Route path="*" element={<Failed error={new ApiError(404, 'not_found', 'There is no page at this address.')} />} />
          </Routes>
        </Suspense>
      </main>
      <div className="turn" ref={turn} aria-hidden="true">
        <i />
      </div>
    </>
  )
}

/** A card turns down over the old page and away from the new one. Returns the page to show. */
function usePageTurn(): [Location, React.RefObject<HTMLDivElement | null>] {
  const location = useLocation()
  const how = useNavigationType()
  const turn = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(location)
  const next = useRef({ location, how })
  const covering = useRef(false)
  const places = useRef(new Map<string, number>())

  useEffect(() => {
    history.scrollRestoration = 'manual'
  }, [])

  useEffect(() => {
    next.current = { location, how }
    if (location === shown || covering.current) return
    places.current.set(shown.key, scrollY)
    const card = turn.current!.firstElementChild as HTMLElement
    if (calm() || area(location.pathname) === area(shown.pathname)) return setShown(location)

    covering.current = true
    turn.current!.style.visibility = 'visible'
    card.style.background = location.pathname.endsWith('/score') ? 'var(--blue)' : 'var(--red)'
    card.getAnimations().forEach((a) => a.cancel())
    const down = card.animate([{ transform: 'rotateX(98deg)' }, { transform: 'none' }], {
      duration: 300,
      easing: 'cubic-bezier(.5,0,.3,1)',
      fill: 'forwards',
    })
    down.onfinish = () => {
      covering.current = false
      setShown(next.current.location)
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          if (covering.current) return
          const up = card.animate([{ transform: 'none' }, { transform: 'rotateX(98deg)' }], {
            duration: 420,
            easing: 'cubic-bezier(.6,0,.2,1)',
            fill: 'forwards',
          })
          down.cancel()
          up.onfinish = () => {
            if (!covering.current) turn.current!.style.visibility = ''
          }
        }),
      )
    }
  }, [location])

  const first = useRef(true)
  const path = shown.pathname
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    // Going back returns to where you were; a new page starts at the top with focus on it.
    scrollTo(0, next.current.how === 'POP' ? (places.current.get(shown.key) ?? 0) : 0)
    document.getElementById('main')?.focus({ preventScroll: true })
  }, [path])

  return [shown, turn]
}

function Bar({ location }: { location: Location }) {
  const me = useMe()
  const signOut = useSignOut()
  const { say } = useNotices()
  const [open, setOpen] = useState(false)
  const [solid, setSolid] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  const user = me.data
  const landing = location.pathname === '/' && !me.isPending && !user
  useEffect(() => setOpen(false), [location])
  useEffect(() => {
    if (!open) return
    const close = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setOpen(false)
      menuButton.current?.focus()
    }
    addEventListener('keydown', close)
    return () => removeEventListener('keydown', close)
  }, [open])
  useEffect(() => {
    if (!landing) return
    const look = () => setSolid(scrollY > (document.getElementById('story')?.offsetHeight ?? 0) - 80)
    look()
    addEventListener('scroll', look, { passive: true })
    return () => removeEventListener('scroll', look)
  }, [landing])

  const leave = () => signOut().catch((e) => say(e.message, true))
  const signin = <Link to={`/signin?next=${encodeURIComponent(location.pathname)}`}>Sign in</Link>
  return (
    <>
      <a className="skip" href="#main">
        Skip to the page
      </a>
      <header className={`bar ${landing ? 'over' : ''} ${solid || open ? 'solid' : ''}`}>
        <Link className="logo" to="/" aria-label="GameScorer, start page">
          <Logo />
          <span>GameScorer</span>
        </Link>
        <nav aria-label="Main">
          {user && (
            <NavLink to="/" end>
              My games
            </NavLink>
          )}
          <NavLink to="/explore">Explore</NavLink>
          {user && (
            <>
              <NavLink className="more" to="/teams">
                Teams
              </NavLink>
              <NavLink className="more" to="/me">
                Me
              </NavLink>
            </>
          )}
          {me.isSuccess && !user && signin}
        </nav>
        {location.pathname !== '/new' && (
          <Link className="btn red small" to="/new">
            Create a tournament
          </Link>
        )}
        <button
          ref={menuButton}
          type="button"
          className="burger"
          aria-label={open ? 'Close the menu' : 'Open the menu'}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
            <path d={open ? 'M5 5l14 14M19 5L5 19' : 'M4 7h16M4 12h16M4 17h16'} />
          </svg>
        </button>
      </header>
      {open && (
        <nav className="menu" aria-label="Menu">
          <Link to="/new">Create a tournament</Link>
          <Link to="/play">Score a single game</Link>
          {user && <Link to="/teams">Teams</Link>}
          {user && <Link to="/me">My account and stats</Link>}
          {user ? (
            <button type="button" onClick={leave}>
              Sign out
            </button>
          ) : (
            <Link to="/signup">Create an account</Link>
          )}
        </nav>
      )}
    </>
  )
}
