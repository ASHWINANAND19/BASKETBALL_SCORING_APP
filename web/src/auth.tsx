import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { api, post, type User } from './api'
import { Failed, Skeleton } from './ui/kit'

export const useMe = () =>
  useQuery({
    queryKey: ['me'],
    queryFn: () => api<{ user: User | null }>('/auth/me').then((r) => r.user),
    staleTime: Infinity,
  })

/** Replaces the signed-in person and drops everything loaded for the previous one. */
export function useSignIn() {
  const client = useQueryClient()
  return (user: User | null) => {
    client.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' })
    client.setQueryData(['me'], user)
  }
}

export function useSignOut() {
  const set = useSignIn()
  return async () => {
    await post('/auth/logout')
    set(null)
  }
}

/** Only ever a path on this site, so a link cannot send people elsewhere after signing in. */
export const safeNext = (next: string | null): string => (next && /^\/(?![/\\])/.test(next) ? next : '/')

export function SignedIn({ children }: { children: ReactNode }) {
  const me = useMe()
  const { pathname, search } = useLocation()
  if (me.isPending) return <Skeleton />
  if (me.isError) return <Failed error={me.error} retry={me.refetch} />
  if (!me.data) return <Navigate to={`/signin?next=${encodeURIComponent(pathname + search)}`} replace />
  return children
}
