/**
 * Is this page from the version of the site that is live now?
 *
 * A browser tab left open keeps running the version it loaded. When a newer one is released,
 * the host still sends that tab's button presses to the old version, so an email sent from a
 * stale tab goes out with the old wording. Each build knows its own id (BUILD_ID, fixed when it
 * is built); /api/version answers with the id of whatever is live. If they differ, the tab is stale.
 */
export const BUILD_ID = process.env.NEXT_PUBLIC_BUILD_ID ?? 'dev'

/** True when the two ids name the same build, or when either is unknown (local development). */
export function sameBuild(mine: string | null | undefined, live: string | null | undefined): boolean {
  if (!mine || !live || mine === 'dev' || live === 'dev') return true
  return mine === live
}

/**
 * Ask the site which build is live. Resolves true when this page matches it. If the site cannot
 * be reached, the answer is true as well: the action about to run would fail for the same reason.
 */
export async function pageIsCurrent(): Promise<boolean> {
  try {
    const res = await fetch('/api/version', { cache: 'no-store' })
    if (!res.ok) return true
    const { build } = (await res.json()) as { build?: string }
    return sameBuild(BUILD_ID, build)
  } catch {
    return true
  }
}
