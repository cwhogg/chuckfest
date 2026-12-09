import { TripNav } from './trip-nav'

export default function TripLayout({ children }: LayoutProps<'/trip'>) {
  return (
    <>
      <TripNav />
      {children}
    </>
  )
}
