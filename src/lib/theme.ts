import type { BusinessTheme } from '../db/types'

export function applyTheme(theme: BusinessTheme): void {
  const root = document.documentElement
  root.style.setProperty('--color-primary', theme.primaryColor)
  root.setAttribute('data-corner', theme.cornerStyle)
  root.setAttribute('data-density', theme.density)
}
