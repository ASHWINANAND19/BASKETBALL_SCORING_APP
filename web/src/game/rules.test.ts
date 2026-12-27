import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { FIBA, type GameEvent, lastPlay, lastUndone, replay, type Roster, RuleError, type Rules } from './rules'

interface Case {
  name: string
  rules: Partial<Rules>
  roster: Roster
  events: GameEvent[]
  expect?: Record<string, unknown>
  error?: string
}

const file = new URL('../../../shared/game-cases.json', import.meta.url)
const cases: Case[] = JSON.parse(readFileSync(file, 'utf8'))

const pick = (value: unknown, path: string) =>
  path.split('.').reduce((v, key) => (v as Record<string, unknown>)[key], value)

describe('shared with the server', () => {
  it.each(cases.map((c) => [c.name, c] as const))('%s', (_, c) => {
    const run = () => replay({ ...FIBA, ...c.rules }, c.roster, c.events)
    if (c.error) {
      try {
        run()
      } catch (e) {
        expect((e as RuleError).code).toBe(c.error)
        return
      }
      throw new Error('should have been refused')
    }
    const state = run()
    for (const [path, value] of Object.entries(c.expect ?? {})) expect(pick(state, path), path).toEqual(value)
  })
})

describe('undo and redo', () => {
  const point = (id: string): GameEvent => ({ id, type: 'point', at: 0, side: 'A', value: 1 })
  const undo = (id: string, target: string): GameEvent => ({ id, type: 'void', at: 0, target })

  it('steps back one play at a time, skipping the clock', () => {
    const events = [point('1'), point('2'), { id: '3', type: 'clock_start', at: 0 } as GameEvent]
    expect(lastPlay(events)?.id).toBe('2')
    expect(lastPlay([...events, undo('4', '2')])?.id).toBe('1')
  })

  it('brings plays back in reverse order', () => {
    const events = [point('1'), point('2'), undo('3', '2'), undo('4', '1')]
    expect(lastUndone(events)?.id).toBe('1')
    expect(lastUndone([...events, { id: '5', type: 'restore', at: 0, target: '1' }])?.id).toBe('2')
  })

  it('has nothing to redo once play goes on', () => {
    expect(lastUndone([point('1'), undo('2', '1'), point('3')])).toBeUndefined()
  })
})
