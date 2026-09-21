// Capacitor ships a static bundle — no container entrypoint to inject
// window.__ENV__ at runtime like docker-entrypoint.d/20-runtime-config.sh
// does for the web image. Bake the same config.js at build time instead.
import { writeFileSync } from 'node:fs'

// iOS Simulator shares the Mac's network, so localhost reaches the local
// Django dev server directly (unlike the Android emulator, which needs
// 10.0.2.2 instead).
const API_URL = process.env.MOBILE_API_URL ?? 'https://api.crewlybase.famelart.fr/api'
writeFileSync('dist/config.js', `window.__ENV__ = { API_URL: "${API_URL}" };\n`)
