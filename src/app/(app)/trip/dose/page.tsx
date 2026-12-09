import { requireMember } from '@/server/session'
import { getActiveTrip } from '@/server/trips'
import { getDoseBoard, getDoseNotes } from '@/server/dose'
import { Button, Card, Empty, Field, PageHeader, cn, inputClass } from '@/components/ui'
import { ActionButton } from '@/components/action-button'
import { ActionForm } from '@/components/action-form'
import { LEGEND, LEVELS, PSILOCIN_TO_PSILOCYBIN, formatAmount, formatTpe, singular, tpePerUnit } from '@/lib/dose'
import { clearDose, deleteDoseProduct, saveDose, saveDoseNotes, saveDoseProduct } from '../bring-actions'
import { DosePicker } from './dose-picker'
import { LevelBadge } from './level-badge'

export const metadata = { title: 'Dose' }

export default async function DosePage() {
  const member = await requireMember()
  const trip = await getActiveTrip()
  if (!trip) return <Empty>No trip is being planned yet.</Empty>
  const isAdmin = member.role === 'admin'
  const [{ board, totals, products, picked }, notes] = await Promise.all([getDoseBoard(trip), getDoseNotes()])
  const anyLastYear = board.some((r) => r.lastYear)

  const productForm = (p: (typeof products)[number] | null) => (
    <ActionForm action={saveDoseProduct.bind(null, p?.id ?? null)} className="grid grid-cols-2 gap-2 sm:grid-cols-[1.4fr_1fr_0.8fr_1fr_1fr]" resetOnSuccess={!p} successMessage={p ? 'Saved' : 'Added'}>
      <div className="col-span-2 sm:col-span-1">
        <Field label="Product name">
          <input name="name" required maxLength={60} defaultValue={p?.name ?? ''} placeholder="Name or batch" className={inputClass} />
        </Field>
      </div>
      <Field label="Counted in" hint="g, gummies">
        <input name="unit" required maxLength={20} defaultValue={p?.unit ?? 'g'} className={inputClass} />
      </Field>
      <Field label="Step" hint="0.1, 0.5 or 1">
        <input name="step" type="number" required min={0.01} max={10} step="any" defaultValue={p?.step ?? 0.1} className={inputClass} />
      </Field>
      <Field label="Psilocybin" hint="mg per unit">
        <input name="psilocybinMg" type="number" required min={0} step="any" defaultValue={p?.psilocybinMg ?? ''} className={inputClass} />
      </Field>
      <Field label="Psilocin" hint="mg per unit">
        <input name="psilocinMg" type="number" required min={0} step="any" defaultValue={p?.psilocinMg ?? 0} className={inputClass} />
      </Field>
      <div className="col-span-2 sm:col-span-5">
        <Button type="submit" size="sm" variant={p ? 'secondary' : 'primary'}>
          {p ? 'Save product' : 'Add product'}
        </Button>
      </div>
    </ActionForm>
  )

  return (
    <div className="space-y-8">
      <PageHeader
        title="Dose"
        subtitle={`Everyone's plan for Chuckfest ${trip.year} in total psilocybin equivalent (TPE), so the group can line up. ${picked} of ${board.length} have picked.`}
      />

      <section aria-labelledby="group">
        <h2 id="group" className="mb-2 text-lg font-semibold">
          The group
        </h2>
        <div className="overflow-x-auto rounded-xl border border-line bg-card">
          <table className="w-full min-w-[30rem] text-sm">
            <thead className="text-left text-xs font-semibold text-muted">
              <tr>
                <th className="px-3 py-2">Name</th>
                <th className="px-3 py-2">Product</th>
                <th className="px-3 py-2 text-right">Amount</th>
                <th className="px-3 py-2 text-right">TPE</th>
                <th className="px-3 py-2">Level</th>
                {anyLastYear && <th className="px-3 py-2 text-right">{trip.year - 1}</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {board.map((r) => (
                <tr key={r.memberId} className={cn(r.memberId === member.id && 'bg-pine-soft/50')}>
                  <th scope="row" className="px-3 py-2 text-left font-semibold">
                    {r.name}
                  </th>
                  <td className="px-3 py-2">{r.current?.productName ?? <span className="text-muted">—</span>}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{r.current?.amount != null && r.current.unit ? formatAmount(r.current.amount, r.current.unit) : <span className="text-muted">—</span>}</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">{r.current ? formatTpe(r.current.tpeMg) : <span className="font-normal text-muted">—</span>}</td>
                  <td className="px-3 py-2">{r.current && <LevelBadge tpeMg={r.current.tpeMg} />}</td>
                  {anyLastYear && <td className="px-3 py-2 text-right tabular-nums text-muted">{r.lastYear ? formatTpe(r.lastYear.tpeMg) : '—'}</td>}
                </tr>
              ))}
            </tbody>
            {totals.length > 0 && (
              <tfoot className="border-t border-line bg-paper/60">
                <tr>
                  <th scope="row" className="px-3 py-2 text-left font-semibold">
                    To pack
                  </th>
                  <td colSpan={anyLastYear ? 5 : 4} className="px-3 py-2 font-semibold tabular-nums">
                    {totals.map((t) => `${formatAmount(t.amount, t.unit)} of ${t.name} for ${t.people}`).join(' · ')}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section aria-labelledby="yours">
          <h2 id="yours" className="mb-2 text-lg font-semibold">
            Your dose
          </h2>
          <Card>
            {products.length ? (
              <DosePicker
                products={products.map((p) => ({ id: p.id, name: p.name, unit: p.unit, step: p.step, psilocybinMg: p.psilocybinMg, psilocinMg: p.psilocinMg }))}
                people={(isAdmin ? board : board.filter((r) => r.memberId === member.id)).map((r) => ({
                  id: r.memberId,
                  name: r.name,
                  productId: r.current?.productId ?? null,
                  amount: r.current?.amount ?? null,
                  lastYearTpe: r.lastYear?.tpeMg ?? null,
                }))}
                meId={member.id}
                canPickPerson={isAdmin}
                save={saveDose}
                clear={clearDose}
              />
            ) : (
              <p className="text-sm text-muted">{isAdmin ? "Add this year's products below, then everyone can pick." : "An admin hasn't added this year's products yet."}</p>
            )}
          </Card>
        </section>

        <section aria-labelledby="legend">
          <h2 id="legend" className="mb-2 text-lg font-semibold">
            What a TPE means
          </h2>
          <Card className="p-0 sm:p-0">
            <table className="w-full text-sm">
              <tbody className="divide-y divide-line">
                {LEGEND.map((l) => (
                  <tr key={l.name}>
                    <th scope="row" className="px-4 py-2 text-left font-semibold">
                      {l.name}
                    </th>
                    <td className="whitespace-nowrap px-2 py-2 tabular-nums">{l.range}</td>
                    <td className="px-4 py-2 text-muted">{l.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="border-t border-line px-4 py-3 text-xs text-muted">
              TPE = psilocybin + psilocin × {PSILOCIN_TO_PSILOCYBIN}. The colored level beside each dose uses one cut-off per level:{' '}
              {LEVELS.map((l) => `${l.label} ${l.range}`).join(', ')}.
            </p>
          </Card>
          {products.length > 0 && (
            <Card className="mt-3">
              <h3 className="text-base font-semibold">This year&apos;s products</h3>
              <ul className="mt-1 space-y-1 text-sm">
                {products.map((p) => (
                  <li key={p.id}>
                    <span className="font-semibold">{p.name}</span>: {Number(tpePerUnit(p).toFixed(2))} mg TPE per {singular(p.unit)}{' '}
                    <span className="text-muted">
                      ({p.psilocybinMg} mg psilocybin, {p.psilocinMg} mg psilocin)
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
          {notes && (
            <Card className="mt-3">
              <h3 className="text-base font-semibold">Notes from past trips</h3>
              <p className="mt-1 whitespace-pre-line text-sm">{notes}</p>
            </Card>
          )}
        </section>
      </div>

      {isAdmin && (
        <section aria-labelledby="admin-dose">
          <h2 id="admin-dose" className="mb-2 text-lg font-semibold">
            Products and notes <span className="text-sm font-normal text-muted">(admins)</span>
          </h2>
          <div className="space-y-3">
            {products.map((p) => (
              <details key={p.id} className="rounded-xl border border-line bg-card p-4">
                <summary className="cursor-pointer font-semibold">
                  {p.name} <span className="font-normal text-muted">· {Number(tpePerUnit(p).toFixed(3))} mg TPE per {singular(p.unit)}</span>
                </summary>
                <div className="mt-3">{productForm(p)}</div>
                <div className="mt-2">
                  <ActionButton action={deleteDoseProduct.bind(null, p.id)} variant="quiet" size="sm" confirm={`Remove ${p.name}? Doses picked from it keep their TPE.`}>
                    Remove product
                  </ActionButton>
                </div>
              </details>
            ))}
            <Card className="border-dashed">
              <h3 className="mb-2 text-base font-semibold">Add a product or batch</h3>
              {productForm(null)}
            </Card>
            <Card>
              <ActionForm action={saveDoseNotes} className="space-y-2">
                <Field label="Notes from past trips" hint="Shown to everyone on this page.">
                  <textarea name="notes" rows={3} maxLength={2000} defaultValue={notes} className={`${inputClass} h-auto py-2`} />
                </Field>
                <Button type="submit" size="sm" variant="secondary">
                  Save notes
                </Button>
              </ActionForm>
            </Card>
          </div>
        </section>
      )}
    </div>
  )
}
