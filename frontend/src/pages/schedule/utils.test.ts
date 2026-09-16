import { describe, expect, it } from 'vitest'
import type { Shift } from '../../lib/api'
import {
  choiceRank,
  daySegment,
  fillLevel,
  findGaps,
  formatDuration,
  layout,
  priorEditionsLabel,
  slotsInWindow,
  volunteerWarnings,
  workloadByApplication,
} from './utils'

// Built from local components so the expectations hold in any timezone.
const iso = (day: number, hour: number, minute = 0) =>
  new Date(2026, 7, day, hour, minute).toISOString()

const DAY = '2026-08-18'

let nextId = 1

function shift(over: Partial<Shift> & { start: string; end: string }): Shift {
  return {
    id: nextId++,
    team_id: null,
    team_name: null,
    title: '',
    capacity: 3,
    location: '',
    notes: '',
    assignments: [],
    ...over,
  }
}

function person(id: number) {
  return { id, application_id: id, first_name: `P${id}`, last_name: 'X' }
}

describe('fillLevel', () => {
  it('reads empty, partial and full from assignment count vs capacity', () => {
    const base = { start: iso(18, 9), end: iso(18, 12), capacity: 2 }
    expect(fillLevel(shift(base))).toBe('empty')
    expect(fillLevel(shift({ ...base, assignments: [person(1)] }))).toBe('partial')
    expect(fillLevel(shift({ ...base, assignments: [person(1), person(2)] }))).toBe('full')
  })

  it('treats an over-booked shift as full, not partial', () => {
    const s = shift({
      start: iso(18, 9),
      end: iso(18, 12),
      capacity: 1,
      assignments: [person(1), person(2)],
    })
    expect(fillLevel(s)).toBe('full')
  })
})

describe('findGaps', () => {
  it('reports the hole between two shifts of the same team', () => {
    const gaps = findGaps([
      shift({ start: iso(18, 14), end: iso(18, 15), team_name: 'Bar' }),
      shift({ start: iso(18, 16), end: iso(18, 17), team_name: 'Bar' }),
    ])
    expect(gaps).toHaveLength(1)
    expect(gaps[0].teamName).toBe('Bar')
    expect(gaps[0].start.getHours()).toBe(15)
    expect(gaps[0].end.getHours()).toBe(16)
  })

  it('ignores back-to-back shifts', () => {
    expect(
      findGaps([
        shift({ start: iso(18, 10), end: iso(18, 14), team_name: 'Bar' }),
        shift({ start: iso(18, 14), end: iso(18, 18), team_name: 'Bar' }),
      ]),
    ).toEqual([])
  })

  it('never reports a gap across two different teams', () => {
    expect(
      findGaps([
        shift({ start: iso(18, 10), end: iso(18, 12), team_name: 'Bar' }),
        shift({ start: iso(18, 16), end: iso(18, 18), team_name: 'Gate' }),
      ]),
    ).toEqual([])
  })

  it('does not report a gap hidden by a longer overlapping shift', () => {
    expect(
      findGaps([
        shift({ start: iso(18, 10), end: iso(18, 20), team_name: 'Bar' }),
        shift({ start: iso(18, 11), end: iso(18, 12), team_name: 'Bar' }),
        shift({ start: iso(18, 18), end: iso(18, 22), team_name: 'Bar' }),
      ]),
    ).toEqual([])
  })
})

describe('daySegment', () => {
  it('places a plain shift at its local hours', () => {
    const seg = daySegment(shift({ start: iso(18, 9, 30), end: iso(18, 13) }), DAY)
    expect(seg).toEqual({ from: 9.5, to: 13, clipped: false })
  })

  it('clips an overnight shift at midnight on its first day', () => {
    const seg = daySegment(shift({ start: iso(18, 23), end: iso(19, 3) }), DAY)
    expect(seg).toEqual({ from: 23, to: 24, clipped: true })
  })

  it('shows the tail of an overnight shift on the following day', () => {
    const seg = daySegment(shift({ start: iso(18, 23), end: iso(19, 3) }), '2026-08-19')
    expect(seg).toEqual({ from: 0, to: 3, clipped: true })
  })

  it('renders a shift ending exactly at midnight as reaching 24, not 0', () => {
    const seg = daySegment(shift({ start: iso(18, 20), end: iso(19, 0) }), DAY)
    expect(seg?.to).toBe(24)
  })

  it('returns null for a shift on another day', () => {
    expect(daySegment(shift({ start: iso(20, 9), end: iso(20, 13) }), DAY)).toBeNull()
  })
})

describe('layout', () => {
  const seg = (from: number, to: number) => ({
    shift: shift({ start: iso(18, from), end: iso(18, to) }),
    from,
    to,
    clipped: false,
  })

  it('gives a lone block the full width', () => {
    const [block] = layout([seg(9, 12)])
    expect(block).toMatchObject({ lane: 0, lanes: 1 })
  })

  it('keeps sequential blocks in the same lane at full width', () => {
    const placed = layout([seg(9, 12), seg(12, 15)])
    expect(placed.map(p => p.lane)).toEqual([0, 0])
    expect(placed.map(p => p.lanes)).toEqual([1, 1])
  })

  it('splits overlapping blocks into side-by-side lanes', () => {
    const placed = layout([seg(9, 13), seg(11, 15)])
    expect(placed.map(p => p.lane)).toEqual([0, 1])
    expect(placed.every(p => p.lanes === 2)).toBe(true)
  })

  it('widens every block in a cluster to the busiest moment', () => {
    const placed = layout([seg(9, 17), seg(10, 12), seg(10, 12)])
    expect(placed.every(p => p.lanes === 3)).toBe(true)
    expect(new Set(placed.map(p => p.lane)).size).toBe(3)
  })
})

describe('workloadByApplication', () => {
  it('counts shifts for the given day separately from the total', () => {
    const shifts = [
      shift({ start: iso(18, 9), end: iso(18, 12), assignments: [person(1), person(2)] }),
      shift({ start: iso(18, 14), end: iso(18, 18), assignments: [person(1)] }),
      shift({ start: iso(19, 9), end: iso(19, 12), assignments: [person(1)] }),
    ]
    const load = workloadByApplication(shifts, DAY)
    expect(load.get(1)).toEqual({ day: 2, total: 3 })
    expect(load.get(2)).toEqual({ day: 1, total: 1 })
  })
})

describe('choiceRank', () => {
  it('turns the position in the ordered choices into a 1-based rank', () => {
    const candidate = { application_id: 1, first_name: 'A', last_name: 'B', team_ids: [7, 9, 4] }
    expect(choiceRank(candidate, 7)).toBe(1)
    expect(choiceRank(candidate, 4)).toBe(3)
    expect(choiceRank(candidate, 99)).toBeNull()
    expect(choiceRank(candidate, null)).toBeNull()
  })
})

describe('priorEditionsLabel', () => {
  it('stays silent for first-timers and caps the badge at five', () => {
    expect(priorEditionsLabel(0)).toBeNull()
    expect(priorEditionsLabel(1)).toBe('x1')
    expect(priorEditionsLabel(2)).toBe('x2')
    expect(priorEditionsLabel(4)).toBe('x4')
    expect(priorEditionsLabel(5)).toBe('x5+')
    expect(priorEditionsLabel(12)).toBe('x5+')
  })
})

describe('volunteerWarnings', () => {
  it('flags a long day and an unpicked team', () => {
    const target = shift({ start: iso(18, 14), end: iso(18, 22), team_id: 3, assignments: [person(1)] })
    const shifts = [
      shift({ start: iso(18, 8), end: iso(18, 13), assignments: [person(1)] }),
      target,
    ]
    expect(volunteerWarnings(shifts, 1, target, null)).toEqual([
      '13h assigned this day',
      "didn't pick this team",
    ])
  })

  it('says nothing for a single short shift on a chosen team', () => {
    const target = shift({ start: iso(18, 10), end: iso(18, 16), team_id: 3, assignments: [person(1)] })
    expect(volunteerWarnings([target], 1, target, 1)).toEqual([])
  })
})

describe('slotsInWindow', () => {
  const starts = (slots: { start: string }[]) => slots.map(s => s.start)

  it('splits an even window into back-to-back slots', () => {
    expect(starts(slotsInWindow('09:00', '13:00', 60))).toEqual(['09:00', '10:00', '11:00', '12:00'])
  })

  it('lets the last slot absorb an uneven remainder', () => {
    const slots = slotsInWindow('16:00', '19:15', 60)
    expect(starts(slots)).toEqual(['16:00', '17:00', '18:00'])
    expect(slots[2]).toMatchObject({ end: '19:15', minutes: 75 })
  })

  it('runs past midnight and flags the next morning', () => {
    const slots = slotsInWindow('12:00', '00:00', 120)
    expect(starts(slots)).toEqual(['12:00', '14:00', '16:00', '18:00', '20:00', '22:00'])
    expect(slots.map(s => s.dayOffset)).toEqual([0, 0, 0, 0, 0, 0])
    expect(slots[5].end).toBe('00:00')
  })

  it('marks the slots that start after midnight', () => {
    const slots = slotsInWindow('22:00', '06:00', 120)
    expect(starts(slots)).toEqual(['22:00', '00:00', '02:00', '04:00'])
    expect(slots.map(s => s.dayOffset)).toEqual([0, 1, 1, 1])
  })

  it('keeps one shift when not splitting', () => {
    expect(slotsInWindow('09:00', '13:00', 0)).toEqual([
      { start: '09:00', end: '13:00', dayOffset: 0, minutes: 240 },
    ])
  })

  it('keeps one shift when the slot is longer than the window', () => {
    expect(slotsInWindow('09:00', '13:00', 360)).toHaveLength(1)
  })

  it('treats an end equal to the start as a full day', () => {
    expect(slotsInWindow('12:00', '12:00', 360)).toHaveLength(4)
  })
})

describe('formatDuration', () => {
  it('reads like people write shift lengths', () => {
    expect([60, 90, 45, 120, 75].map(formatDuration)).toEqual(['1h', '1h30', '45min', '2h', '1h15'])
  })
})
