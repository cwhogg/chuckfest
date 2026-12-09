import { beforeEach, describe, expect, it, vi } from 'vitest'

type Who = { id: string; name: string; email: string; role: 'admin' | 'member' }
let current: Who | null = null
vi.mock('@/server/session', () => ({
  memberOrThrow: async () => {
    if (!current) throw new Error('Not signed in')
    return current
  },
  adminOrThrow: async () => {
    if (!current) throw new Error('Not signed in')
    if (current.role !== 'admin') throw new Error('Admins only')
    return current
  },
}))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))

import { freshDb, seedMember } from './db'
import { parseGpx } from '@/lib/gpx'
import { createTrip } from '@/server/trips'
import { listTripTracks } from '@/server/tracks'
import { tileAllowed } from '@/server/map-source'
import { shareTracks, unshareTracks } from '@/app/(app)/admin/map/actions'

const GPX = `<gpx><wpt lat="37.93" lon="-119.34"><name>Camp</name></wpt><trk><name>Hike in</name><trkseg>
<trkpt lat="37.8773" lon="-119.3391"><ele>2620</ele></trkpt><trkpt lat="37.9100" lon="-119.3420"><ele>3050</ele></trkpt></trkseg></trk></gpx>`

describe('sharing tracks on the trail map', () => {
  let admin: Who
  let ann: Who
  let tripId: string

  beforeEach(async () => {
    const db = await freshDb()
    const who = async (name: string, role: 'admin' | 'member'): Promise<Who> => {
      const m = await seedMember(db, { name, role })
      return { id: m.id, name: m.name, email: m.email, role }
    }
    admin = await who('Admin', 'admin')
    ann = await who('Ann', 'member')
    tripId = (await createTrip(admin.id, 2027)).id
    current = admin
  })

  it('an admin shares a GPX file with everyone and can remove it', async () => {
    expect(await shareTracks('young-lakes.gpx', parseGpx(GPX))).toEqual({ ok: true, data: undefined })
    const [file] = await listTripTracks(tripId)
    expect(file).toMatchObject({ name: 'young-lakes', createdById: admin.id })
    expect(file.data.tracks.map((t) => t.name)).toEqual(['Hike in'])
    expect(file.data.waypoints.map((w) => w.name)).toEqual(['Camp'])
    expect(await unshareTracks(file.id)).toMatchObject({ ok: true })
    expect(await listTripTracks(tripId)).toEqual([])
  })

  it('a member cannot share or remove, and bad data is refused', async () => {
    await shareTracks('a.gpx', parseGpx(GPX))
    const [file] = await listTripTracks(tripId)
    current = ann
    expect(await shareTracks('b.gpx', parseGpx(GPX))).toEqual({ ok: false, error: 'Admins only' })
    expect(await unshareTracks(file.id)).toEqual({ ok: false, error: 'Admins only' })
    current = admin
    expect(await shareTracks('c.gpx', { tracks: [{ name: 'x', lines: [[[0, 0, null], [999, 0, null]]] }], waypoints: [] })).toEqual({
      ok: false,
      error: 'That track has a point that is not on the map.',
    })
    expect(await listTripTracks(tripId)).toHaveLength(1)
  })
})

describe('the map tile route', () => {
  it('serves the western US only, at zooms the source has', () => {
    expect(tileAllowed(14, 2760, 6323)).toBe(true) // Young Lakes
    expect(tileAllowed(6, 10, 24)).toBe(true) // California, far out
    expect(tileAllowed(14, 8185, 5448)).toBe(false) // London
    expect(tileAllowed(15, 5520, 12646)).toBe(false) // deeper than the source goes
    expect(tileAllowed(14, 2760.5, 6323)).toBe(false)
    expect(tileAllowed(3, 9, 0)).toBe(false)
  })
})
