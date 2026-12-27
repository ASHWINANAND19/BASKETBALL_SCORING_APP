/** Loading and refreshing what the pages show. */
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, type Clock, type Game, type GameSummary, stamped, type Tournament } from './api'
import { remainingMs } from './game/rules'
import { useLive } from './live'

export const gameKey = (id: string) => ['game', id]
export const tournamentKey = (id: string) => ['tournament', id]

/** One game, kept up to date. `lost` is when we last heard, while the connection is down. */
export function useGame(id: string) {
  const client = useQueryClient()
  const query = useQuery({ queryKey: gameKey(id), queryFn: () => api<Game>(`/games/${id}`) })
  const lost = useLive('game', query.data ? id : undefined, (data: { game?: Game }) => {
    const fresh = data.game && stamped(data.game)
    if (!fresh) return
    client.setQueryData<Game>(gameKey(id), (old) => {
      if (!old || old.version > fresh.version) return old
      // Live updates are the public version, so keep what only this person may see.
      if (old.role && old.status !== fresh.status) void client.invalidateQueries({ queryKey: gameKey(id) })
      const known = new Map(old.role ? old.players.map((p) => [p.id, p]) : [])
      return { ...fresh, role: old.role, rosters: old.rosters, players: fresh.players.map((p) => known.get(p.id) ?? p) }
    })
  })
  return { ...query, lost }
}

export function useTournament(id: string) {
  const refresh = useRefresh(id)
  const query = useQuery({ queryKey: tournamentKey(id), queryFn: () => api<Tournament>(`/tournaments/${id}`) })
  // Spread out, so a full gym of phones does not ask the server in the same instant.
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const lost = useLive('tournament', query.data ? id : undefined, () => {
    timer.current ??= setTimeout(() => {
      timer.current = undefined
      void refresh()
    }, 200 + Math.random() * 1000)
  })
  useEffect(
    () => () => {
      clearTimeout(timer.current)
      timer.current = undefined
    },
    [],
  )
  return { ...query, lost }
}

/** Loads a tournament again, with everything worked out from it. */
export function useRefresh(id: string) {
  const client = useQueryClient()
  return useCallback(
    () =>
      Promise.all([
        client.invalidateQueries({ queryKey: tournamentKey(id) }),
        client.invalidateQueries({ queryKey: ['leaders', id] }),
      ]),
    [client, id],
  )
}

/** The time left right now, refreshed often enough for a clock that shows seconds. */
export function useRemaining(clock: Clock | null | undefined, offset: number): number {
  const [, tick] = useState(0)
  const running = clock?.running_since != null
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => tick((n) => n + 1), 200)
    return () => clearInterval(t)
  }, [running])
  return clock ? remainingMs(clock, Date.now() + offset) : 0
}

export const byDay = (games: GameSummary[], day: (iso: string) => string): [string, GameSummary[]][] => {
  const days = new Map<string, GameSummary[]>()
  for (const g of games) {
    const key = g.scheduled_at ? day(g.scheduled_at) : ''
    days.set(key, [...(days.get(key) ?? []), g])
  }
  return [...days]
}
