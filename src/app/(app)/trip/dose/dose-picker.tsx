'use client'

import { useState, useTransition } from 'react'
import type { ActionResult } from '@/server/result'
import { Button, Field, cn, inputClass } from '@/components/ui'
import { amountForTpe, formatAmount, formatTpe, levelFor, roundToStep, tpeFor } from '@/lib/dose'
import { LevelBadge } from './level-badge'

type Product = { id: string; name: string; unit: string; step: number; psilocybinMg: number; psilocinMg: number }
type Person = { id: string; name: string; productId: string | null; amount: number | null; lastYearTpe: number | null }

/**
 * Pick a product and an amount and see the TPE as you go. Nothing is saved until Save is pressed.
 * An admin can pick who the dose is for.
 */
export function DosePicker({
  products,
  people,
  meId,
  canPickPerson,
  save,
  clear,
}: {
  products: Product[]
  people: Person[]
  meId: string
  canPickPerson: boolean
  save: (forMemberId: string | null, formData: FormData) => Promise<ActionResult<unknown>>
  clear: (forMemberId: string | null) => Promise<ActionResult<unknown>>
}) {
  const start = (id: string) => {
    const p = people.find((x) => x.id === id)
    const product = products.find((x) => x.id === p?.productId) ?? products[0]
    return { productId: product.id, amount: p?.productId === product.id && p.amount != null ? String(p.amount) : '' }
  }
  const [personId, setPersonId] = useState(meId)
  const [pick, setPick] = useState(() => start(meId))
  const [target, setTarget] = useState('')
  const [result, setResult] = useState<ActionResult<unknown> | null>(null)
  const [isPending, startTransition] = useTransition()

  const person = people.find((p) => p.id === personId)!
  const product = products.find((p) => p.id === pick.productId) ?? products[0]
  const amount = Number(pick.amount)
  const valid = pick.amount !== '' && Number.isFinite(amount) && amount > 0
  const tpe = valid ? tpeFor(roundToStep(amount, product.step), product) : null
  const forId = personId === meId ? null : personId
  const saved = person.productId != null

  const change = (next: Partial<typeof pick>) => {
    setResult(null)
    setPick((p) => ({ ...p, ...next }))
  }
  const bump = (by: number) => change({ amount: String(Math.max(0, roundToStep((valid ? amount : 0) + by * product.step, product.step))) })

  function run(action: () => Promise<ActionResult<unknown>>, after?: () => void) {
    startTransition(async () => {
      try {
        const r = await action()
        setResult(r)
        if (r.ok) after?.()
      } catch {
        setResult({ ok: false, error: 'Not saved. Reload the page and try again.' })
      }
    })
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        const data = new FormData()
        data.set('productId', product.id)
        data.set('amount', pick.amount)
        run(() => save(forId, data))
      }}
      aria-busy={isPending}
    >
      <fieldset disabled={isPending} className="space-y-3">
        {canPickPerson && (
          <Field label="Dose for" hint="As an admin you can set anyone's.">
            <select
              value={personId}
              onChange={(e) => {
                setPersonId(e.target.value)
                setPick(start(e.target.value))
                setTarget('')
                setResult(null)
              }}
              className={inputClass}
            >
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.id === meId ? `Me (${p.name})` : p.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Product">
            <select value={product.id} onChange={(e) => change({ productId: e.target.value, amount: '' })} className={inputClass}>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </Field>
          <div>
            <span className="mb-1 block text-sm font-semibold text-ink">Amount ({product.unit})</span>
            <div className="flex gap-1.5">
              <Button type="button" variant="secondary" onClick={() => bump(-1)} aria-label={`Less: down ${product.step} ${product.unit}`} className="w-11 px-0 text-lg">
                −
              </Button>
              <input
                type="number"
                inputMode="decimal"
                min={0}
                step={product.step}
                value={pick.amount}
                onChange={(e) => change({ amount: e.target.value })}
                aria-label={`Amount in ${product.unit}`}
                className={cn(inputClass, 'text-center tabular-nums')}
              />
              <Button type="button" variant="secondary" onClick={() => bump(1)} aria-label={`More: up ${product.step} ${product.unit}`} className="w-11 px-0 text-lg">
                +
              </Button>
            </div>
          </div>
        </div>

        <div className="rounded-lg bg-paper px-4 py-3" aria-live="polite">
          {tpe != null ? (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-2xl font-semibold tabular-nums text-ink">{formatTpe(tpe)}</span>
              <span className="text-sm text-muted">TPE from {formatAmount(roundToStep(amount, product.step), product.unit)}</span>
              <LevelBadge tpeMg={tpe} />
            </p>
          ) : (
            <p className="text-sm text-muted">Enter an amount to see the TPE.</p>
          )}
          {person.lastYearTpe != null && (
            <p className="mt-1 text-sm text-muted">
              Last year: {formatTpe(person.lastYearTpe)} ({levelFor(person.lastYearTpe).label}).
            </p>
          )}
        </div>

        <div className="flex items-end gap-2">
          <div className="w-40">
            <Field label="Or aim for a TPE (mg)">
              <input type="number" inputMode="decimal" min={0} step="any" value={target} onChange={(e) => setTarget(e.target.value)} className={inputClass} />
            </Field>
          </div>
          <Button
            type="button"
            variant="secondary"
            disabled={!(Number(target) > 0)}
            onClick={() => change({ amount: String(amountForTpe(Number(target), product, product.step)) })}
          >
            Work out the amount
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={!valid}>
            {isPending ? 'Saving…' : forId ? `Save ${person.name.split(' ')[0]}'s dose` : 'Save my dose'}
          </Button>
          {saved && (
            <Button type="button" variant="quiet" onClick={() => run(() => clear(forId), () => setPick((p) => ({ ...p, amount: '' })))}>
              Clear
            </Button>
          )}
        </div>
      </fieldset>
      {result && !result.ok && (
        <p role="alert" className="mt-2 text-sm text-ember">
          {result.error}
        </p>
      )}
      {result?.ok && (
        <p role="status" className="mt-2 text-sm text-pine">
          Saved. Everyone can see it in the table above.
        </p>
      )}
    </form>
  )
}
