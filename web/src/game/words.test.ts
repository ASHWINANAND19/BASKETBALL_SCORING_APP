import { describe, expect, it } from 'vitest'
import type { Game } from '../api'
import { FIBA, type GameEvent } from './rules'
import { feedOf, foulText } from './words'

const e = (id: string, rest: Partial<GameEvent>) => ({ id, at: 0, ...rest }) as GameEvent

describe('feedOf', () => {
  it('leaves out undone plays and clock events, and keeps the running score', () => {
    const g = {
      events: [
        e('1', { type: 'point', side: 'A', value: 2 }),
        e('2', { type: 'clock_start' }),
        e('3', { type: 'point', side: 'B', value: 1 }),
        e('4', { type: 'void', target: '1' }),
        e('5', { type: 'foul', side: 'A', kind: 'personal' }),
        e('6', { type: 'point', side: 'B', value: 1, free: true }),
      ],
    } as Game
    expect(feedOf(g).map((l) => [l.event.id, l.score])).toEqual([
      ['6', '0–2'],
      ['5', null],
      ['3', '0–1'],
    ])
  })
})

describe('foulText', () => {
  it('says what the next foul costs', () => {
    expect([0, 1, 5, 6, 8, 9].map((n) => foulText({ rules: FIBA }, n))).toEqual([
      '0 team fouls',
      '1 team foul',
      '5 team fouls',
      'Next foul: 2 shots',
      'Next foul: 2 shots',
      'Next foul: 2 shots and ball',
    ])
  })
})
