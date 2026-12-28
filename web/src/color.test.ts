import { expect, test } from 'vitest'
import { addressFrom, contrastWithWhite, LEAGUE_COLORS, readable } from './color'

test('contrast follows WCAG, as on the server', () => {
  expect(contrastWithWhite('#000000')).toBeCloseTo(21)
  expect(contrastWithWhite('#ffffff')).toBeCloseTo(1)
  expect(contrastWithWhite('#767676')).toBeCloseTo(4.54, 1)
  expect(readable('#8ec8f7')).toBe(false)
})

test('every colour on offer is readable', () => {
  for (const [hex] of LEAGUE_COLORS) expect(readable(hex), hex).toBe(true)
})

test('a web address is made from the name', () => {
  expect(addressFrom('  Harbour League 3x3!')).toBe('harbour-league-3x3')
  expect(addressFrom('Écoles & Clubs')).toBe('ecoles-clubs')
  expect(addressFrom('ಬೆಂಗಳೂರು')).toBe('')
  expect(addressFrom(`${'a'.repeat(39)} b`)).toBe('a'.repeat(39))
})
