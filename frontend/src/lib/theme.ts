export type ThemePref = 'DARK' | 'LIGHT' | 'SYSTEM'

export function resolve(pref: ThemePref): 'dark' | 'light' {
  if (pref === 'SYSTEM')
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
  return pref === 'LIGHT' ? 'light' : 'dark'
}

export function apply(pref: ThemePref) {
  document.documentElement.setAttribute('data-theme', resolve(pref))
  localStorage.setItem('theme', pref) // survives sign-out, feeds the boot script
}
