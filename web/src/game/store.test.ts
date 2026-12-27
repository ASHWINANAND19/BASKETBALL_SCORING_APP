import { describe, expect, it, vi } from 'vitest'
import { ApiError, type Game } from '../api'
import { FIBA, type GameEvent } from './rules'
import { ScorerStore } from './store'

const game = (events: GameEvent[] = [], version = 1): Game =>
  ({
    id: 'g1',
    status: 'live',
    role: 'score',
    rules: FIBA,
    version,
    events,
    server_time: Date.now(),
    offset: 0,
    players: [
      { id: 'a1', side: 'A', name: 'Ann', number: null },
      { id: 'b1', side: 'B', name: 'Bo', number: null },
    ],
  }) as unknown as Game

const memory = () => {
  const data = new Map<string, string>()
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  }
}

/** A tiny server that stores events once. */
function setup(storage = memory()) {
  const saved: GameEvent[] = []
  let version = 1
  const net = { down: false, refuse: false }
  const onProblem = vi.fn()
  const send = vi.fn(async (events: GameEvent[]) => {
    if (net.down) throw new ApiError(0, 'offline', 'No connection.')
    if (net.refuse) throw new ApiError(409, 'not_live', 'This game is over.')
    for (const e of events) if (!saved.some((s) => s.id === e.id)) saved.push(e)
    return game([...saved], ++version)
  })
  const make = () =>
    new ScorerStore(game([...saved], version), { send, reload: async () => game([...saved], ++version), onProblem, storage })
  return { saved, net, send, onProblem, make }
}

const two = { type: 'point', side: 'A', player: 'a1', value: 2 } as const

describe('ScorerStore', () => {
  it('counts a tap before the server answers', async () => {
    const s = setup()
    const store = s.make()
    store.add(two)
    expect(store.read().state.A.score).toBe(2)
    expect(store.read().waiting).toBe(1)
    await vi.waitFor(() => expect(store.read().waiting).toBe(0))
    expect(s.saved).toHaveLength(1)
  })

  it('sends taps made while an earlier one was on its way', async () => {
    const s = setup()
    const store = s.make()
    for (let i = 0; i < 5; i++) store.add(two)
    await vi.waitFor(() => expect(s.saved).toHaveLength(5))
    expect(store.read().state.A.score).toBe(10)
  })

  it('keeps taps through a lost connection and a refresh', async () => {
    vi.useFakeTimers()
    const s = setup()
    s.net.down = true
    const first = s.make()
    first.add(two)
    first.add(two)
    await vi.advanceTimersByTimeAsync(10)
    expect(first.read().offline).toBe(true)
    first.dispose()

    const second = s.make()
    expect(second.read().state.A.score).toBe(4)
    s.net.down = false
    expect(await second.flush()).toBe(true)
    expect(s.saved).toHaveLength(2)
    expect(second.read().offline).toBe(false)
    vi.useRealTimers()
  })

  it('tries again by itself', async () => {
    vi.useFakeTimers()
    const s = setup()
    s.net.down = true
    const store = s.make()
    store.add(two)
    await vi.advanceTimersByTimeAsync(10)
    s.net.down = false
    await vi.advanceTimersByTimeAsync(5000)
    expect(s.saved).toHaveLength(1)
    vi.useRealTimers()
  })

  it('goes back to the server copy when a tap is refused', async () => {
    const s = setup()
    s.net.refuse = true
    const store = s.make()
    store.add(two)
    await vi.waitFor(() => expect(s.onProblem).toHaveBeenCalled())
    expect(store.read().state.A.score).toBe(0)
    expect(store.read().waiting).toBe(0)
  })

  it('refuses impossible taps without sending them', () => {
    const s = setup()
    const store = s.make()
    store.add({ type: 'timeout', side: 'A' })
    expect(store.add({ type: 'timeout', side: 'A' })).toBe(false)
    expect(s.onProblem).toHaveBeenCalledOnce()
  })

  it('ignores an older copy arriving late', () => {
    const s = setup()
    const store = s.make()
    store.receive(game([{ id: 'x', at: 0, ...two }], 9))
    store.receive(game([], 3))
    expect(store.read().state.A.score).toBe(2)
  })
})
