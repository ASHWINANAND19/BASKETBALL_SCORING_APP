/**
 * The scorer's copy of one game. A tap counts here at once and is kept on the device until the
 * server has it, so a lost connection or a refresh never loses a basket.
 */
import { ApiError, type Game, type Side } from '../api'
import { type GameEvent, type GameState, replay, type Roster, RuleError } from './rules'

export type NewEvent = Omit<GameEvent, 'id' | 'at'>

export interface Snapshot {
  game: Game
  events: GameEvent[]
  state: GameState
  /** Taps the server does not have yet. */
  waiting: number
  offline: boolean
}

interface Options {
  send: (events: GameEvent[]) => Promise<Game>
  reload: () => Promise<Game>
  onProblem: (message: string) => void
  storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
}

export const rosterOf = (game: Game): Roster => Object.fromEntries(game.players.map((p) => [p.id, p.side as Side]))

const newId = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

export class ScorerStore {
  private game: Game
  private pending: GameEvent[]
  private offset: number
  private running: Promise<boolean> | null = null
  private offline = false
  private disposed = false
  private tries = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  private listeners = new Set<() => void>()
  private snapshot: Snapshot
  private key: string
  private o: Options

  constructor(game: Game, options: Options) {
    this.o = options
    // A game that was cleared and started again must not get the old taps.
    this.key = `pending:${game.id}:${game.started_at}`
    this.game = game
    this.offset = game.offset
    this.pending = this.unsent(this.stored())
    this.snapshot = this.build()
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  read = () => this.snapshot
  /** The time on the server, which every device shares. */
  now = () => Date.now() + this.offset

  add(event: NewEvent): boolean {
    const full: GameEvent = { ...event, id: newId(), at: this.now() }
    try {
      replay(this.game.rules, rosterOf(this.game), [...this.snapshot.events, full])
    } catch (e) {
      if (!(e instanceof RuleError)) throw e
      this.o.onProblem(e.message)
      return false
    }
    this.pending.push(full)
    this.changed()
    void this.flush()
    return true
  }

  /** A newer copy of the game, from our own request or from another scorer. */
  receive(game: Game): void {
    if (game.version < this.game.version) return
    // Live updates are the public version: keep what only a scorer is told.
    this.game = { ...game, role: game.role ?? this.game.role, players: game.role ? game.players : this.named(game) }
    this.offset = game.offset
    this.pending = this.unsent(this.pending)
    this.changed()
  }

  /** Sends what is waiting. Resolves to true once the server has everything. */
  flush(): Promise<boolean> {
    this.running ??= this.sendAll().finally(() => {
      this.running = null
    })
    return this.running
  }

  private async sendAll(): Promise<boolean> {
    clearTimeout(this.timer)
    try {
      while (this.pending.length) {
        const game = await this.o.send(this.pending.slice(0, 200))
        this.offline = false
        this.tries = 0
        this.receive(game)
      }
      return true
    } catch (e) {
      if (!(e instanceof ApiError)) throw e
      if (e.offline || e.status === 429) {
        this.offline = true
        if (!this.disposed) this.timer = setTimeout(() => void this.flush(), Math.min(15_000, 1000 * 2 ** this.tries++))
        this.changed()
      } else {
        await this.refused(e)
      }
      return false
    }
  }

  /** Sends what an earlier visit left behind, and allows retries again. */
  resume(): void {
    this.disposed = false
    if (this.pending.length) void this.flush()
  }

  dispose(): void {
    this.disposed = true
    clearTimeout(this.timer)
  }

  /** The server said no, for example because someone else finished the game. Its copy wins. */
  private async refused(e: ApiError): Promise<void> {
    this.pending = []
    this.changed()
    this.o.onProblem(`Your last tap was not saved. ${e.message}`)
    try {
      this.receive(await this.o.reload())
    } catch {
      // The next tap or live update brings the current version.
    }
  }

  private named(game: Game): Game['players'] {
    const known = new Map(this.game.players.map((p) => [p.id, p]))
    return game.players.map((p) => known.get(p.id) ?? p)
  }

  private unsent(events: GameEvent[]): GameEvent[] {
    const saved = new Set(this.game.events.map((e) => e.id))
    return events.filter((e) => !saved.has(e.id))
  }

  private build(): Snapshot {
    const roster = rosterOf(this.game)
    const events = [...this.game.events, ...this.pending]
    let state: GameState
    try {
      state = replay(this.game.rules, roster, events)
    } catch (e) {
      if (!(e instanceof RuleError)) throw e
      // Another scorer's change made our waiting taps impossible.
      this.pending = []
      this.save()
      state = replay(this.game.rules, roster, this.game.events)
      return { game: this.game, events: this.game.events, state, waiting: 0, offline: this.offline }
    }
    return { game: this.game, events, state, waiting: this.pending.length, offline: this.offline }
  }

  private changed(): void {
    this.snapshot = this.build()
    this.save()
    for (const l of this.listeners) l()
  }

  private get storage() {
    if (this.o.storage) return this.o.storage
    try {
      return localStorage
    } catch {
      return undefined
    }
  }

  private stored(): GameEvent[] {
    try {
      const found = JSON.parse(this.storage?.getItem(this.key) ?? '[]')
      return Array.isArray(found) ? found : []
    } catch {
      return []
    }
  }

  private save(): void {
    try {
      if (this.pending.length) this.storage?.setItem(this.key, JSON.stringify(this.pending))
      else this.storage?.removeItem(this.key)
    } catch {
      // Storage is full or blocked: the taps still count while the page is open.
    }
  }
}
