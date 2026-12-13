import { openedFromHomeScreen } from './sign-in-code'
import { isAppleMobile } from './trip-map'

/**
 * Notifications on this device, from the browser's side (the server's side is src/server/push.ts).
 *
 * - unsupported: this browser cannot show them
 * - needs-home-screen: an iPhone or iPad in a browser tab; they only work in the Home Screen app
 * - blocked: the person said no, and only they can undo that, in the device's settings
 * - off / on: whether this device is signed up
 */
export type PushState = 'unsupported' | 'needs-home-screen' | 'blocked' | 'off' | 'on'

/** What the server answers when a device is saved or forgotten. */
type Saved = { ok: boolean }
export type SavePush = (device: unknown, installed: boolean) => Promise<Saved>
export type RemovePush = (endpoint: string) => Promise<Saved>

/** Remembers that the person turned notifications on here, so a lost sign-up is quietly repaired, and one they turned off is not. */
const WANTED = 'cf-push'
const CHECKED = 'cf-push-checked'
const DAY = 86_400_000

const recall = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
const remember = (key: string, value: string | null) => {
  try {
    if (value == null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    // Private browsing: nothing is remembered, and nothing breaks.
  }
}

export function pushSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

const toBytes = (key: string) => Uint8Array.from(atob(key.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
const toKey = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

/** The service worker that receives notifications (public/sw.js), once it is running. Null if it never comes up. */
async function worker(): Promise<ServiceWorkerRegistration | null> {
  try {
    const existing = await navigator.serviceWorker.getRegistration('/')
    // An app left open since before notifications existed has the old worker: fetch the current one first.
    if (existing) await existing.update().catch(() => undefined)
    else await navigator.serviceWorker.register('/sw.js', { scope: '/' })
    return await Promise.race([navigator.serviceWorker.ready, new Promise<null>((resolve) => setTimeout(() => resolve(null), 10_000))])
  } catch {
    return null
  }
}

export async function readPushState(): Promise<PushState> {
  if (!pushSupported()) return isAppleMobile(navigator.userAgent, navigator.maxTouchPoints) && !openedFromHomeScreen() ? 'needs-home-screen' : 'unsupported'
  if (Notification.permission === 'denied') return 'blocked'
  if (Notification.permission !== 'granted') return 'off'
  const registration = await navigator.serviceWorker.getRegistration('/').catch(() => undefined)
  const signedUp = await registration?.pushManager.getSubscription().catch(() => null)
  return signedUp ? 'on' : 'off'
}

/** True when the person has not been asked yet on this device, so asking will show the phone's own question. */
export function pushNotAskedYet(): boolean {
  return pushSupported() && Notification.permission === 'default'
}

/** Sign this device up with the delivery service and tell the server. A sign-up made with an old key is replaced. */
async function signUp(publicKey: string, save: SavePush): Promise<boolean> {
  const registration = await worker()
  if (!registration) return false
  let current = await registration.pushManager.getSubscription()
  const madeWith = current?.options.applicationServerKey
  if (current && madeWith && toKey(madeWith) !== publicKey) {
    await current.unsubscribe()
    current = null
  }
  current ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(publicKey) })
  const saved = await save(current.toJSON(), openedFromHomeScreen())
  return saved.ok
}

/**
 * Turn notifications on for this device. Call it straight from a tap: a phone only shows its
 * "Allow notifications?" question in answer to one.
 */
export async function turnOnPush(publicKey: string, save: SavePush): Promise<'on' | 'blocked' | 'failed'> {
  try {
    const answer = await Notification.requestPermission()
    if (answer !== 'granted') return answer === 'denied' ? 'blocked' : 'failed'
    if (!(await signUp(publicKey, save))) return 'failed'
    remember(WANTED, 'on')
    remember(CHECKED, String(Date.now()))
    return 'on'
  } catch {
    return 'failed'
  }
}

export async function turnOffPush(remove: RemovePush): Promise<void> {
  remember(WANTED, null)
  if (!pushSupported()) return
  try {
    const registration = await navigator.serviceWorker.getRegistration('/')
    const current = await registration?.pushManager.getSubscription()
    if (!current) return
    await remove(current.endpoint).catch(() => undefined)
    await current.unsubscribe()
  } catch {
    // Nothing more to do: the server forgets a device the first time a notification to it bounces.
  }
}

/**
 * Once a day, on a device where notifications were turned on: make sure the sign-up is still
 * there and the server still has it. Phones drop sign-ups now and then without saying so.
 */
export async function keepPushFresh(publicKey: string, save: SavePush): Promise<void> {
  if (!pushSupported() || Notification.permission !== 'granted' || recall(WANTED) !== 'on') return
  if (Date.now() - Number(recall(CHECKED) ?? 0) < DAY) return
  try {
    if (await signUp(publicKey, save)) remember(CHECKED, String(Date.now()))
  } catch {
    // Tried again on the next visit.
  }
}
