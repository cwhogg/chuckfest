import Link from 'next/link'
import { requireAdmin } from '@/server/session'
import { getActiveTrip } from '@/server/trips'
import { getActivity } from '@/server/activity'
import { Badge, Card, cn } from '@/components/ui'
import { rangeLabel } from '@/lib/dates'
import { groupByDay } from '@/lib/activity-feed'

export const metadata = { title: 'Admin · Activity' }

const PT = 'America/Los_Angeles'
const when = (d: Date) => d.toLocaleString('en-US', { timeZone: PT, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const time = (d: Date) => d.toLocaleString('en-US', { timeZone: PT, hour: 'numeric', minute: '2-digit' })
const day = (d: Date) => d.toLocaleString('en-US', { timeZone: PT, month: 'short', day: 'numeric' })

const ANSWER = {
  yes: { label: 'Yes', short: 'Y', cell: 'bg-pine text-card' },
  maybe: { label: 'Maybe', short: 'M', cell: 'bg-gold text-ink' },
  no: { label: 'No', short: 'N', cell: 'bg-ember text-card' },
} as const
/** How many entries the feed shows before "Show all". */
const RECENT = 30
const GOING = { in: ['In', 'pine'], maybe: ['Maybe', 'gold'], out: ['Out', 'ember'] } as const

export default async function AdminActivityPage({ searchParams }: PageProps<'/admin/activity'>) {
  await requireAdmin()
  const params = await searchParams
  const who = typeof params.who === 'string' ? params.who : undefined
  const includeChecks = params.checks === '1'
  const all = params.all === '1'
  const trip = await getActiveTrip()
  // The feed opens on the latest few; one person's feed, or "show all", lists more.
  const a = await getActivity(trip, { includeChecks, memberId: who, limit: who || all ? 500 : RECENT })
  const days = groupByDay(a.entries)
  const filtered = who ? a.people.find((p) => p.id === who) : undefined
  const link = (next: { who?: string; checks?: boolean; all?: boolean }) => {
    const q = new URLSearchParams()
    if (next.who) q.set('who', next.who)
    if (next.checks) q.set('checks', '1')
    if (next.all) q.set('all', '1')
    const s = q.toString()
    return `/admin/activity${s ? `?${s}` : ''}#log`
  }
  const th = 'px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-muted'

  return (
    <div className="space-y-6">
      <section aria-label="Summary" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          [`${a.counts.signedIn} of ${a.counts.members}`, 'have signed in'],
          [a.options.length ? `${a.counts.answeredAll} of ${a.counts.members}` : 'No poll yet', a.options.length ? `answered all ${a.options.length} dates${a.counts.answeredSome ? `; ${a.counts.answeredSome} part way` : ''}` : 'date options not generated'],
          [`${a.counts.voted} of ${a.counts.members}`, 'have voted for a site'],
          [`${a.counts.saidGoing} of ${a.counts.members}`, "have said if they're in"],
        ].map(([big, small]) => (
          <Card key={small} className="p-3 sm:p-4">
            <p className="font-display text-2xl font-bold text-bark">{big}</p>
            <p className="text-sm text-muted">{small}</p>
          </Card>
        ))}
      </section>

      {(a.troubles.length > 0 || a.stalled.length > 0) && !who && (
        <section aria-labelledby="look-heading">
          <h2 id="look-heading" className="mb-2 text-lg font-semibold">
            Worth a look
          </h2>
          <div className="grid gap-3 lg:grid-cols-2">
            {a.troubles.length > 0 && (
              <Card className="border-ember/40">
                <h3 className="text-base font-semibold text-ember">Something went wrong for someone</h3>
                <p className="text-sm text-muted">Errors, and messages saying an action did not work, in the last two weeks.</p>
                <ul className="mt-2 space-y-1.5 text-sm">
                  {a.troubles.map((e) => (
                    <li key={e.id}>
                      <Link href={link({ who: e.memberId ?? undefined })} className="font-semibold text-ink hover:underline">
                        {e.who}
                      </Link>{' '}
                      <span className="text-muted">{when(e.at)}:</span> {e.what}
                    </li>
                  ))}
                </ul>
              </Card>
            )}
            {a.stalled.length > 0 && (
              <Card className="border-gold">
                <h3 className="text-base font-semibold">Signed in, but has not answered</h3>
                <p className="text-sm text-muted">They got in during the date poll and left without answering a date or saying if they&apos;re going.</p>
                <ul className="mt-2 space-y-1.5 text-sm">
                  {a.stalled.map((p) => (
                    <li key={p.id}>
                      <Link href={link({ who: p.id })} className="font-semibold text-ink hover:underline">
                        {p.name}
                      </Link>
                      :{' '}
                      {p.lastPage
                        ? `last on ${p.lastPage.page}, ${when(p.lastPage.at)}`
                        : `signed in ${p.lastSignIn ? when(p.lastSignIn) : ''}${p.lastDevice ? ` on ${/^[aeiou]/i.test(p.lastDevice) ? 'an' : 'a'} ${p.lastDevice}` : ''}; pages were not being recorded yet`}
                    </li>
                  ))}
                </ul>
              </Card>
            )}
          </div>
          <p className="mt-2 text-xs text-muted">Select a name to see every page they looked at and everything they pressed.</p>
        </section>
      )}

      <section id="log" className="scroll-mt-4">
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 className="text-lg font-semibold">{filtered ? `Activity for ${filtered.name}` : 'Latest activity'}</h2>
          <p className="flex flex-wrap gap-x-4 text-sm">
            {who && (
              <Link href={link({ checks: includeChecks, all })} className="font-semibold text-lake">
                Show everyone
              </Link>
            )}
            {a.hiddenChecks > 0 && (
              <Link href={link({ who, checks: true, all })} className="font-semibold text-lake">
                Show {a.hiddenChecks} automated {a.hiddenChecks === 1 ? 'check or test' : 'checks and tests'}
              </Link>
            )}
            {includeChecks && (
              <Link href={link({ who, all })} className="font-semibold text-lake">
                Hide automated checks and tests
              </Link>
            )}
          </p>
        </div>
        <div className="relative overflow-x-auto rounded-xl border border-line bg-card">
          <table className="w-full text-sm">
            <thead className="sr-only">
              <tr>
                <th>Time</th>
                <th>Who</th>
                <th>What</th>
              </tr>
            </thead>
            {days.map((d) => (
              <tbody key={d.key} className="divide-y divide-line border-t border-line first:border-t-0">
                <tr className="bg-paper">
                  <th scope="rowgroup" colSpan={3} className="px-3 py-1.5 text-left text-xs font-semibold text-muted">
                    {d.label}
                  </th>
                </tr>
                {d.entries.map((e) => (
                  <tr key={e.id} className={cn(e.automated && 'text-muted', e.trouble && 'bg-ember-soft/50')}>
                    <td className="w-px whitespace-nowrap px-3 py-1.5 tabular-nums text-muted">{time(e.at)}</td>
                    <td className="w-px whitespace-nowrap px-3 py-1.5 font-semibold">{e.who}</td>
                    <td className={cn('px-3 py-1.5', e.trouble && 'font-semibold text-ember')}>{e.what}</td>
                  </tr>
                ))}
              </tbody>
            ))}
            {!a.entries.length && (
              <tbody>
                <tr>
                  <td colSpan={3} className="px-3 py-4 text-muted">
                    Nothing logged yet.
                  </td>
                </tr>
              </tbody>
            )}
          </table>
        </div>
        <p className="mt-2 text-xs text-muted">
          {a.totalEntries > a.entries.length && (
            <>
              Showing the latest {a.entries.length} of {a.totalEntries}.{' '}
              <Link href={link({ who, checks: includeChecks, all: true })} className="font-semibold text-lake">
                Show all
              </Link>
              .{' '}
            </>
          )}
          Newest first; times are Pacific. Every sign-in, date answer, site vote and attendance answer is recorded here, along with what admins change. Emails are on
          the Messages tab.
        </p>
      </section>

      <section>
        <h2 className="mb-2 text-lg font-semibold">Everyone</h2>
        <div className="relative overflow-x-auto rounded-xl border border-line bg-card">
          <table className="w-full min-w-[52rem] text-sm">
            <thead>
              <tr>
                <th className={th}>Name</th>
                <th className={th}>Last active</th>
                <th className={th}>Last signed in</th>
                <th className={th}>Dates</th>
                <th className={th}>Site votes</th>
                <th className={th}>Going?</th>
                <th className={th}>Emergency contact</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {a.people.map((p) => (
                <tr key={p.id}>
                  <td className="px-3 py-2">
                    <Link href={link({ who: p.id, checks: includeChecks })} className="font-semibold text-ink hover:underline">
                      {p.name}
                    </Link>
                    {p.role === 'admin' && <span className="ml-1.5 text-xs text-muted">admin</span>}
                  </td>
                  <td className="px-3 py-2">
                    {p.lastActive ? (
                      <>
                        {when(p.lastActive.at)}
                        <span className="block text-xs text-muted">{p.lastActive.what}</span>
                      </>
                    ) : (
                      <span className="text-muted">Nothing yet</span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {p.lastSignIn ? (
                      <>
                        {when(p.lastSignIn)}
                        <span className="block text-xs text-muted">
                          {[p.lastDevice, p.signIns > 1 && `${p.signIns} sign-ins`].filter(Boolean).join(' · ')}
                        </span>
                      </>
                    ) : (
                      <span className="text-muted">Never</span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {a.options.length ? (
                      <>
                        <span className={cn(p.answered >= a.options.length ? 'font-semibold text-pine' : p.answered ? 'text-ink' : 'text-muted')}>
                          {p.answered} of {a.options.length}
                        </span>
                        {p.lastAnswer && <span className="block text-xs text-muted">last on {day(p.lastAnswer)}</span>}
                      </>
                    ) : (
                      <span className="text-muted">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2">{p.votes.length ? p.votes.join(', ') : <span className="text-muted">None</span>}</td>
                  <td className="px-3 py-2">{p.going ? <Badge tone={GOING[p.going][1]}>{GOING[p.going][0]}</Badge> : <span className="text-muted">No answer</span>}</td>
                  <td className="px-3 py-2">{p.hasEmergencyContact ? 'On file' : <span className="text-ember">Missing</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-muted">Most recently active first. Select a name to see only that person&apos;s activity.</p>
      </section>

      <section>
        <h2 className="mb-2 text-lg font-semibold">Date answers</h2>
        {a.options.length ? (
          <>
            <div className="relative overflow-x-auto rounded-xl border border-line bg-card">
              <table className="w-full text-sm">
                <thead>
                  <tr>
                    <th className={th}>Name</th>
                    {a.options.map((o) => (
                      <th key={o.id} className={cn(th, 'whitespace-nowrap text-center normal-case tracking-normal')}>
                        {rangeLabel(o)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {a.people.map((p) => (
                    <tr key={p.id}>
                      <th scope="row" className="whitespace-nowrap px-3 py-1.5 text-left font-semibold">
                        {p.name}
                      </th>
                      {a.options.map((o) => {
                        const answer = p.answers[o.id]
                        return (
                          <td key={o.id} className="px-2 py-1.5 text-center">
                            {answer ? (
                              <span className={cn('inline-flex h-7 w-7 items-center justify-center rounded-md text-xs font-bold', ANSWER[answer].cell)} title={ANSWER[answer].label}>
                                {ANSWER[answer].short}
                                <span className="sr-only">: {ANSWER[answer].label}</span>
                              </span>
                            ) : (
                              <span className="text-muted" title="No answer">
                                ·<span className="sr-only">No answer</span>
                              </span>
                            )}
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t-2 border-line bg-paper text-xs">
                  <tr>
                    <th scope="row" className="px-3 py-2 text-left font-semibold">
                      Yes · maybe · no
                    </th>
                    {a.options.map((o) => (
                      <td key={o.id} className="whitespace-nowrap px-2 py-2 text-center tabular-nums">
                        <span className="font-semibold text-pine">{o.yes}</span> · {o.maybe} · {o.no}
                      </td>
                    ))}
                  </tr>
                </tfoot>
              </table>
            </div>
            <p className="mt-2 text-xs text-muted">Y is yes, M is maybe, N is no, and a dot means no answer yet. Members see who said yes or maybe, but not who said no.</p>
          </>
        ) : (
          <Card>
            <p className="text-sm text-muted">There are no date options yet. Generate them on the Dates tab.</p>
          </Card>
        )}
      </section>

      <section>
        <h2 className="mb-2 text-lg font-semibold">Site rankings</h2>
        {a.ranking.length ? (
          <ol className="divide-y divide-line rounded-xl border border-line bg-card">
            {a.ranking.map((r, i) => (
              <li key={r.siteId} className="flex items-baseline gap-3 px-3 py-2 text-sm">
                <span className="w-6 text-right font-display text-lg font-bold tabular-nums text-muted">{i + 1}</span>
                <span className="min-w-0 flex-1">
                  <Link href={`/sites/${r.siteId}`} className="font-semibold hover:underline">
                    {r.name}
                  </Link>
                  <span className="block text-xs text-muted">{r.voters.join(', ')}</span>
                </span>
                <span className="whitespace-nowrap font-semibold tabular-nums">
                  {r.voters.length} {r.voters.length === 1 ? 'vote' : 'votes'}
                </span>
              </li>
            ))}
          </ol>
        ) : (
          <Card>
            <p className="text-sm text-muted">Nobody has voted for a site yet. Members are asked to vote once the trip reaches the &quot;Pick site&quot; stage.</p>
          </Card>
        )}
      </section>
    </div>
  )
}
