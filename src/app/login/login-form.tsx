'use client'

import { useState } from 'react'
import { authClient } from '@/lib/auth-client'
import { requestSignInLink } from '@/lib/sign-in-request'

export function LoginForm({ next }: { next: string }) {
  const [email, setEmail] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setState('sending')
    const outcome = await requestSignInLink(() =>
      authClient.signIn.magicLink({
        email: email.trim().toLowerCase(),
        callbackURL: next,
        errorCallbackURL: '/login?error=expired',
      }),
    )
    setState(outcome)
  }

  if (state === 'sent') {
    return (
      <div className="mt-7 max-w-md rounded-xl border border-card/25 bg-card/10 p-5">
        <p className="font-display text-2xl font-bold text-gold">Check your email</p>
        <p className="mt-1.5 text-[17px] text-card/85">
          If {email} is on the Chuckfest roster, a sign-in link is on its way. It expires in 30 minutes.
        </p>
        <button type="button" onClick={() => setState('idle')} className="mt-3 text-[15px] font-semibold text-gold underline underline-offset-4">
          Use a different email
        </button>
      </div>
    )
  }

  return (
    <form onSubmit={submit} className="mt-7 max-w-md space-y-3">
      <label className="block">
        <span className="mb-2 block text-base font-semibold text-card">Your email</span>
        <input
          type="email"
          required
          autoComplete="email"
          inputMode="email"
          className="h-16 w-full rounded-xl border-2 border-transparent bg-card px-5 text-xl text-ink placeholder:text-muted/70 focus:border-gold focus:outline-none"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
        />
      </label>
      <button
        type="submit"
        disabled={state === 'sending'}
        className="h-16 w-full rounded-xl bg-gold font-display text-xl font-bold text-night transition-colors hover:bg-[#ffc543] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gold disabled:opacity-60"
      >
        {state === 'sending' ? 'Sending…' : 'Email me a sign-in link'}
      </button>
      {state === 'error' && (
        <p role="alert" className="rounded-lg bg-card px-4 py-3 text-base text-ink">
          The link was not sent.{' '}
          <button type="button" onClick={() => window.location.reload()} className="font-semibold text-lake underline underline-offset-4">
            Reload this page
          </button>{' '}
          and try again.
        </p>
      )}
    </form>
  )
}
