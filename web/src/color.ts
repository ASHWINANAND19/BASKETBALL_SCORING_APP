/** A league's colour carries white text, so it has to be dark enough to read on. */
export function contrastWithWhite(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05)
}
export const readable = (hex: string) => contrastWithWhite(hex) >= 4.5

export const LEAGUE_COLORS: [string, string][] = [
  ['#0e6b4f', 'Green'],
  ['#1b2fa0', 'Blue'],
  ['#a81e0d', 'Red'],
  ['#6a2c91', 'Purple'],
  ['#8a4b00', 'Bronze'],
  ['#0b6177', 'Teal'],
  ['#9c1c5b', 'Berry'],
  ['#14122e', 'Ink'],
]

/** "Harbour League 3x3!" becomes "harbour-league-3x3". */
export const addressFrom = (name: string) =>
  name
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40)
    .replace(/-$/, '')
