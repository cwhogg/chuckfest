import type { TripStage } from '@/db/schema'

export const STAGE_ORDER = ['kickoff', 'dates', 'site', 'permits', 'group', 'trip', 'archive'] as const satisfies readonly TripStage[]

export const STAGE_NAMES: Record<TripStage, string> = {
  kickoff: 'Kickoff',
  dates: 'Pick dates',
  site: 'Pick site',
  permits: 'Get permits',
  group: 'Confirm group',
  trip: 'Trip',
  archive: 'Archive',
}

type Guide = {
  /** What the stage means for members and for reminders, while the trip is in it. */
  now: string
  /** How the trip leaves this stage. `auto` stages move on when an admin does the named thing. */
  next: { auto: boolean; how: string; href?: string; linkLabel?: string } | null
}

/**
 * What each stage does. The stage decides two things only: what members are asked to do
 * on Home, and which reminders the scheduled job sends. Nothing is deleted by changing it.
 */
export const STAGE_GUIDE: Record<TripStage, Guide> = {
  kickoff: {
    now: 'Planning has not opened to members yet: they are not asked for anything and no reminders go out.',
    next: {
      auto: true,
      how: 'It opens by itself when you generate date options. Set the date poll deadline below and add blackout dates first.',
      href: '/admin/dates',
      linkLabel: 'Go to the Dates tab',
    },
  },
  dates: {
    now: 'Members are asked to mark which dates work. Anyone who has not answered gets a reminder 3 days and 1 day before the date poll deadline.',
    next: { auto: true, how: 'It moves on by itself when you lock the winning dates.', href: '/dates', linkLabel: 'Go to the Dates page' },
  },
  site: {
    now: 'Members are asked to vote for sites. Anyone who has not voted gets a reminder 3 days and 1 day before the site vote deadline.',
    next: {
      auto: true,
      how: 'It moves on by itself when you choose the site, which also sets the permit alarms.',
      href: '/admin/site',
      linkLabel: 'Go to the Site tab',
    },
  },
  permits: {
    now: "Members are asked to say whether they're in, with reminders before the attendance deadline. Permit alarms go to the people assigned to try.",
    next: { auto: false, how: 'Move on yourself once the permits are in hand.' },
  },
  group: {
    now: "Members are asked to say whether they're in, with reminders before the attendance deadline, and sort rides and gear on the Trip page.",
    next: { auto: false, how: 'Move on yourself in the week before you leave.' },
  },
  trip: {
    now: 'The trip is close or under way. Attendance reminders stop. The pre-trip briefing and emergency trip plans go out by date, whatever the stage.',
    next: { auto: false, how: 'Archive it after the trip to move it into History.' },
  },
  archive: { now: 'The trip is in History.', next: null },
}

/** What to tell an admin after they change the stage by hand, including anything that makes the new stage do nothing. */
export function stageChangeNote(stage: TripStage, trip: { startDate: string | null; siteId: string | null }, dateOptionCount: number): string {
  const moved = `The stage is now "${STAGE_NAMES[stage]}".`
  const caveat =
    stage === 'dates' && trip.startDate
      ? 'Dates are already locked, so members are not asked again. Unlock them on the Dates page to reopen the poll.'
      : stage === 'dates' && dateOptionCount === 0
        ? 'There are no date options yet, so members have nothing to answer. Generate them on the Dates tab.'
        : stage === 'site' && trip.siteId
          ? 'A site is already chosen, so members are not asked to vote.'
          : stage === 'site' && !trip.startDate
            ? 'Dates are not locked yet.'
            : stage === 'permits' && !trip.siteId
              ? 'No site is chosen yet, so there are no permit alarms.'
              : ''
  return [moved, STAGE_GUIDE[stage].now, caveat].filter(Boolean).join(' ')
}
