import Link from 'next/link'
import type { SupplyKind } from '@/db/schema'
import { requireMember } from '@/server/session'
import { getActiveTrip } from '@/server/trips'
import { listMembers } from '@/server/members'
import { KIND_WORDS, getCloset, getSupplyBoard, type CategoryStatus } from '@/server/supplies'
import { Badge, Button, Card, Empty, Field, PageHeader, cn, inputClass } from '@/components/ui'
import { ActionButton } from '@/components/action-button'
import { ActionForm } from '@/components/action-form'
import { addSupply, archiveSupplyCategory, bringSupply, editSupply, moveSupplyCategory, removeSupply, saveSupplyCategory, saveSupplyNeed } from './bring-actions'

const EXAMPLES: Record<SupplyKind, { item: string; notes: string; unit: string }> = {
  gear: { item: 'e.g. 4L gravity water filter', notes: 'Size, weight or capacity (optional)', unit: 'Counted in (optional)' },
  food: { item: 'e.g. Sharp cheddar block', notes: 'Size or kind, e.g. 8 oz (optional)', unit: 'Counted in, e.g. blocks, cans' },
}

function StatusBadge({ c }: { c: CategoryStatus }) {
  if (c.needed == null) return <Badge>{c.total ? `${c.total} coming` : 'No target'}</Badge>
  if (c.covered) return <Badge tone="pine">Covered</Badge>
  return <Badge tone="ember">Need {c.short} more</Badge>
}

/** Shared gear and shared food: what each category needs, who is bringing what, and your own saved items. */
export async function SuppliesPage({ kind, forMember }: { kind: SupplyKind; forMember?: string | string[] }) {
  const member = await requireMember()
  const trip = await getActiveTrip()
  if (!trip) return <Empty>No trip is being planned yet.</Empty>

  const isAdmin = member.role === 'admin'
  const people = isAdmin ? await listMembers() : []
  // An admin can open anyone's closet with ?for=<member>; everyone else always sees their own.
  const other = isAdmin && typeof forMember === 'string' ? (people.find((p) => p.id === forMember && p.id !== member.id) ?? null) : null
  const ownerId = other?.id ?? member.id
  const forId = other?.id ?? null
  const [board, closet] = await Promise.all([getSupplyBoard(kind, trip.id, { includeArchived: isAdmin }), getCloset(ownerId, kind, trip.id)])
  const words = KIND_WORDS[kind]
  const path = `/trip/${kind}`
  const active = board.filter((c) => !c.category.archived)
  const archived = board.filter((c) => c.category.archived)
  const short = active.filter((c) => c.short > 0)
  const whose = other ? `${other.name.split(' ')[0]}'s` : 'Your'

  return (
    <div className="space-y-8">
      <PageHeader
        title={words.title}
        subtitle={
          !active.some((c) => c.needed != null)
            ? `What the group is bringing to Chuckfest ${trip.year}.`
            : short.length
              ? `${short.length} of ${active.length} ${short.length === 1 ? 'category still needs' : 'categories still need'} someone to bring more for Chuckfest ${trip.year}.`
              : `Everything on the list for Chuckfest ${trip.year} is covered.`
        }
      />

      <section aria-labelledby="needs">
        <h2 id="needs" className="mb-2 text-lg font-semibold">
          What we need
        </h2>
        <div className="rounded-xl border border-line bg-card">
          <div className="hidden grid-cols-[1fr_5rem_5rem_5rem_8.5rem] gap-3 border-b border-line px-4 py-2 text-xs font-semibold text-muted sm:grid">
            <span>Category</span>
            <span className="text-right">Needed</span>
            <span className="text-right">Bringing</span>
            <span className="text-right">Still needed</span>
            <span className="text-right">Status</span>
          </div>
          <ul className="divide-y divide-line">
            {active.map((c, i) => (
              <li key={c.category.id}>
                <details className="group">
                  <summary className="grid cursor-pointer list-none grid-cols-[1fr_auto] items-center gap-x-3 gap-y-0.5 px-4 py-3 sm:grid-cols-[1fr_5rem_5rem_5rem_8.5rem] [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0">
                      <span className="font-semibold text-ink group-open:text-pine">{c.category.name}</span>
                      {c.category.unit && <span className="text-sm text-muted"> ({c.category.unit})</span>}
                      {c.note && <span className="block text-sm text-muted">{c.note}</span>}
                      <span className="block text-sm text-muted sm:hidden">
                        {c.needed != null ? `Needed ${c.needed} · bringing ${c.total}` : `Bringing ${c.total}`}
                      </span>
                    </span>
                    <span className="hidden text-right tabular-nums sm:block">{c.needed ?? '—'}</span>
                    <span className="hidden text-right tabular-nums sm:block">{c.total}</span>
                    <span className={cn('hidden text-right tabular-nums sm:block', c.short > 0 && 'font-semibold text-ember')}>{c.needed == null ? '—' : c.short}</span>
                    <span className="text-right">
                      <StatusBadge c={c} />
                    </span>
                  </summary>
                  <div className="space-y-3 border-t border-line bg-paper/60 px-4 py-3">
                    {c.bringing.length ? (
                      <ul className="space-y-1.5 text-sm">
                        {c.bringing.map((b) => (
                          <li key={b.itemId} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                            <span>
                              <span className="font-semibold">{b.memberName}</span>: {b.name}
                              {b.quantity > 1 && <span className="tabular-nums"> ×{b.quantity}</span>}
                              {b.notes && <span className="text-muted"> · {b.notes}</span>}
                            </span>
                            {(b.memberId === member.id || isAdmin) && (
                              <ActionButton action={bringSupply.bind(null, b.memberId === member.id ? null : b.memberId, b.itemId, 0)} variant="quiet" size="sm">
                                Not bringing
                              </ActionButton>
                            )}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-sm text-muted">Nobody is bringing this yet.</p>
                    )}
                    <p className="text-sm">
                      <a href="#closet" className="font-semibold text-lake">
                        Add yours below
                      </a>
                    </p>
                    {isAdmin && (
                      <div className="space-y-3 rounded-lg border border-line bg-card p-3">
                        <ActionForm action={saveSupplyNeed.bind(null, c.category.id)} className="grid grid-cols-[6rem_1fr] gap-2 sm:grid-cols-[6rem_1fr_auto] sm:items-end">
                          <Field label="Needed">
                            <input name="needed" type="number" min={0} max={999} defaultValue={c.needed ?? ''} className={inputClass} />
                          </Field>
                          <Field label="Note">
                            <input name="note" maxLength={200} defaultValue={c.note ?? ''} placeholder="e.g. 3 ideal, 2 is fine" className={inputClass} />
                          </Field>
                          <Button type="submit" size="sm" variant="secondary" className="col-span-2 h-11 sm:col-span-1">
                            Save target
                          </Button>
                        </ActionForm>
                        <ActionForm action={saveSupplyCategory.bind(null, kind, c.category.id)} className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                          <Field label="Category name">
                            <input name="name" required maxLength={60} defaultValue={c.category.name} className={inputClass} />
                          </Field>
                          <Field label="Counted in">
                            <input name="unit" maxLength={20} defaultValue={c.category.unit ?? ''} placeholder="optional" className={inputClass} />
                          </Field>
                          <Button type="submit" size="sm" variant="secondary" className="col-span-2 h-11 sm:col-span-1">
                            Rename
                          </Button>
                        </ActionForm>
                        <div className="flex flex-wrap gap-1">
                          <ActionButton action={moveSupplyCategory.bind(null, c.category.id, -1)} variant="quiet" size="sm" disabled={i === 0}>
                            Move up
                          </ActionButton>
                          <ActionButton action={moveSupplyCategory.bind(null, c.category.id, 1)} variant="quiet" size="sm" disabled={i === active.length - 1}>
                            Move down
                          </ActionButton>
                          <ActionButton
                            action={archiveSupplyCategory.bind(null, c.category.id, true)}
                            variant="quiet"
                            size="sm"
                            confirm={`Archive ${c.category.name}? It leaves the list; items people saved in it are kept.`}
                          >
                            Archive
                          </ActionButton>
                        </div>
                      </div>
                    )}
                  </div>
                </details>
              </li>
            ))}
            {!active.length && <li className="px-4 py-6 text-center text-sm text-muted">No categories yet.</li>}
          </ul>
        </div>
        <p className="mt-2 text-xs text-muted">Select a category to see who is bringing what.</p>

        {isAdmin && (
          <details className="mt-3 text-sm">
            <summary className="cursor-pointer font-semibold text-lake">Add a category</summary>
            <ActionForm action={saveSupplyCategory.bind(null, kind, null)} className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end" resetOnSuccess successMessage="Added">
              <Field label="Category name">
                <input name="name" required maxLength={60} className={inputClass} />
              </Field>
              <Field label="Counted in">
                <input name="unit" maxLength={20} placeholder={EXAMPLES[kind].unit} className={inputClass} />
              </Field>
              <Button type="submit" size="sm" className="col-span-2 h-11 sm:col-span-1">
                Add category
              </Button>
            </ActionForm>
            {archived.length > 0 && (
              <ul className="mt-3 space-y-1">
                {archived.map((c) => (
                  <li key={c.category.id} className="flex items-center justify-between gap-2 text-muted">
                    <span>{c.category.name} (archived)</span>
                    <ActionButton action={archiveSupplyCategory.bind(null, c.category.id, false)} variant="quiet" size="sm">
                      Restore
                    </ActionButton>
                  </li>
                ))}
              </ul>
            )}
          </details>
        )}
      </section>

      <section aria-labelledby="closet" className="scroll-mt-20">
        <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="closet" className="text-lg font-semibold">
              {whose} {words.closet}
            </h2>
            <p className="text-sm text-muted">
              {other
                ? `You are editing for ${other.name}. Changes are saved as theirs.`
                : `Things you own, kept here from year to year. Mark what you're bringing to Chuckfest ${trip.year}.`}
            </p>
          </div>
          {isAdmin && (
            <form action={path} className="flex items-end gap-2">
              <label className="text-sm">
                <span className="mb-1 block font-semibold">Edit for</span>
                <select name="for" defaultValue={other?.id ?? ''} className={cn(inputClass, 'h-9 w-auto text-sm')}>
                  <option value="">Me</option>
                  {people
                    .filter((p) => p.id !== member.id)
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </select>
              </label>
              <Button type="submit" size="sm" variant="secondary">
                Switch
              </Button>
            </form>
          )}
        </div>

        {closet.length ? (
          <ul className="divide-y divide-line rounded-xl border border-line bg-card">
            {closet.map((item) => (
              <li key={item.id} className="px-4 py-3">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-ink">{item.name}</p>
                    <p className="text-sm text-muted">
                      {item.categoryName}
                      {item.notes ? ` · ${item.notes}` : ''}
                    </p>
                  </div>
                  {item.bringing > 0 ? (
                    <div className="flex items-center gap-1.5">
                      <ActionButton action={bringSupply.bind(null, forId, item.id, item.bringing - 1)} variant="secondary" size="sm" aria-label={`Bring one fewer ${item.name}`}>
                        −
                      </ActionButton>
                      <span className="min-w-14 text-center text-sm font-semibold text-pine" aria-live="polite">
                        Bringing {item.bringing}
                      </span>
                      <ActionButton action={bringSupply.bind(null, forId, item.id, item.bringing + 1)} variant="secondary" size="sm" aria-label={`Bring one more ${item.name}`}>
                        +
                      </ActionButton>
                      <ActionButton action={bringSupply.bind(null, forId, item.id, 0)} variant="quiet" size="sm">
                        Not bringing
                      </ActionButton>
                    </div>
                  ) : (
                    <ActionButton action={bringSupply.bind(null, forId, item.id, item.defaultQuantity)} size="sm">
                      Bring it
                    </ActionButton>
                  )}
                </div>
                <details className="mt-1 text-sm">
                  <summary className="cursor-pointer text-lake">Edit</summary>
                  <ActionForm action={editSupply.bind(null, forId, item.id)} className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-[1.5fr_1fr_5rem]">
                    <Field label="Item">
                      <input name="name" required maxLength={100} defaultValue={item.name} className={inputClass} />
                    </Field>
                    <Field label="Category">
                      <select name="categoryId" defaultValue={item.categoryId} className={inputClass}>
                        {active.map((c) => (
                          <option key={c.category.id} value={c.category.id}>
                            {c.category.name}
                          </option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Usual number">
                      <input name="quantity" type="number" min={1} max={99} defaultValue={item.defaultQuantity} className={inputClass} />
                    </Field>
                    <div className="col-span-2 sm:col-span-3">
                      <Field label="Notes">
                        <input name="notes" maxLength={200} defaultValue={item.notes ?? ''} className={inputClass} />
                      </Field>
                    </div>
                    <div className="col-span-2 sm:col-span-3">
                      <Button type="submit" size="sm" variant="secondary">
                        Save item
                      </Button>
                    </div>
                  </ActionForm>
                  <div className="mt-2">
                    <ActionButton action={removeSupply.bind(null, forId, item.id)} variant="quiet" size="sm" confirm={`Remove ${item.name} from the ${words.closet}?`}>
                      Remove from {words.closet}
                    </ActionButton>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        ) : (
          <Empty>Nothing saved yet. Add what you can bring below; it stays here for next year.</Empty>
        )}

        <Card className="mt-3 border-dashed">
          <h3 className="text-base font-semibold">Add something {other ? `${other.name.split(' ')[0]} is` : "you're"} bringing</h3>
          {active.length ? (
            <ActionForm action={addSupply.bind(null, forId)} className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1.5fr_5rem]" resetOnSuccess successMessage="Added and marked as coming">
              <Field label="Category">
                <select name="categoryId" required className={inputClass}>
                  {active.map((c) => (
                    <option key={c.category.id} value={c.category.id}>
                      {c.category.name}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="order-first col-span-2 sm:order-none sm:col-span-1">
                <Field label="Item">
                  <input name="name" required maxLength={100} placeholder={EXAMPLES[kind].item} className={inputClass} />
                </Field>
              </div>
              <Field label="How many">
                <input name="quantity" type="number" min={1} max={99} defaultValue={1} className={inputClass} />
              </Field>
              <div className="col-span-2 sm:col-span-3">
                <Field label="Notes">
                  <input name="notes" maxLength={200} placeholder={EXAMPLES[kind].notes} className={inputClass} />
                </Field>
              </div>
              <div className="col-span-2 sm:col-span-3">
                <Button type="submit" size="sm">
                  Add and bring it
                </Button>
              </div>
            </ActionForm>
          ) : (
            <p className="mt-1 text-sm text-muted">An admin needs to add a category first.</p>
          )}
        </Card>
        {other && (
          <p className="mt-3 text-sm">
            <Link href={path} className="font-semibold text-lake">
              Back to my own {words.closet}
            </Link>
          </p>
        )}
      </section>
    </div>
  )
}
