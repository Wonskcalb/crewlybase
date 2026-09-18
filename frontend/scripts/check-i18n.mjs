// Fails CI if the locale files drift out of sync: every key present in one
// language must exist in the other. English is the source of truth.
import en from '../src/i18n/en.json' with { type: 'json' }
import fr from '../src/i18n/fr.json' with { type: 'json' }

// i18next plural/ordinal suffixes vary by language (en ordinal has one/two/few/
// other, fr has one/other), so compare on the base key, not the suffixed leaf.
const PLURAL = /(_ordinal)?_(zero|one|two|few|many|other)$/

function flatKeys(obj, prefix = '') {
  return Object.entries(obj).flatMap(([k, v]) => {
    const key = prefix ? `${prefix}.${k}` : k
    return v && typeof v === 'object' ? flatKeys(v, key) : [key.replace(PLURAL, '')]
  })
}

const enKeys = new Set(flatKeys(en))
const frKeys = new Set(flatKeys(fr))

const missingInFr = [...enKeys].filter(k => !frKeys.has(k))
const missingInEn = [...frKeys].filter(k => !enKeys.has(k))

if (missingInFr.length || missingInEn.length) {
  if (missingInFr.length) console.error('Missing in fr.json:', missingInFr)
  if (missingInEn.length) console.error('Missing in en.json (extra fr keys):', missingInEn)
  process.exit(1)
}

console.log(`i18n OK — ${enKeys.size} keys in sync (en, fr)`)
