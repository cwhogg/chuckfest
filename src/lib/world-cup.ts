/**
 * The men's World Cup is every four years from 2026. The group avoids the weekend of the
 * final, so in those years it is treated as a date to avoid.
 */
export function isWorldCupYear(year: number): boolean {
  return year >= 2026 && (year - 2026) % 4 === 0
}

export type FinalWeekend = { startDate: string; endDate: string }

/** Final weekends that have been announced. An admin can set or correct one on Admin → Dates. */
export const KNOWN_FINALS: Record<number, FinalWeekend> = {
  2026: { startDate: '2026-07-18', endDate: '2026-07-19' },
}

export const WORLD_CUP_NOTE = 'World Cup final weekend'

export const worldCupSettingKey = (year: number) => `worldCupFinal:${year}`
