/**
 * Live location for the trail map, in the foreground only. The phone's GPS is watched only
 * while the map is on screen and the person has turned location on; it is stopped the moment
 * the page is hidden (another app, another tab, the screen locking) and when the map is left.
 * There is no background tracking, and positions never leave the device.
 */

export type Fix = { lon: number; lat: number; accuracyM: number; headingDeg: number | null; at: number }
export type GpsState = { status: 'off' | 'waiting' | 'on' | 'denied' | 'unavailable'; fix: Fix | null; message: string | null }

type Geo = Pick<Geolocation, 'watchPosition' | 'clearWatch'>
type Doc = { hidden: boolean; addEventListener: (type: string, fn: () => void) => void; removeEventListener: (type: string, fn: () => void) => void }
type Win = { addEventListener: (type: string, fn: () => void) => void; removeEventListener: (type: string, fn: () => void) => void }

export class ForegroundGps {
  private watchId: number | null = null
  private wanted = false
  private state: GpsState = { status: 'off', fix: null, message: null }

  constructor(
    private readonly geo: Geo | undefined,
    private readonly doc: Doc,
    private readonly win: Win,
    private readonly onChange: (state: GpsState) => void,
  ) {
    doc.addEventListener('visibilitychange', this.sync)
    win.addEventListener('pagehide', this.pause)
    win.addEventListener('pageshow', this.sync)
  }

  /** The person turned location on. */
  start() {
    this.wanted = true
    this.sync()
  }

  /** The person turned location off. */
  stop() {
    this.wanted = false
    this.pause()
    this.set({ status: 'off', fix: null, message: null })
  }

  /** Leaving the map: stop for good and let go of the page listeners. */
  destroy() {
    this.wanted = false
    this.pause()
    this.doc.removeEventListener('visibilitychange', this.sync)
    this.win.removeEventListener('pagehide', this.pause)
    this.win.removeEventListener('pageshow', this.sync)
  }

  get watching() {
    return this.watchId != null
  }

  /** Watch when wanted and visible; otherwise make sure nothing is running. */
  private sync = () => {
    if (!this.wanted || this.doc.hidden) return this.pause()
    if (this.watchId != null) return
    if (!this.geo) return this.set({ status: 'unavailable', fix: null, message: 'This device or browser does not share its location.' })
    this.set({ ...this.state, status: this.state.fix ? 'on' : 'waiting', message: null })
    this.watchId = this.geo.watchPosition(this.onFix, this.onError, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 })
  }

  private pause = () => {
    if (this.watchId == null) return
    this.geo?.clearWatch(this.watchId)
    this.watchId = null
  }

  private onFix = (pos: GeolocationPosition) => {
    const { longitude, latitude, accuracy, heading } = pos.coords
    this.set({ status: 'on', message: null, fix: { lon: longitude, lat: latitude, accuracyM: accuracy, headingDeg: heading != null && Number.isFinite(heading) ? heading : null, at: pos.timestamp } })
  }

  private onError = (err: GeolocationPositionError) => {
    // 1 = the person or the browser refused. Anything else is a missed fix; keep watching.
    if (err.code === 1) {
      this.wanted = false
      this.pause()
      this.set({ status: 'denied', fix: null, message: 'Location is turned off for this site. Allow it in your browser or phone settings, then try again.' })
    } else {
      this.set({ ...this.state, status: this.state.fix ? 'on' : 'waiting', message: 'Still looking for a GPS signal. It works best under open sky.' })
    }
  }

  private set(next: GpsState) {
    this.state = next
    this.onChange(next)
  }
}
