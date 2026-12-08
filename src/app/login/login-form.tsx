'use client'

import { useState } from 'react'
import { authClient } from '@/lib/auth-client'
import { Button, cn, inputClass } from '@/components/ui'

export function LoginForm({ next }: { next: string }) {
  const [email, setEmail] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setState('sending')
    const { error } = await authClient.signIn.magicLink({
      email: email.trim().toLowerCase(),
      callbackURL: next,
      errorCallbackURL: '/login?error=expired',
    })
    // Don't reveal whether an email is on the roster.
    setState(error && error.status !== 400 && error.status !== 404 ? 'error' : 'sent')
  }

  if (state === 'sent') {
    return (
      <div className="mt-5 rounded-xl border-2 border-pine/30 bg-pine-soft p-5">
        <p className="text-xl font-semibold text-pine">Check your email</p>
        <p className="mt-1 text-[15px] text-ink/80">
          If {email} is on the Chuckfest roster, a sign-in link is on its way. It expires in 30 minutes.
        </p>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="mt-5 space-y-3">
      <label className="block">
        <span className="mb-1.5 block text-base font-semibold text-ink">Your email</span>
        <input
          type="email"
          required
          autoComplete="email"
          inputMode="email"
          className={cn(inputClass, 'h-14 rounded-xl border-2 px-4 text-lg')}
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
        />
      </label>
      <Button type="submit" className="h-14 w-full rounded-xl bg-gold text-lg text-ink hover:bg-gold/90" disabled={state === 'sending'}>
        {state === 'sending' ? 'Sending…' : 'Email me a sign-in link'}
      </Button>
      {state === 'error' && <p className="text-sm text-ember">Something went wrong. Try again in a minute.</p>}
    </form>
  )
}
