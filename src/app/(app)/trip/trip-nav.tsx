'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/components/ui'

const LINKS = [
  ['/trip', 'Plan'],
  ['/trip/gear', 'Gear'],
  ['/trip/food', 'Food'],
  ['/trip/dose', 'Dose'],
] as const

/** The pages under Trip: the plan itself, and what the group is bringing. */
export function TripNav() {
  const pathname = usePathname()
  return (
    <nav aria-label="Trip pages" className="-mx-4 mb-5 overflow-x-auto px-4">
      <ul className="flex gap-1 border-b border-line">
        {LINKS.map(([href, label]) => {
          const active = pathname === href
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? 'page' : undefined}
                className={cn('block whitespace-nowrap border-b-2 px-3 py-2 text-sm font-semibold', active ? 'border-pine text-pine' : 'border-transparent text-muted hover:text-ink')}
              >
                {label}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
