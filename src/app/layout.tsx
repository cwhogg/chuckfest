import type { Metadata, Viewport } from 'next'
import { Fraunces, Inter } from 'next/font/google'
import './globals.css'
import { siteOrigin } from '@/lib/site-url'

const inter = Inter({ variable: '--font-inter', subsets: ['latin'] })
const fraunces = Fraunces({ variable: '--font-fraunces', subsets: ['latin'], weight: ['500', '600', '700'] })

const PREVIEW_IMAGE = {
  url: '/media/landing-og?v=1',
  width: 1200,
  height: 630,
  alt: 'Chuckfest, the annual backpacking trip: a portrait of Chuck beside a tent under a Sierra ridge at night.',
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

export const viewport: Viewport = { themeColor: '#faf6f0' }

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={`${inter.variable} ${fraunces.variable} h-full antialiased`}>
      <body className="min-h-full">{children}</body>
    </html>
  )
}
