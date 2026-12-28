/** Small parts used on every page. */
import {
  createContext,
  type InputHTMLAttributes,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Link } from 'react-router'
import { ApiError } from '../api'

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches

/** The score card. Going up, the front card turns over the rings; an undo brings it back down. */
export function Flip({ side, value }: { side: 'a' | 'b'; value: number }) {
  const front = useRef<HTMLSpanElement>(null)
  const turning = useRef<HTMLSpanElement>(null)
  const before = useRef(value)

  useEffect(() => {
    const old = before.current
    before.current = value
    const card = turning.current
    if (old === value || !card || !front.current || calm()) return
    const up = 'rotateX(98deg)'
    const back = value < old
    // The extra card shows the old number: it goes up and away, or the lower card comes back over it.
    const top = back ? front.current : card
    card.textContent = String(old)
    card.hidden = false
    card.style.zIndex = back ? '0' : '2'
    front.current.style.zIndex = '1'
    const run = top.animate(back ? [{ transform: up }, { transform: 'none' }] : [{ transform: 'none' }, { transform: up }], {
      duration: back ? 380 : 460,
      easing: 'cubic-bezier(.6,0,.2,1)',
    })
    run.onfinish = () => {
      card.hidden = true
    }
    return () => {
      run.cancel()
      card.hidden = true
    }
  }, [value])

  return (
    <div className={`flip ${side} ${value > 99 ? 'long' : ''}`}>
      <span ref={turning} hidden aria-hidden="true" />
      <span ref={front}>{value}</span>
    </div>
  )
}

export function Pips({ fouls, bonus, double }: { fouls: number; bonus: number; double: number }) {
  const count = double || bonus || 10
  if (count > 15) return <span>{fouls} team fouls</span>
  return (
    <div className="pips" role="img" aria-label={`${fouls} team fouls`}>
      {Array.from({ length: count }, (_, i) => (
        <i key={i} className={`${i < fouls ? 'on' : ''} ${i + 1 === bonus || i + 1 === double ? 'gap' : ''}`} />
      ))}
    </div>
  )
}

/** A cropped piece of the court, behind page headers. */
export function Court({ className = 'court', plain }: { className?: string; plain?: boolean }) {
  return (
    <svg className={className} viewBox="0 0 1500 560" preserveAspectRatio="xMaxYMin slice" aria-hidden="true">
      {!plain && (
        <>
          <path fill="var(--sky-deep)" d="M790 0v150a340 340 0 0 0 660 0V0z" />
          <path fill="var(--red)" d="M998 0h245v290H998z" />
        </>
      )}
      <g fill="none" stroke="#fff" strokeWidth="5" opacity={plain ? 0.5 : undefined}>
        <path d="M998 0v290h245V0M1030 290a90 90 0 0 0 181 0M790 0v150a340 340 0 0 0 660 0V0" />
      </g>
    </svg>
  )
}

export function Logo() {
  return (
    <svg viewBox="0 0 44 40" aria-hidden="true">
      <path fill="var(--red)" d="M0 6h21v34H0z" />
      <path fill="var(--blue)" d="M23 6h21v34H23z" />
      <path fill="none" stroke="var(--ink)" strokeWidth="2.6" d="M7 10V3.500a3 3 0 0 1 6 0V10M31 10V3.500a3 3 0 0 1 6 0V10" />
      <path fill="#fff" d="M4.500 17h12v7.500h-7v3h7V35h-12v-3.500h8.500v-3h-8.500V21H13v-.500H4.500zM31 17h5.500v18h-4V21H31z" />
    </svg>
  )
}

export const BackIcon = () => (
  <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M20 12H5M11 5l-7 7 7 7" />
  </svg>
)

export function Field({
  label,
  hint,
  error,
  children,
  ...input
}: {
  label: string
  hint?: ReactNode
  error?: string
  children?: (props: { id: string; 'aria-describedby'?: string; 'aria-invalid'?: boolean }) => ReactNode
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'children'>) {
  const id = useId()
  const note = error ?? hint
  const props = { id, 'aria-describedby': note ? `${id}-note` : undefined, 'aria-invalid': error ? true : undefined }
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      {children ? children(props) : <input {...input} {...props} />}
      {note && (
        <p id={`${id}-note`} className={`hint ${error ? 'bad' : ''}`}>
          {note}
        </p>
      )}
    </div>
  )
}

/** A choice of two to four, shown as cards. */
export function Pick<T extends string>({
  legend,
  value,
  options,
  onChange,
}: {
  legend: string
  value: T
  options: [T, string][]
  onChange: (v: T) => void
}) {
  const name = useId()
  return (
    <fieldset>
      <legend>{legend}</legend>
      <div className="pick">
        {options.map(([v, text]) => (
          <label key={v}>
            <input type="radio" name={name} checked={v === value} onChange={() => onChange(v)} />
            <span>{text}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}

export function Check({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string
  hint?: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        {label}
        {hint && <small>{hint}</small>}
      </span>
    </label>
  )
}

export function Seg<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: [T, string][]
  onChange: (v: T) => void
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, text]) => (
        <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>
          {text}
        </button>
      ))}
    </div>
  )
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onMouseDown={(e) => e.target === ref.current && onClose()}
    >
      <div className="dialog">
        <div className="row between">
          <h2 id={id}>{title}</h2>
          <button type="button" className="link" onClick={onClose}>
            Close
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}

/* Messages and confirmations, from anywhere */

interface Ask {
  title: string
  text: string
  yes: string
  run: () => Promise<unknown>
}
const Notices = createContext<{ say: (text: string, bad?: boolean) => void; ask: (a: Ask) => void } | null>(null)

export function NoticeProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<{ text: string; bad?: boolean; n: number } | null>(null)
  const [question, setQuestion] = useState<Ask | null>(null)
  const say = useCallback((text: string, bad?: boolean) => setToast({ text, bad, n: Date.now() }), [])
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), toast.bad ? 7000 : 3500)
    return () => clearTimeout(t)
  }, [toast])
  const value = useMemo(() => ({ say, ask: setQuestion }), [say])
  return (
    <Notices value={value}>
      {children}
      {question && <Confirm {...question} onClose={() => setQuestion(null)} />}
      <div aria-live="polite">
        {toast && (
          // As a popover it also shows above an open dialog.
          <p key={toast.n} popover="manual" ref={(el) => el?.showPopover?.()} className={`toast ${toast.bad ? 'bad' : ''}`}>
            {toast.text}
          </p>
        )}
      </div>
    </Notices>
  )
}

export const useNotices = () => useContext(Notices)!

function Confirm({ title, text, yes, run, onClose }: Ask & { onClose: () => void }) {
  const [busy, act, error] = useAction()
  return (
    <Dialog title={title} onClose={onClose}>
      <p>{text}</p>
      {error && <p className="alert">{error.message}</p>}
      <div className="row">
        <button type="button" className="btn red" disabled={busy} onClick={() => act(run).then((ok) => ok && onClose())}>
          {yes}
        </button>
        <button type="button" className="btn plain" onClick={onClose}>
          Keep it
        </button>
      </div>
    </Dialog>
  )
}

/** Runs a request once at a time and holds its error. `act` resolves to true when it worked. */
export function useAction(): [boolean, (run: () => Promise<unknown>) => Promise<boolean>, ApiError | null] {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const active = useRef(false)
  const act = useCallback(async (run: () => Promise<unknown>) => {
    if (active.current) return false
    active.current = true
    setBusy(true)
    setError(null)
    try {
      await run()
      return true
    } catch (e) {
      setError(e instanceof ApiError ? e : new ApiError(500, 'unknown', 'Something went wrong. Please try again.'))
      if (!(e instanceof ApiError)) console.error(e)
      return false
    } finally {
      active.current = false
      setBusy(false)
    }
  }, [])
  return [busy, act, error]
}

/* Waiting, failing, and having nothing yet */

export const Skeleton = () => (
  <div className="page">
    <div className="in skeleton" role="status" aria-label="Loading">
      <i />
      <i />
      <i />
      <i />
    </div>
  </div>
)

export function Failed({ error, retry }: { error: unknown; retry?: () => void }) {
  const e = error instanceof ApiError ? error : null
  return (
    <div className="page">
      <div className="in">
        <h1>{e?.status === 404 ? 'Not here' : e?.offline ? 'No connection' : 'That did not load'}</h1>
        <p style={{ margin: '18px 0 26px' }}>{e?.message ?? 'Something went wrong. Please try again.'}</p>
        <div className="row">
          {retry && e?.status !== 404 && (
            <button type="button" className="btn red" onClick={retry}>
              Try again
            </button>
          )}
          <Link className="btn plain" to="/">
            Go to the start
          </Link>
        </div>
      </div>
    </div>
  )
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children}
    </div>
  )
}

export function useTitle(title: string | undefined) {
  useEffect(() => {
    document.title = title ? `${title} | GameScorer` : 'GameScorer'
  }, [title])
}

export function CopyButton({ text, label, className = 'btn small plain' }: { text: string; label: string; className?: string }) {
  const { say } = useNotices()
  return (
    <button
      type="button"
      className={className}
      onClick={() =>
        navigator.clipboard.writeText(text).then(
          () => say('Link copied'),
          () => prompt('Copy this link', text),
        )
      }
    >
      {label}
    </button>
  )
}

/** Phones get their own share sheet; elsewhere the link is copied. */
export function ShareButton({ title, path, className }: { title: string; path: string; className?: string }) {
  const url = location.origin + path
  if (typeof navigator.share !== 'function') return <CopyButton text={url} label="Copy link" className={className} />
  return (
    <button type="button" className={className} onClick={() => navigator.share({ title, url }).catch(() => {})}>
      Share
    </button>
  )
}
