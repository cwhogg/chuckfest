import { describe, expect, it } from 'vitest'
import { MAX_BLACKOUT_DAYS, checkBlackout, daysInRange, parseBlackouts } from '@/lib/blackouts'
import { longDate, monthTitle, monthWeeks, pickDay, shiftDay, shiftMonth } from '@/lib/calendar'

it('parses single days, ranges, US dates, notes and CSV', () => {
  const text = [
    'start_date,end_date,note',
    '2027-07-04',
    '2027-08-10 to 2027-08-20, Ian\'s wedding',
    '7/10/2027 - 7/12/2027',
    '2027-06-20,2027-06-18,"Reunion"',
    'nothing here',
  ].join('\n')
  expect(parseBlackouts(text)).toEqual([
    { startDate: '2027-07-04', endDate: '2027-07-04', note: null },
    { startDate: '2027-08-10', endDate: '2027-08-20', note: "Ian's wedding" },
    { startDate: '2027-07-10', endDate: '2027-07-12', note: null },
    { startDate: '2027-06-18', endDate: '2027-06-20', note: 'Reunion' },
  ])
})

describe('a blackout picked on the calendar', () => {
  it('accepts a range, a single day, and dates given in either order', () => {
    expect(checkBlackout({ startDate: '2027-07-10', endDate: '2027-07-12', note: " Ian's wedding " })).toEqual({ startDate: '2027-07-10', endDate: '2027-07-12', note: "Ian's wedding" })
    expect(checkBlackout({ startDate: '2027-07-04' })).toEqual({ startDate: '2027-07-04', endDate: '2027-07-04', note: null })
    expect(checkBlackout({ startDate: '2027-07-04', endDate: '', note: '  ' })).toEqual({ startDate: '2027-07-04', endDate: '2027-07-04', note: null })
    expect(checkBlackout({ startDate: '2027-07-12', endDate: '2027-07-10' })).toMatchObject({ startDate: '2027-07-10', endDate: '2027-07-12' })
  })

  it('refuses a missing date, a date that does not exist, and a range over three months', () => {
    expect(() => checkBlackout({ startDate: '' })).toThrow(/start date/)
    expect(() => checkBlackout({ startDate: '2027-02-30' })).toThrow(/not a real date/)
    expect(() => checkBlackout({ startDate: '2027-07-04', endDate: '7/6/2027' })).toThrow(/stop date/)
    // A wrong year on the stop date would otherwise black out the whole summer.
    expect(() => checkBlackout({ startDate: '2027-07-04', endDate: '2028-07-06' })).toThrow(/three months/)
    expect(daysInRange('2027-06-01', '2027-08-31')).toBe(MAX_BLACKOUT_DAYS)
    expect(checkBlackout({ startDate: '2027-06-01', endDate: '2027-08-31' })).toMatchObject({ endDate: '2027-08-31' })
  })

  it('counts days including both ends', () => {
    expect(daysInRange('2027-07-04', '2027-07-04')).toBe(1)
    expect(daysInRange('2027-06-29', '2027-07-03')).toBe(5)
  })
})

describe('the calendar', () => {
  it('lays a month out in weeks that start on Sunday', () => {
    const july = monthWeeks('2027-07') // July 1, 2027 is a Thursday
    expect(july[0]).toEqual([null, null, null, null, '2027-07-01', '2027-07-02', '2027-07-03'])
    expect(july.at(-1)).toEqual(['2027-07-25', '2027-07-26', '2027-07-27', '2027-07-28', '2027-07-29', '2027-07-30', '2027-07-31'])
    expect(july.every((w) => w.length === 7)).toBe(true)
    expect(monthWeeks('2028-02').flat().filter(Boolean)).toHaveLength(29) // leap year
  })

  it('moves between months and days across year ends', () => {
    expect(shiftMonth('2027-12', 1)).toBe('2028-01')
    expect(shiftMonth('2027-01', -1)).toBe('2026-12')
    expect(shiftDay('2027-12-31', 1)).toBe('2028-01-01')
    expect(shiftDay('2027-03-01', -1)).toBe('2027-02-28')
    expect(shiftDay('2027-07-04', 7)).toBe('2027-07-11')
    expect(monthTitle('2027-07')).toBe('July 2027')
    expect(longDate('2027-07-04')).toBe('Sunday, July 4, 2027')
  })

  it('first click sets the start, second the stop in either order, third starts over', () => {
    const one = pickDay({ start: '', end: '' }, '2027-07-10')
    expect(one).toEqual({ start: '2027-07-10', end: '' })
    expect(pickDay(one, '2027-07-12')).toEqual({ start: '2027-07-10', end: '2027-07-12' })
    expect(pickDay(one, '2027-07-08')).toEqual({ start: '2027-07-08', end: '2027-07-10' })
    expect(pickDay(one, '2027-07-10')).toEqual({ start: '2027-07-10', end: '2027-07-10' })
    expect(pickDay({ start: '2027-07-10', end: '2027-07-12' }, '2027-08-01')).toEqual({ start: '2027-08-01', end: '' })
  })
})
