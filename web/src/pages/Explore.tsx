import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { api, type TournamentCard } from '../api'
import { TournamentRows } from '../ui/cards'
import { Foot } from '../ui/Foot'
import { Empty, Failed, Skeleton, useTitle } from '../ui/kit'

export default function Explore() {
  const [query, setQuery] = useSearchParams()
  const q = query.get('q') ?? ''
  const [text, setText] = useState(q)
  useTitle('Explore tournaments')
  useEffect(() => {
    if (text.trim() === q) return
    const t = setTimeout(() => setQuery(text.trim() ? { q: text.trim() } : {}, { replace: true }), 300)
    return () => clearTimeout(t)
  }, [text])
  const found = useInfiniteQuery({
    queryKey: ['explore', q],
    queryFn: ({ pageParam }) =>
      api<{ items: TournamentCard[]; more: boolean }>(`/explore?q=${encodeURIComponent(q)}&page=${pageParam}`),
    initialPageParam: 1,
    getNextPageParam: (last, pages) => (last.more ? pages.length + 1 : undefined),
    placeholderData: keepPreviousData,
  })
  if (found.isError && !found.data) return <Failed error={found.error} retry={found.refetch} />
  if (!found.data) return <Skeleton />
  const items = found.data.pages.flatMap((p) => p.items)
  return (
    <>
      <div className="page">
        <div className="in">
          <div className="page-head">
            <h1>Tournaments</h1>
            <input
              type="search"
              aria-label="Search by name or place"
              placeholder="Name or place"
              style={{ maxWidth: 420 }}
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </div>
          {items.length ? (
            <TournamentRows items={items} />
          ) : (
            <Empty title={q ? 'Nothing found' : 'No public tournaments yet'}>
              <p>{q ? `No public tournament matches “${q}”.` : 'Tournaments that organizers make public are listed here.'}</p>
            </Empty>
          )}
          {found.hasNextPage && (
            <button
              type="button"
              className="btn plain"
              style={{ marginTop: 26 }}
              disabled={found.isFetchingNextPage}
              onClick={() => found.fetchNextPage()}
            >
              {found.isFetchingNextPage ? 'Loading' : 'Show more'}
            </button>
          )}
        </div>
      </div>
      <Foot />
    </>
  )
}
