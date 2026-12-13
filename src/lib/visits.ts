/** Turning raw page views and presses into something an admin can read. */

export type VisitEvent = { memberId: string; kind: 'view' | 'click' | 'problem' | 'error'; path: string; label: string | null; at: Date }

const PAGES: [RegExp, string][] = [
  [/^\/$/, 'Home'],
  [/^\/hello$/, 'the landing page'],
  [/^\/welcome$/, 'the welcome page'],
  [/^\/dates$/, 'Dates'],
  [/^\/sites$/, 'Sites'],
  [/^\/sites\/[^/]+$/, 'a site page'],
  [/^\/trip$/, 'Trip'],
  [/^\/trip\/gear$/, 'Shared gear'],
  [/^\/trip\/food$/, 'Shared food'],
  [/^\/trip\/dose$/, 'Dose'],
  [/^\/map$/, 'Map'],
  [/^\/history$/, 'History'],
  [/^\/permits$/, 'Permits'],
  [/^\/ideas$/, 'Hike ideas'],
  [/^\/me$/, 'their profile'],
  [/^\/admin\/map$/, 'the admin map'],
  [/^\/admin(\/.*)?$/, 'Admin'],
]

/** A page's name as members know it. `siteName` names a site from its id, for site pages. */
export function pageName(path: string, siteName?: (id: string) => string | undefined): string {
  const site = path.match(/^\/sites\/([^/]+)$/)
  if (site) return siteName?.(site[1]) ?? 'a site page'
  return PAGES.find(([pattern]) => pattern.test(path))?.[1] ?? path
}

const list = (items: string[]) => (items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`)

/** One event in words: what a person did, as a line in their own activity. */
export function describeEvent(e: VisitEvent, siteName?: (id: string) => string | undefined): string {
  const page = pageName(e.path, siteName)
  if (e.kind === 'view') return `Looked at ${page}`
  if (e.kind === 'click') return `Pressed "${e.label ?? 'something'}" on ${page}`
  if (e.kind === 'problem') return `Was told "${e.label ?? 'something went wrong'}" on ${page}`
  return `Hit an error on ${page}: "${e.label ?? 'unknown'}"`
}

export type Visit = { memberId: string; start: Date; end: Date; pages: string[]; presses: number; troubles: VisitEvent[] }

/**
 * Group a person's events into visits: a run of activity with no gap longer than `gapMinutes`.
 * Pages are listed once each, in the order first seen. Newest visit first.
 */
export function groupVisits(events: VisitEvent[], siteName?: (id: string) => string | undefined, gapMinutes = 30): Visit[] {
  const visits: Visit[] = []
  const open = new Map<string, Visit>()
  for (const e of [...events].sort((a, b) => a.at.getTime() - b.at.getTime())) {
    let visit = open.get(e.memberId)
    if (!visit || e.at.getTime() - visit.end.getTime() > gapMinutes * 60_000) {
      visit = { memberId: e.memberId, start: e.at, end: e.at, pages: [], presses: 0, troubles: [] }
      open.set(e.memberId, visit)
      visits.push(visit)
    }
    visit.end = e.at
    const page = pageName(e.path, siteName)
    if (!visit.pages.includes(page)) visit.pages.push(page)
    if (e.kind === 'click') visit.presses++
    if (e.kind === 'problem' || e.kind === 'error') visit.troubles.push(e)
  }
  return visits.sort((a, b) => b.end.getTime() - a.end.getTime())
}

/** "Visited the landing page, Home and Dates (7 presses, 4 minutes)". */
export function describeVisit(v: Visit): string {
  const minutes = Math.round((v.end.getTime() - v.start.getTime()) / 60_000)
  const extras = [v.presses ? `${v.presses} ${v.presses === 1 ? 'press' : 'presses'}` : 'no presses', minutes >= 1 ? `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}` : 'under a minute']
  return `Visited ${list(v.pages)} (${extras.join(', ')})`
}
