/** Shown while a page's data loads, so a tap never looks like it did nothing. */
export default function Loading() {
  return (
    <div role="status" aria-label="Loading" className="animate-pulse space-y-4 py-2">
      <div className="h-8 w-48 rounded-lg bg-line/70" />
      <div className="h-4 w-72 max-w-full rounded bg-line/50" />
      <div className="h-28 rounded-xl bg-line/40" />
      <div className="h-28 rounded-xl bg-line/40" />
    </div>
  )
}
