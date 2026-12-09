import { describe, expect, it } from 'vitest'
import { MAX_BLACKOUT_DAYS, checkBlackout, daysInRange, inYear, parseBlackouts } from '@/lib/blackouts'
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

it('understands dates typed the way people write them, using the trip year when none is given', () => {
  const text = [
    "July 10-20 Mom's 80th birthday family vacation",
    'Jul 3 – Jul 5, holiday',
    'June 25',
    '8/15',
    '7/10 - 7/12 wedding',
    'Sept 4th to Sept 6th, 2028 next year',
    'August 30 - September 2',
    'Sat July 4, 2026',
  ].join('\n')
  expect(parseBlackouts(text, 2027)).toEqual([
    { startDate: '2027-07-10', endDate: '2027-07-20', note: "Mom's 80th birthday family vacation" },
    { startDate: '2027-07-03', endDate: '2027-07-05', note: 'holiday' },
    { startDate: '2027-06-25', endDate: '2027-06-25', note: null },
    { startDate: '2027-08-15', endDate: '2027-08-15', note: null },
    { startDate: '2027-07-10', endDate: '2027-07-12', note: 'wedding' },
    { startDate: '2028-09-04', endDate: '2028-09-06', note: 'next year' },
    { startDate: '2027-08-30', endDate: '2027-09-02', note: null },
    { startDate: '2026-07-04', endDate: '2026-07-04', note: 'Sat' },
  ])
  // Without a trip year, a date with no year is not guessed at.
  expect(parseBlackouts('July 10-20 vacation')).toEqual([])
  // Ordinary words and numbers in a note are not read as dates.
  expect(parseBlackouts('2027-07-10 may be 3 of us, 50/50', 2027)).toEqual([{ startDate: '2027-07-10', endDate: '2027-07-10', note: 'may be 3 of us, 50/50' }])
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

describe('dates that repeat every year', () => {
  const rows = [
    { startDate: '2027-06-25', endDate: '2027-06-25', note: "Brett: kid's birthday", yearly: true },
    { startDate: '2027-07-10', endDate: '2027-07-20', note: "Mom's 80th", yearly: false },
    { startDate: '2024-02-29', endDate: '2024-02-29', note: 'Leap day birthday', yearly: true },
    { startDate: '2027-12-30', endDate: '2028-01-02', note: 'New Year', yearly: true },
  ]

  it('moves a yearly date to the year asked for and keeps a one-off date in its own year', () => {
    expect(inYear(rows, 2027).map((r) => [r.startDate, r.endDate])).toEqual([
      ['2027-02-28', '2027-02-28'],
      ['2027-06-25', '2027-06-25'],
      ['2027-07-10', '2027-07-20'],
      ['2027-12-30', '2028-01-02'],
    ])
    expect(inYear(rows, 2028).map((r) => [r.startDate, r.endDate])).toEqual([
      ['2028-02-29', '2028-02-29'],
      ['2028-06-25', '2028-06-25'],
      ['2028-12-30', '2029-01-02'],
    ])
  })

  it('leaves the stored rows untouched', () => {
    inYear(rows, 2030)
    expect(rows[0].startDate).toBe('2027-06-25')
  })
})
