import { describe, expect, it } from 'vitest'
import { altitudeMultiplier, difficulty, tierFor } from '@/lib/shenandoah'

describe('Shenandoah difficulty', () => {
  // The seven hike-ins from the group's "Chuckfest log" sheet: miles, gain, camp elevation, score.
  it.each([
    [2020, 3.6, 583, 6150, 65, 'Easy'],
    [2021, 3.9, 2161, 9600, 153, 'Moderate'],
    [2022, 5.4, 1323, 9442, 140, 'Moderate'],
    [2023, 4.7, 1673, 7785, 125, 'Moderate'],
    [2024, 5.8, 1247, 11102, 151, 'Moderate'],
    [2025, 4.4, 1576, 9480, 138, 'Moderate'],
    [2026, 6.2, 1940, 9900, 185, 'Hard'],
  ])('matches the sheet for the %i hike in', (_year, miles, gain, elev, score, label) => {
    const d = difficulty(miles, gain, elev)!
    expect(d.score).toBe(score)
    expect(d.label).toBe(label)
    expect(d.adjusted).toBe(true)
  })

  // The sheet's day hikes do not all use the same elevation; these are the ones that reproduce it.
  it.each([
    ["Dick's Peak", 10, 2860, null, 239, 'Yeah, right!'],
    ['Mt. Langley', 8, 3026, 14032, 308, 'Yeah, right!'],
    ['Return Lake loop', 11.8, 3175, 9480, 321, 'Yeah, right!'],
    ['Ragged Peak', 1.1, 975, 9900, 55, 'Easy'],
    ['Mt. Conness', 7.2, 2909, null, 205, 'Hard'],
  ])('matches the sheet for %s', (_name, miles, gain, elev, score, label) => {
    const d = difficulty(miles, gain, elev)!
    expect(d.score).toBe(score)
    expect(d.label).toBe(label)
    expect(d.adjusted).toBe(elev != null)
  })

  it('adds 10% at 8,000 ft and 5% more per 1,000 ft above', () => {
    expect(altitudeMultiplier(7999)).toBe(1)
    expect(altitudeMultiplier(8000)).toBeCloseTo(1.1)
    expect(altitudeMultiplier(9000)).toBeCloseTo(1.15)
    expect(altitudeMultiplier(10000)).toBeCloseTo(1.2)
    expect(altitudeMultiplier(11000)).toBeCloseTo(1.25)
    expect(altitudeMultiplier(14000)).toBeCloseTo(1.4)
    expect(altitudeMultiplier(null)).toBe(1)
  })

  it('puts scores in the right tier at each boundary', () => {
    expect(tierFor(0).label).toBe('Easy')
    expect(tierFor(99).label).toBe('Easy')
    expect(tierFor(100).label).toBe('Moderate')
    expect(tierFor(175).label).toBe('Moderate')
    expect(tierFor(176).label).toBe('Hard')
    expect(tierFor(224).label).toBe('Hard')
    expect(tierFor(225).label).toBe('Yeah, right!')
  })

  it('gives no score without both miles and gain', () => {
    expect(difficulty(null, 1000, 9000)).toBeNull()
    expect(difficulty(4, null, 9000)).toBeNull()
    expect(difficulty(0, 1000)).toBeNull()
  })
})
