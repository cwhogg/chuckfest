'use client'

import { useMemo, useState } from 'react'
import { ActionButton } from '@/components/action-button'
import { inputClass } from '@/components/ui'
import { bboxSizeMiles, type Bbox } from '@/lib/geo'
import { formatBytes, planDownload, planProblem } from '@/lib/offline-map'
import type { TripMap, TripMapAudience } from '@/lib/trip-map'
import type { ActionResult } from '@/server/result'

export type PhoneStatus = { name: string; status: 'saved' | 'missing' | 'removed'; provenOffline: boolean; installed: boolean; device: string; at: string }

export type TripAreaTools = {
  current: TripMap | null
  audience: TripMapAudience
  phones: PhoneStatus[]
  setArea: (bbox: Bbox, name: string) => Promise<ActionResult<unknown>>
  clearArea: () => Promise<ActionResult<unknown>>
  setAudience: (audience: TripMapAudience) => Promise<ActionResult<unknown>>
}

const describe = (box: Bbox) => {
  const { width, height } = bboxSizeMiles(box)
  const plan = planDownload(box)
  return { text: `${width.toFixed(width < 10 ? 1 : 0)} × ${height.toFixed(height < 10 ? 1 : 0)} miles, about ${formatBytes(plan.estimatedBytes)}`, problem: planProblem(plan) }
}

const day = (iso: string) => new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

/**
 * The admins' side of the trip map: choose the one area every member saves from the Map tab,
 * decide who gets the download button, and see which phones have it.
 */
export function TripAreaAdmin({
  tools,
  tracksBox,
  tracksLabel,
  viewBox,
  tripLabel,
  onShow,
}: {
  tools: TripAreaTools
  /** The tracks on the map with a margin around them, when there are any. */
  tracksBox: Bbox | null
  tracksLabel: string
  viewBox: () => Bbox | null
  tripLabel: string
  onShow: (box: Bbox) => void
}) {
  const { current, audience, phones } = tools
  const [source, setSource] = useState<'tracks' | 'view'>(tracksBox ? 'tracks' : 'view')
  const [view, setView] = useState<Bbox | null>(viewBox)
  const [name, setName] = useState(current?.name ?? `${tripLabel} map`)
  const box = source === 'tracks' ? tracksBox : view
  const chosen = useMemo(() => (box ? describe(box) : null), [box])
  const now = useMemo(() => (current ? describe(current.bbox) : null), [current])

  return (
    <div className="rounded-lg border border-gold bg-gold-soft/50 p-3">
      <h3 className="text-sm font-semibold">The trip map for everyone</h3>
      <p className="mt-0.5 text-sm text-muted">One area that each person saves to their phone with a single button on the Map tab.</p>

      {current && now ? (
        <p className="mt-2 text-sm">
          <span className="font-semibold">{current.name}</span>: {now.text}. Version {current.version}.{' '}
          <button type="button" onClick={() => onShow(current.bbox)} className="font-semibold text-lake underline">
            Show it
          </button>
        </p>
      ) : (
        <p className="mt-2 text-sm font-semibold text-ember">Not set yet. Nobody can save a map until it is.</p>
      )}

      <fieldset className="mt-3 space-y-1.5 text-sm">
        <legend className="font-semibold">{current ? 'Change it to' : 'Set it to'}</legend>
        {tracksBox && (
          <label className="flex items-start gap-2">
            <input type="radio" name="trip-area" checked={source === 'tracks'} onChange={() => setSource('tracks')} className="mt-1" />
            <span>
              {tracksLabel}
              <span className="block text-xs text-muted">{describe(tracksBox).text}</span>
            </span>
          </label>
        )}
        <label className="flex items-start gap-2">
          <input
            type="radio"
            name="trip-area"
            checked={source === 'view'}
            onChange={() => {
              setView(viewBox())
              setSource('view')
            }}
            className="mt-1"
          />
          <span>
            What is on the map right now
            {source === 'view' && view && <span className="block text-xs text-muted">{describe(view).text}</span>}
          </span>
        </label>
        {source === 'view' && (
          <button type="button" onClick={() => setView(viewBox())} className="ml-6 text-xs font-semibold text-lake underline">
            I moved the map: measure again
          </button>
        )}
      </fieldset>

      <label className="mt-3 block text-sm">
        <span className="font-semibold">Name people will see</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className={`${inputClass} mt-1 h-10`} />
      </label>

      {chosen?.problem ? (
        <p className="mt-2 text-sm text-ember">That area is too large for one download (the limit is about 22 miles across). Zoom in, then measure again.</p>
      ) : (
        box && (
          <div className="mt-3">
            <ActionButton
              action={() => tools.setArea(box, name)}
              size="sm"
              confirm={current ? 'Replace the trip map? Phones that saved the old area will be asked to update.' : undefined}
            >
              {current ? 'Replace the trip map' : 'Set as the trip map'}
            </ActionButton>
          </div>
        )
      )}

      <div className="mt-4 border-t border-line pt-3 text-sm">
        <p>
          <span className="font-semibold">Who gets the download button:</span> {audience === 'everyone' ? 'every member.' : 'admins only, while it is being tried out. Members still see the "coming" note.'}
        </p>
        <div className="mt-2">
          {audience === 'everyone' ? (
            <ActionButton action={() => tools.setAudience('admins')} size="sm" variant="secondary">
              Back to admins only
            </ActionButton>
          ) : (
            <ActionButton action={() => tools.setAudience('everyone')} size="sm" variant="secondary" disabled={!current} confirm="Show the download and location buttons to every member?">
              Switch on for every member
            </ActionButton>
          )}
        </div>
      </div>

      <div className="mt-4 border-t border-line pt-3 text-sm">
        <h4 className="font-semibold">Phones that have it</h4>
        {phones.length ? (
          <ul className="mt-1 space-y-1">
            {phones.map((p) => (
              <li key={p.name}>
                <span className="font-semibold">{p.name}</span>:{' '}
                {p.status === 'saved' ? (
                  <>
                    saved {day(p.at)} on {p.device || 'a phone'}
                    {p.installed ? ', Home Screen app' : ', in the browser'}
                    {p.provenOffline ? <span className="font-semibold text-pine">, opened with no signal</span> : <span className="text-muted">, not yet tried with no signal</span>}
                  </>
                ) : p.status === 'missing' ? (
                  <span className="font-semibold text-ember">the phone cleared it on {day(p.at)}; it needs downloading again</span>
                ) : (
                  <span className="text-muted">removed it on {day(p.at)}</span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-muted">No phone has saved it yet.</p>
        )}
      </div>

      {current && (
        <div className="mt-3">
          <ActionButton action={tools.clearArea} size="sm" variant="quiet" className="-ml-3" confirm="Remove the trip map? Nobody will be able to save it until a new one is set.">
            Remove the trip map
          </ActionButton>
        </div>
      )}
    </div>
  )
}
