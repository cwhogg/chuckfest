import { emailLayout, escapeHtml } from './layout'
import { rangeLabel, shortDate } from '@/lib/dates'

/** `push` is the same message as a notification on a phone: its title, one line, and the page a tap opens. */
export type Message = { subject: string; html: string; text: string; sms: string; push?: { title: string; body: string; path: string } }

/** The page a button's link lands on. Links in emails sign the member in first and carry the page as `next`. */
function landingPath(url: string): string {
  try {
    const next = new URL(url).searchParams.get('next')
    return next && next.startsWith('/') && !next.startsWith('//') ? next : '/'
  } catch {
    return '/'
  }
}

const pacific = (d: Date) =>
  d.toLocaleString('en-US', {
    timeZone: 'America/Los_Angeles',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })

function build(heading: string, paragraphs: string[], cta: { label: string; url: string }, sms: string): Message {
  return {
    subject: heading,
    html: emailLayout({ heading, body: paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join(''), cta }),
    text: `${paragraphs.join('\n\n')}\n\n${cta.label}: ${cta.url}`,
    sms: `Chuckfest: ${sms} ${cta.url}`,
    push: { title: heading, body: paragraphs[0] ?? '', path: landingPath(cta.url) },
  }
}

/**
 * A copy of a message for an admin who asked for one: the same email, with a line under it
 * saying who the real one went to. Built with the admin's own link, never another member's.
 */
export function adminCopy(msg: Message, note: string): Message {
  const block = `<div style="max-width:520px;margin:0 auto;padding:0 24px 32px;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif"><p style="font-size:13px;line-height:1.5;color:#7a7067;border-top:1px solid #e8dcc8;padding-top:12px;margin:0">${escapeHtml(note)}</p></div>`
  return { ...msg, html: msg.html.includes('</body>') ? msg.html.replace('</body>', `${block}</body>`) : msg.html + block, text: `${msg.text}\n\n${note}` }
}

/** Sent to the NEW address when a member changes their email. */
export function emailChange(url: string): Message {
  return build(
    'Confirm your new email for Chuckfest',
    ['Someone, hopefully you, asked to use this address for Chuckfest. Open the link within 24 hours to confirm. If it was not you, ignore this email and nothing changes.'],
    { label: 'Confirm this address', url },
    'confirm your new email:',
  )
}

export type PollKind = 'dates' | 'sites' | 'attendance'

const POLL_COPY: Record<PollKind, { ask: string; cta: string }> = {
  dates: { ask: 'mark which summer dates work for you', cta: 'Mark your dates' },
  sites: { ask: 'vote on where we go', cta: 'Vote on sites' },
  attendance: { ask: "tell us if you're in", cta: "I'm in / I'm out" },
}

/** "Thu Dec 31" for a stored YYYY-MM-DD deadline; anything else is passed through. */
const day = (deadline: string) => (/^\d{4}-\d{2}-\d{2}$/.test(deadline) ? shortDate(deadline) : deadline)

/**
 * The invitation to a poll. For dates it is the first thing most members hear about the year's
 * trip, so it asks for their "status" and its button opens the landing page (signed in), where
 * one more button takes them to Home. Send it with a link to /hello.
 */
export function pollInvite(kind: PollKind, year: number, deadline: string | null, url: string, opts: { replacesEarlier?: boolean } = {}): Message {
  if (kind === 'dates') {
    const message = build(
      `Chuckfest ${year}: Update your status!`,
      [`It's time to pick a date for Chuckfest ${year}. If you think you might be able to go, please mark your availability! It takes about 30 seconds.`],
      { label: 'Update Status', url },
      `time to pick a date for Chuckfest ${year}. If you might be able to go, mark your availability. One tap:`,
    )
    // Sent again soon after an earlier invitation: the subject says which of the two to open.
    return opts.replacesEarlier ? { ...message, subject: `Use this one: ${message.subject}` } : message
  }
  const c = POLL_COPY[kind]
  const by = deadline ? ` by ${day(deadline)}` : ''
  return build(
    `Chuckfest ${year}: ${c.ask}`,
    [`It's time to ${c.ask}${by}. It takes about a minute.`],
    { label: c.cta, url },
    `time to ${c.ask}${by}. One tap:`,
  )
}

/**
 * A short ask for members who have entered nothing at all for this year's trip: just say whether
 * you're going. The button signs them in and opens Home, where "Are you going?" is the first thing.
 */
export function goingAsk(year: number, datePollDeadline: string | null, url: string): Message {
  const closes = datePollDeadline ? ` The date poll closes ${day(datePollDeadline)}.` : ''
  return build(
    `Chuckfest ${year}: Please tell us if you are going!`,
    [
      `We're picking dates for Chuckfest ${year} and we haven't heard from you yet.`,
      'One tap is all we need to start: Yes, Maybe or No. "Maybe" is a perfectly good answer!',
      `If you have 30 more seconds, mark a date that works or does not work for you too.${closes}`,
    ],
    { label: "Tell us if you're going", url },
    `we haven't heard from you about ${year}. Are you going? Yes, Maybe or No. One tap:`,
  )
}

/**
 * For members who answered the date poll but never said whether they're going. Deliberately
 * cheeky: these are friends who did the long part and skipped the one-tap part.
 */
export function goingChase(year: number, url: string): Message {
  return build(
    `Chuckfest ${year}: you picked dates, but are you coming?`,
    [
      "You told us which dates work for you. Thank you. Then you left without answering the bigger question: are you going?",
      "It's three buttons: Yes, Maybe or No. You already did the hard part, so skipping the easy part is a bold choice.",
      "We'd assume nobody rates dates for a trip they plan to miss, but we've met you. One tap and we'll stop asking.",
    ],
    { label: "Fine, I'll answer", url },
    `you picked dates for ${year} but never said if you're going. Yes, Maybe or No. One tap:`,
  )
}

/**
 * For members who have picked dates: the next thing is where to go. Points at the Sites page,
 * where they can vote for sites, vote against one with a reason, or suggest a new one.
 */
export function sitesAsk(year: number, maxVotes: number, url: string): Message {
  return build(
    `Chuckfest ${year}: Help pick where we go`,
    [
      'Thanks for picking dates. Next question: where should we go?',
      `Have a look at the sites and vote for the ones you like. You get up to ${maxVotes} votes and can change them any time.`,
      'Not keen on a site? You can now vote against it, with a note saying why. And if a great spot is missing, use "Suggest a hike" at the top of the Sites page to add it.',
    ],
    { label: 'Look at the sites', url },
    `thanks for picking dates for ${year}. Now help pick where we go: vote on sites, or suggest one.`,
  )
}

const utcDay = (iso: string) => new Date(`${iso}T12:00:00Z`)
const longDate = (iso: string, opts: Intl.DateTimeFormatOptions) => utcDay(iso).toLocaleDateString('en-US', { timeZone: 'UTC', ...opts })

/** "June 16–20" or "June 30 – July 4": a trip window with the month written out, for a headline. */
export function longRange({ startDate, endDate }: { startDate: string; endDate: string }): string {
  const [from, to] = [longDate(startDate, { month: 'long', day: 'numeric' }), longDate(endDate, { month: 'long', day: 'numeric' })]
  if (startDate === endDate) return from
  return startDate.slice(0, 7) === endDate.slice(0, 7) ? `${from}–${Number(endDate.slice(8))}` : `${from} – ${to}`
}

/** What a member answered for one window, as a line addressed to them. No answer is the one that needs doing. */
const MY_ANSWER = {
  yes: "You said Yes to these dates, so you're set. If that has changed, change your answer now.",
  maybe: 'You said Maybe to these dates. If you can make that a Yes or a No, now is the time.',
  no: "You said these dates don't work for you. If that has changed, change your answer now.",
  none: "You haven't answered for these dates yet. It takes one tap: Yes, Maybe or No.",
} as const

/**
 * To everyone, near the end of the date poll: the window the admins are leaning towards, and that
 * this is the last chance to vote. Each member's copy says what they answered for that window.
 * `deadline` is the day the poll closes, or null when there is none (or it has passed).
 */
export function tentativeDates(opts: {
  year: number
  dates: { startDate: string; endDate: string }
  deadline: string | null
  mine: 'yes' | 'maybe' | 'no' | null
  url: string
}): Message {
  const range = longRange(opts.dates)
  const weekdays = { weekday: 'long', month: 'long', day: 'numeric' } as const
  const closes = opts.deadline ? `The date poll closes ${day(opts.deadline)}, and then we lock the dates.` : 'After this we lock the dates.'
  const message = build(
    `Tentative dates: ${range}`,
    [
      `The tentative dates for Chuckfest ${opts.year} are ${longDate(opts.dates.startDate, weekdays)} to ${longDate(opts.dates.endDate, weekdays)}.`,
      `This is the last chance to vote. ${closes}`,
      MY_ANSWER[opts.mine ?? 'none'],
    ],
    { label: 'Vote on the dates', url: opts.url },
    `tentative dates for Chuckfest ${opts.year} are ${range}. Last chance to vote${opts.deadline ? `: the poll closes ${day(opts.deadline)}` : ''}. One tap:`,
  )
  return {
    ...message,
    subject: `Chuckfest ${opts.year}: Tentative dates are ${range}. Last chance to vote!`,
    push: { ...message.push!, body: opts.deadline ? `Last chance to vote: the date poll closes ${day(opts.deadline)}.` : 'Last chance to vote before we lock the dates.' },
  }
}

/** "the week of June 16": how people say a trip window out loud. */
export const weekOf = (window: { startDate: string }) => `the week of ${longDate(window.startDate, { month: 'long', day: 'numeric' })}`

/**
 * To one member who said No to a window most of the others can do: a sincere thank-you for
 * answering, and one question, whether that No is final. `core` is how many members have answered
 * the poll, the group the week is being chosen among. `alsoAsking` names another member being
 * asked the same thing about a different week, so each knows the other has been asked.
 */
export function firmNoAsk(opts: {
  year: number
  dates: { startDate: string; endDate: string }
  core: number
  alsoAsking: { name: string; dates: { startDate: string; endDate: string } } | null
  url: string
}): Message {
  const week = weekOf(opts.dates)
  const weekdays = { weekday: 'long', month: 'long', day: 'numeric' } as const
  const also = opts.alsoAsking ? ` We're also asking ${opts.alsoAsking.name} whether ${weekOf(opts.alsoAsking.dates)} could work.` : ''
  const question = `Is ${week} absolutely a no for you?`
  const message = build(
    `Is ${week} absolutely a no?`,
    [
      'Thank you for answering the date poll and putting in your times. We mean it: that is what lets us pick a week at all.',
      `One question. You said No to ${longDate(opts.dates.startDate, weekdays)} to ${longDate(opts.dates.endDate, weekdays)}. Is that week absolutely a no, or is there any way you could make it work?`,
      `We ask because it's the week that works best for the rest of the core ${opts.core}.${also}`,
      "If it could work, change your answer to Yes or Maybe. If it's a firm no, leave it as No and add a note saying so, so we know you've seen this.",
    ],
    { label: 'Open my dates', url: opts.url },
    `${question.charAt(0).toLowerCase()}${question.slice(1)} It's the week that works best for the rest of the core ${opts.core}. One tap:`,
  )
  return {
    ...message,
    subject: `Chuckfest ${opts.year}: ${question}`,
    push: { ...message.push!, body: `It's the week that works best for the rest of the core ${opts.core}. Any way you could make it work?` },
  }
}

/**
 * To everyone: site selection is open. Says how voting works and that the votes rank the sites.
 * `dates` are the trip's dates if they are locked, or the tentative ones if those have been announced.
 */
export function sitesKickoff(opts: {
  year: number
  siteCount: number
  maxVotes: number
  deadline: string | null
  dates: { startDate: string; endDate: string; tentative: boolean } | null
  url: string
}): Message {
  const dates = opts.dates ? ` The ${opts.dates.tentative ? 'tentative dates' : 'dates'} are ${longRange(opts.dates)}.` : ''
  const votes = `${opts.maxVotes} ${opts.maxVotes === 1 ? 'vote' : 'votes'}`
  const message = build(
    `Chuckfest ${opts.year}: Time to pick where we go`,
    [
      `Site selection for Chuckfest ${opts.year} is open.${dates}`,
      `There are ${opts.siteCount} sites on the list, each scored on the group's 100-point system: scenery, experience, access and permit odds. Vote for the ones you'd most like to go to. You get up to ${votes} and can change them until voting closes${opts.deadline ? ` on ${day(opts.deadline)}` : ''}.`,
      'The votes rank the sites. We go for the one at the top, and the next ones down are the backups.',
      `Don't want a site? Vote against it, with a note saying why. Know a great spot that's missing? Use "Suggest a hike" at the top of the Sites page.`,
    ],
    { label: 'Vote on sites', url: opts.url },
    `time to pick where we go for ${opts.year}. Vote for up to ${opts.maxVotes} sites${opts.deadline ? ` by ${day(opts.deadline)}` : ''}. One tap:`,
  )
  return { ...message, push: { ...message.push!, body: `Site selection is open. Vote for up to ${opts.maxVotes} of the ${opts.siteCount} sites.` } }
}

export function pollNudge(kind: PollKind, year: number, deadline: string, url: string): Message {
  const c = POLL_COPY[kind]
  const by = day(deadline)
  return build(
    `Reminder: ${c.ask} by ${by}`,
    [`We're still missing your answer for Chuckfest ${year}. Please ${c.ask} by ${by}.`],
    { label: c.cta, url },
    `reminder to ${c.ask} by ${by}.`,
  )
}

export function permitAlarm(opts: {
  siteName: string
  opensAt: Date
  whenLabel: string
  entryPoint: string | null
  permitUrl: string | null
  slot: string | null
  planUrl: string
}): Message {
  const lines = [
    `Permits for ${opts.siteName} open ${pacific(opts.opensAt)} Pacific (in ${opts.whenLabel}).`,
    opts.entryPoint ? `Entry point to select: ${opts.entryPoint}.` : '',
    opts.slot ? `Your slot: ${opts.slot}.` : 'Check the permit-day plan for who is trying which combination.',
    opts.permitUrl ? `Booking page: ${opts.permitUrl}` : '',
  ].filter(Boolean)
  return build(
    `Permit alarm: ${opts.siteName} opens in ${opts.whenLabel}`,
    lines,
    { label: 'Open the permit plan', url: opts.planUrl },
    `${opts.siteName} permits open ${pacific(opts.opensAt)} PT (${opts.whenLabel}).${opts.slot ? ` Your slot: ${opts.slot}.` : ''}`,
  )
}

export function lotteryReminder(name: string, closesOn: string, url: string): Message {
  return build(
    `Lottery closing ${closesOn}: ${name}`,
    [`The ${name} lottery closes ${closesOn}. Make sure our entries are in and logged.`],
    { label: 'Open the lottery tracker', url },
    `${name} lottery closes ${closesOn}.`,
  )
}

export function decisionLocked(kind: 'dates' | 'site' | 'permit', year: number, detail: string, url: string): Message {
  const what = { dates: 'Dates are set', site: "We've picked a site", permit: 'Permit secured' }[kind]
  return build(`Chuckfest ${year}: ${what}`, [`${what}: ${detail}.`], { label: 'See the trip', url }, `${what}: ${detail}.`)
}

export function preTripBriefing(year: number, siteName: string, dates: { startDate: string; endDate: string }, url: string): Message {
  return build(
    `Chuckfest ${year} is one week out`,
    [`${siteName}, ${rangeLabel(dates)}. Check the logistics page for the trailhead, rides and gear list.`],
    { label: 'Trip logistics', url },
    `one week to go! ${siteName}, ${rangeLabel(dates)}. Logistics, rides and gear:`,
  )
}

export function emergencyTripPlan(opts: {
  memberName: string
  contactName: string | null
  siteName: string
  area: string | null
  dates: { startDate: string; endDate: string }
  trailhead: string | null
  groupNames: string[]
}): Omit<Message, 'sms'> {
  const lines = [
    `${opts.memberName} listed you as their emergency contact for a backpacking trip.`,
    `Where: ${opts.siteName}${opts.area ? `, ${opts.area}` : ''}${opts.trailhead ? ` (trailhead: ${opts.trailhead})` : ''}.`,
    `When: ${rangeLabel(opts.dates)}. Expect them back by the evening of the last day.`,
    `Group: ${opts.groupNames.join(', ')}.`,
    'If you have not heard from them by the morning after the last day, contact the county sheriff for the area and share these details.',
  ]
  return {
    subject: `Trip plan: ${opts.memberName} at ${opts.siteName}`,
    html: emailLayout({ heading: 'Backpacking trip plan', body: lines.map((l) => `<p>${escapeHtml(l)}</p>`).join('') }),
    text: lines.join('\n\n'),
  }
}
