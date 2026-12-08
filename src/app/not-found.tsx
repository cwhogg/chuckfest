import Link from 'next/link'

export const metadata = { title: 'Page not found' }

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10">
      <h1 className="text-3xl font-bold">No trail here</h1>
      <p className="mt-3 text-[17px] text-ink/80">That page does not exist, or it was moved. The site or item you were looking for may have been removed.</p>
      <Link href="/" className="mt-6 inline-flex h-11 w-fit items-center rounded-lg bg-pine px-5 font-semibold text-card hover:bg-pine/90">
        Go to the home page
      </Link>
    </main>
  )
}
