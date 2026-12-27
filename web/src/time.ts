/** Dates and times. Schedules are always shown in the tournament's own time zone. */

export const myZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'

export const zones = (): string[] => {
  const all = Intl.supportedValuesOf?.('timeZone') ?? []
  return [...new Set([myZone(), 'UTC', ...all])]
}

export const timeOf = (iso: string, zone: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', timeZone: zone })

export const dayOf = (iso: string, zone: string) =>
  new Date(iso).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone: zone })

/** "2027-01-10T09:30", for a date and time field, in the tournament's zone. */
export function localInput(iso: string, zone: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date(iso))
      .map((p) => [p.type, p.value]),
  )
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`
}

/** A plain date such as "2027-01-10", which has no time zone. */
const plain = (d: string, options: Intl.DateTimeFormatOptions) =>
  new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { ...options, timeZone: 'UTC' })

export function dateRange(from: string | null, to: string | null): string {
  if (!from) return ''
  const long: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' }
  if (!to || to === from) return plain(from, long)
  const short: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long' }
  return `${plain(from, short)} to ${plain(to, short)}`
}

export function clockText(ms: number): string {
  const s = Math.ceil(ms / 1000)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
