import type { Metadata, Viewport } from 'next'
import { Public_Sans } from 'next/font/google'
import './globals.css'
import { siteOrigin } from '@/lib/site-url'

// One typeface throughout: Public Sans. Headings use it heavier and tighter (see globals.css).
const body = Public_Sans({ variable: '--font-public-sans', subsets: ['latin'] })

const PREVIEW_IMAGE = {
  url: '/media/landing-og?v=4',
  width: 1200,
  height: 630,
  alt: 'Chuckfest, the annual backpacking trip: a lit tent among pines under a crescent moon and a Sierra ridge at night.',
}

export const metadata: Metadata = {
  title: { default: 'Chuckfest', template: '%s · Chuckfest' },
  description: 'Planning the annual Chuckfest backpacking trip.',
  // Icons come from the files next to this one (icon.svg, favicon.ico, apple-icon.png).
  // The link-preview image is stored with the landing photos (see scripts/make-brand-images.mjs).
  metadataBase: new URL(siteOrigin()),
  // Lets the app be added to a phone's Home Screen. Signed-in pages link a personal version (see the (app) layout).
  manifest: '/api/app-manifest',
  openGraph: {
    type: 'website',
    siteName: 'Chuckfest',
    title: 'Chuckfest',
    description: 'Planning the annual Chuckfest backpacking trip.',
    images: [PREVIEW_IMAGE],
  },
  twitter: { card: 'summary_large_image', images: [PREVIEW_IMAGE] },
}

export const viewport: Viewport = { themeColor: '#f6f5f0' }

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={`${body.variable} h-full antialiased`}>
      <body className="min-h-full">{children}</body>
    </html>
  )
}
