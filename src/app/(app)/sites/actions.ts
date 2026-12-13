'use server'

import { revalidatePath } from 'next/cache'
import { memberOrThrow } from '@/server/session'
import { attempt } from '@/server/result'
import { audit, downvoteSite, getActiveTrip, removeDownvote, removeVote, voteForSite } from '@/server/trips'
import { addComment, deleteComment, getSite } from '@/server/sites'

export async function toggleVote(siteId: string, on: boolean) {
  return attempt(async () => {
    const member = await memberOrThrow()
    const trip = await getActiveTrip()
    if (!trip) throw new Error('No trip is being planned')
    const site = await getSite(siteId)
    if (!site) throw new Error('Unknown site')
    if (trip.siteId) throw new Error('The site has already been chosen')
    if (on) await voteForSite(member.id, trip.id, siteId)
    else await removeVote(member.id, trip.id, siteId)
    await audit(member.id, 'sites.vote', { siteId, siteName: site.name, voted: on })
    revalidatePath('/sites')
    revalidatePath(`/sites/${siteId}`)
    revalidatePath('/')
  })
}

/** Vote against a site with a reason, or (with `note` null) take that vote back. */
export async function voteAgainst(siteId: string, note: string | null) {
  return attempt(async () => {
    const member = await memberOrThrow()
    const trip = await getActiveTrip()
    if (!trip) throw new Error('No trip is being planned')
    const site = await getSite(siteId)
    if (!site) throw new Error('Unknown site')
    if (trip.siteId) throw new Error('The site has already been chosen')
    if (note === null) {
      await removeDownvote(member.id, trip.id, siteId)
      await audit(member.id, 'sites.downvote', { siteId, siteName: site.name, removed: true })
    } else {
      const reason = await downvoteSite(member.id, trip.id, siteId, String(note))
      await audit(member.id, 'sites.downvote', { siteId, siteName: site.name, note: reason })
    }
    revalidatePath('/sites')
    revalidatePath(`/sites/${siteId}`)
    revalidatePath('/')
  })
}

export async function postSiteComment(siteId: string, formData: FormData) {
  return attempt(async () => {
    const member = await memberOrThrow()
    if (!(await getSite(siteId))) throw new Error('Unknown site')
    await addComment(member.id, { siteId }, String(formData.get('body') ?? ''))
    revalidatePath(`/sites/${siteId}`)
  })
}

export async function removeComment(commentId: string, siteId: string) {
  return attempt(async () => {
    const member = await memberOrThrow()
    await deleteComment(member, commentId)
    revalidatePath(`/sites/${siteId}`)
  })
}
