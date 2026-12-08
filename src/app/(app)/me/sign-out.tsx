'use client'

import { authClient } from '@/lib/auth-client'
import { Button } from '@/components/ui'

export function SignOutButton() {
  return (
    <Button
      variant="secondary"
      onClick={async () => {
        try {
          await authClient.signOut()
        } catch {
          // Fall through: a full page load below shows whether the sign-out took.
        }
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
