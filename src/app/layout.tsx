import type { Metadata, Viewport } from 'next'
import { National_Park, Public_Sans } from 'next/font/google'
import './globals.css'
import { siteOrigin } from '@/lib/site-url'

// Display: National Park, drawn from the routed-wood lettering on park trail signs. Text: Public Sans.
const display = National_Park({ variable: '--font-national-park', subsets: ['latin'] })
const body = Public_Sans({ variable: '--font-public-sans', subsets: ['latin'] })

const PREVIEW_IMAGE = {
  url: '/media/landing-og?v=3',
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
    <html lang="en" className={`${body.variable} ${display.variable} h-full antialiased`}>
      <body className="min-h-full">{children}</body>
    </html>
  )
}
