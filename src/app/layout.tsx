import type { Metadata, Viewport } from 'next'
import { Fraunces, Inter } from 'next/font/google'
import './globals.css'
import { siteOrigin } from '@/lib/site-url'

const inter = Inter({ variable: '--font-inter', subsets: ['latin'] })
const fraunces = Fraunces({ variable: '--font-fraunces', subsets: ['latin'], weight: ['500', '600', '700'] })

export const metadata: Metadata = {
  title: { default: 'ChuckFest', template: '%s · ChuckFest' },
  description: 'Planning the annual ChuckFest backpacking trip.',
  // Icons and the link-preview image come from the files next to this one
  // (icon.svg, favicon.ico, apple-icon.png, opengraph-image.png).
  metadataBase: new URL(siteOrigin()),
  openGraph: {
    type: 'website',
    siteName: 'ChuckFest',
    title: 'ChuckFest',
    description: 'Planning the annual ChuckFest backpacking trip.',
  },
  twitter: { card: 'summary_large_image' },
}

export const viewport: Viewport = { themeColor: '#faf6f0' }

export default function RootLayout({ children }: LayoutProps<'/'>) {
  return (
    <html lang="en" className={`${inter.variable} ${fraunces.variable} h-full antialiased`}>
      <body className="min-h-full">{children}</body>
    </html>
  )
}
