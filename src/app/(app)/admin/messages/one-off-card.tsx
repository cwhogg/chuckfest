import { asc, eq } from 'drizzle-orm'
import { db } from '@/db'
import { members } from '@/db/schema'
import { Button, Card, cn, inputClass } from '@/components/ui'
import { ActionForm } from '@/components/action-form'
import { listOneOffs } from '@/server/one-off'
import { startOneOffEmail } from './actions'
import { OneOffDraft, OneOffSent } from './one-off-email'

/** One-off emails: a personal note from an admin to one member, written here, previewed, then sent. */
export async function OneOffEmails() {
  const [emails, people] = await Promise.all([listOneOffs(), db.select({ id: members.id, name: members.name }).from(members).where(eq(members.isActive, true)).orderBy(asc(members.name))])
  const nameOf = (id: string) => people.find((m) => m.id === id)?.name ?? 'Someone no longer active'
  const drafts = emails.filter((e) => !e.sentAt)
  const sent = emails.filter((e) => e.sentAt)
  const when = (iso: string) => new Date(iso).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  return (
    <Card>
      <h2 className="text-lg font-semibold">One-off emails</h2>
      <p className="text-sm text-muted">
        A personal note to one member, in your own words. Nothing goes out until you press Send and confirm. It arrives like the other emails, with a button
        that signs them in{drafts.length ? '' : '. There are no drafts right now'}.
      </p>
      {drafts.length > 0 && (
        <ul className="mt-3 space-y-5 divide-y divide-line">
          {drafts.map((e, i) => (
            <li key={e.id} className={cn(i > 0 && 'pt-5')}>
              <OneOffDraft id={e.id} to={nameOf(e.memberId)} subject={e.subject} body={e.body} path={e.path} />
            </li>
          ))}
        </ul>
      )}
      {sent.length > 0 && (
        <ul className="mt-4 space-y-2 border-t border-line pt-3">
          {sent.map((e) => (
            <li key={e.id}>
              <OneOffSent id={e.id} to={nameOf(e.memberId)} subject={e.subject} body={e.body} when={when(e.sentAt!)} />
            </li>
          ))}
        </ul>
      )}
      <ActionForm action={startOneOffEmail} className="mt-4 border-t border-line pt-3" successMessage={null} resetOnSuccess>
        <div className="flex flex-wrap items-end gap-2">
          <label className="block">
            <span className="mb-1 block text-sm font-semibold">Write a new one to</span>
            <select name="memberId" defaultValue="" required className={cn(inputClass, 'h-10 w-auto')}>
              <option value="" disabled>
                Choose a member…
              </option>
              {people.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" size="sm" variant="secondary" className="h-10">
            Start a draft
          </Button>
        </div>
      </ActionForm>
    </Card>
  )
}
