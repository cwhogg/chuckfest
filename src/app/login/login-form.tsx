'use client'

import { useState } from 'react'
import { authClient } from '@/lib/auth-client'
import { requestSignInLink, trySignInCode, type CodeOutcome } from '@/lib/sign-in-request'
import { SIGN_IN_CODE_DIGITS, cleanSignInCode, openedFromHomeScreen } from '@/lib/sign-in-code'

export function LoginForm({ next }: { next: string }) {
  const [email, setEmail] = useState('')
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  const [code, setCode] = useState('')
  const [codeState, setCodeState] = useState<'idle' | 'checking' | Exclude<CodeOutcome, 'ok'>>('idle')
  const [inApp, setInApp] = useState(false)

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
    if (outcome === 'sent') {
      setInApp(openedFromHomeScreen())
      setCode('')
      setCodeState('idle')
    }
    setState(outcome)
  }

  // The email also carries a code. In the app on a phone's Home Screen it is the only way in:
  // the email's button opens the phone's browser, which is signed in separately.
  async function submitCode(typed: string) {
    const clean = cleanSignInCode(typed)
    if (!clean || codeState === 'checking') return
    setCodeState('checking')
    const outcome = await trySignInCode(() => authClient.$fetch('/sign-in-code', { method: 'POST', body: { email: email.trim().toLowerCase(), code: clean } }))
    if (outcome === 'ok') {
      window.location.assign(next)
      return
    }
    // A wrong code is cleared, so the next one can be typed straight in.
    if (outcome === 'wrong') setCode('')
    setCodeState(outcome)
  }

  if (state === 'sent') {
    return (
      <div className="mt-7 max-w-md rounded-xl border border-card/25 bg-card/10 p-5">
        <p className="font-display text-2xl font-bold text-gold">Check your email</p>
        <p className="mt-1.5 text-[17px] text-card/85">
          If {email} is on the Chuckfest roster, a sign-in email is on its way. It expires in 30 minutes.
        </p>
        <form
          className="mt-4"
          onSubmit={(e) => {
            e.preventDefault()
            void submitCode(code)
          }}
        >
          <label className="block">
            <span className="mb-2 block text-base font-semibold text-card">
              {inApp ? `Type the ${SIGN_IN_CODE_DIGITS}-digit code from the email` : `Tap the button in the email, or type its ${SIGN_IN_CODE_DIGITS}-digit code here`}
            </span>
            {inApp && <span className="mb-2 block text-[15px] text-card/70">The button in the email opens your browser, not this app. The code signs you in here.</span>}
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={SIGN_IN_CODE_DIGITS + 2}
              aria-invalid={codeState === 'wrong'}
              className="h-16 w-full rounded-xl border-2 border-transparent bg-card px-5 text-center text-3xl font-bold tracking-[0.3em] text-ink placeholder:font-normal placeholder:tracking-[0.3em] placeholder:text-muted/50 focus:border-gold focus:outline-none"
              value={code}
              onChange={(e) => {
                const typed = e.target.value.replace(/[^\d\s-]/g, '')
                setCode(typed)
                // A whole code goes straight in: nobody should have to find a button.
                if (cleanSignInCode(typed)) void submitCode(typed)
                else if (codeState !== 'idle') setCodeState('idle')
              }}
              placeholder={'0'.repeat(SIGN_IN_CODE_DIGITS)}
            />
          </label>
          <button
            type="submit"
            disabled={!cleanSignInCode(code) || codeState === 'checking'}
            className="mt-3 h-14 w-full rounded-xl bg-gold font-display text-lg font-bold text-night transition-colors hover:bg-[#ffc543] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-gold disabled:opacity-60"
          >
            {codeState === 'checking' ? 'Signing in…' : 'Sign in with the code'}
          </button>
          {(codeState === 'wrong' || codeState === 'wait' || codeState === 'error') && (
            <p role="alert" className="mt-3 rounded-lg bg-card px-4 py-3 text-base text-ink">
              {codeState === 'wrong'
                ? 'That code is not right, or it has expired. Use the code in the newest email, or ask for a new email below.'
                : codeState === 'wait'
                  ? 'Too many tries. Wait a minute, then try again.'
                  : 'That did not get through. Check your signal and try again.'}
            </p>
          )}
        </form>
        <button type="button" onClick={() => setState('idle')} className="mt-4 text-[15px] font-semibold text-gold underline underline-offset-4">
          Send a new email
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
