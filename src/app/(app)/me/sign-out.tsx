'use client'

import { authClient } from '@/lib/auth-client'
import { Button } from '@/components/ui'
import { forgetSavedPage } from '@/components/trail-map/offline'
import { turnOffPush } from '@/lib/push-client'
import { removePush } from './push-actions'

export function SignOutButton() {
  return (
    <Button
      variant="secondary"
      onClick={async () => {
        // Notifications stop with the sign-in: the next person to use this device must not get them.
        // Done first, while still signed in, so the server can be told.
        await Promise.race([turnOffPush(removePush), new Promise((resolve) => setTimeout(resolve, 4000))])
        try {
          await authClient.signOut()
        } catch {
          // Fall through: a full page load below shows whether the sign-out took.
        }
        // The saved trip map stays on the phone: it must still open on the trail (see forgetSavedPage).
        await forgetSavedPage().catch(() => {})
        // A full page load on purpose: it clears everything from the signed-in session, and if the
        // site's address has changed since this page opened it lands on the right one.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign('/login')
      }}
    >
      Sign out
    </Button>
  )
}
