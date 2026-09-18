import i18n from './index'

// Single source of truth for switching UI language: updates i18next (which the
// LanguageDetector persists to localStorage `lang`), so `Accept-Language` on the
// next API call and the whole UI flip together.
export function setLanguage(lang: string) {
  i18n.changeLanguage(lang)
}
