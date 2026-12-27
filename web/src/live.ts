import { useEffect, useRef, useState } from 'react'

const socketBase = () => {
  // Set only when the website's host cannot pass WebSockets on to the API.
  const direct = import.meta.env.VITE_WS_URL as string | undefined
  return direct?.replace(/\/$/, '') ?? `${location.origin.replace(/^http/, 'ws')}/api`
}

/**
 * Listens for changes. Reconnects by itself, and at once when the phone wakes or is back online.
 * Returns when we last heard from the server if the connection has been down for a while, else null.
 */
export function useLive(kind: 'game' | 'tournament', id: string | undefined, onMessage: (data: any) => void): number | null {
  const [lost, setLost] = useState<number | null>(null)
  const handler = useRef(onMessage)
  useEffect(() => {
    handler.current = onMessage
  })

  useEffect(() => {
    if (!id) return
    let socket: WebSocket | null = null
    let retry: ReturnType<typeof setTimeout> | undefined
    let tries = 0
    let heard = 0
    let closed = false
    let warn: ReturnType<typeof setTimeout> | undefined

    const connect = () => {
      clearTimeout(retry)
      if (closed) return
      socket?.close()
      const ws = new WebSocket(`${socketBase()}/ws/${kind}/${id}`)
      socket = ws
      ws.onmessage = (e) => {
        heard = Date.now()
        tries = 0
        clearTimeout(warn)
        warn = undefined
        setLost(null)
        const data = JSON.parse(e.data)
        if (data.type !== 'pong') handler.current(data)
      }
      ws.onclose = (e) => {
        // 4404: the page is not public. Trying again will not help.
        if (closed || socket !== ws || e.code === 4404) return
        // Short gaps are normal on a phone and not worth a message.
        warn ??= setTimeout(() => setLost(heard || Date.now()), 3000)
        retry = setTimeout(connect, Math.min(15_000, 500 * 2 ** tries++) * (0.7 + Math.random() * 0.6))
      }
    }
    const wake = () => {
      if (document.visibilityState === 'visible' && (socket?.readyState !== WebSocket.OPEN || Date.now() - heard > 40_000))
        connect()
    }
    const beat = setInterval(() => {
      if (socket?.readyState !== WebSocket.OPEN) return
      if (Date.now() - heard > 60_000) connect()
      else socket.send('ping')
    }, 25_000)

    connect()
    addEventListener('online', wake)
    document.addEventListener('visibilitychange', wake)
    return () => {
      closed = true
      clearTimeout(retry)
      clearTimeout(warn)
      clearInterval(beat)
      removeEventListener('online', wake)
      document.removeEventListener('visibilitychange', wake)
      socket?.close()
      setLost(null)
    }
  }, [kind, id])

  return lost
}
