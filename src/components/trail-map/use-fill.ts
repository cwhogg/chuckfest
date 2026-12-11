import { useEffect, type RefObject } from 'react'

/**
 * Lets a map fill the screen below whatever sits above it (the page header, a note, the admin
 * tabs). It measures where `anchor` starts and publishes that as the CSS variable `--map-top`
 * on it, which the map's own classes use for their position and height.
 */
export function useFillBelow(anchor: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const node = anchor.current
    if (!node) return
    const measure = () => node.style.setProperty('--map-top', `${Math.round(node.getBoundingClientRect().top + window.scrollY)}px`)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(document.body)
    window.addEventListener('resize', measure)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [anchor])
}

/** Classes for a map that fills the space `useFillBelow` measured: edge to edge on a phone, a rounded panel on wider screens. */
export const FILL_CLASSES =
  'fixed inset-x-0 bottom-[calc(57px+env(safe-area-inset-bottom))] top-[var(--map-top,10.5rem)] isolate sm:relative sm:inset-auto sm:h-[calc(100dvh-var(--map-top,12rem)-2rem)] sm:min-h-[26rem] sm:overflow-hidden sm:rounded-xl sm:border sm:border-line'
