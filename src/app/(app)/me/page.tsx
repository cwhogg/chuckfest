import { requireMember } from '@/server/session'
import { getMemberById } from '@/server/members'
import { Button, Card, Field, PageHeader, inputClass } from '@/components/ui'
import { ActionForm } from '@/components/action-form'
import { changeEmail, saveProfile } from './actions'
import { SignOutButton } from './sign-out'
import { PushCard } from '@/components/push/push-card'
import { pushKeys } from '@/server/push'

export const metadata = { title: 'Your profile' }

const SMS_ON = process.env.SMS_ENABLED === 'true'

export default async function MePage({ searchParams }: PageProps<'/me'>) {
  const { id } = await requireMember()
  const me = (await getMemberById(id))!
  const emailNote = (await searchParams).email
  const placeholderEmail = me.email.endsWith('.example')

  return (
    <div className="max-w-xl">
      <PageHeader title="Your profile" subtitle={placeholderEmail ? 'No email address yet' : me.email} />

      {emailNote === 'updated' && <p className="mb-4 rounded-lg bg-pine-soft px-3 py-2 text-sm font-semibold text-pine">Your email address is now {me.email}.</p>}
      {emailNote === 'expired' && (
        <p className="mb-4 rounded-lg bg-ember-soft px-3 py-2 text-sm text-ember">That confirmation link has expired or was already used. Enter the address again to get a new one.</p>
      )}

      <Card className="mb-5">
        <h2 className="text-base font-semibold">Email address</h2>
        <p className="text-sm text-muted">
          {placeholderEmail
            ? 'We do not have an email address for you yet, so reminders and sign-in emails cannot reach you. Add one here.'
            : 'Reminders and sign-in links go here. To change it, enter the new address; it takes effect when you open the link we send there.'}
        </p>
        <ActionForm action={changeEmail} className="mt-3 flex flex-wrap items-end gap-2" successMessage={null} resetOnSuccess>
          <div className="min-w-0 flex-1">
            <Field label={placeholderEmail ? 'Your email' : 'New email'}>
              <input name="email" type="email" required autoComplete="email" inputMode="email" placeholder="you@example.com" className={inputClass} />
            </Field>
          </div>
          <Button type="submit" variant="secondary">
            Send confirmation link
          </Button>
        </ActionForm>
      </Card>

      <PushCard publicKey={pushKeys().publicKey} />

      <ActionForm action={saveProfile} className="space-y-5">
        <Card className="space-y-3">
          <Field label="Name">
            <input name="name" required defaultValue={me.name} className={inputClass} autoComplete="name" />
          </Field>
          <Field label="Mobile number" hint={SMS_ON ? 'For text alerts and one-tap vote links.' : 'So the group can reach you on the trip.'}>
            <input name="phone" type="tel" defaultValue={me.phone ?? ''} placeholder="(555) 555-0100" className={inputClass} autoComplete="tel" />
          </Field>
          <Field label="Dietary needs" hint="Allergies or preferences for shared meals.">
            <input name="diet" defaultValue={me.diet ?? ''} placeholder="e.g. vegetarian" className={inputClass} />
          </Field>
        </Card>

        <Card className="space-y-3">
          <div>
            <h2 className="text-base font-semibold">Emergency contact</h2>
            <p className="text-sm text-muted">The day before the trip, we email them where you&apos;ll be and when you&apos;ll be back.</p>
          </div>
          <Field label="Name">
            <input name="emergencyContactName" defaultValue={me.emergencyContactName ?? ''} className={inputClass} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Phone">
              <input name="emergencyContactPhone" type="tel" defaultValue={me.emergencyContactPhone ?? ''} className={inputClass} />
            </Field>
            <Field label="Email">
              <input name="emergencyContactEmail" type="email" defaultValue={me.emergencyContactEmail ?? ''} className={inputClass} />
            </Field>
          </div>
        </Card>

        <Card className="space-y-2">
          <h2 className="text-base font-semibold">Reminders by email</h2>
          <label className="flex items-center gap-3">
            <input type="checkbox" name="notifyEmail" defaultChecked={me.notifyEmail} className="h-5 w-5 accent-pine" />
            <span>Email</span>
          </label>
          {SMS_ON && (
            <label className="flex items-center gap-3">
              <input type="checkbox" name="notifySms" defaultChecked={me.notifySms} className="h-5 w-5 accent-pine" />
              <span>Text messages</span>
            </label>
          )}
        </Card>

        <Button type="submit" className="w-full sm:w-auto">
          Save
        </Button>
      </ActionForm>

      <div className="mt-8 border-t border-line pt-5">
        <SignOutButton />
      </div>
    </div>
  )
}
