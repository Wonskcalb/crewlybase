// Capacitor ships a static bundle — no container entrypoint to inject
// window.__ENV__ at runtime like docker-entrypoint.d/20-runtime-config.sh
// does for the web image. Bake the same config.js at build time instead.
import { writeFileSync } from 'node:fs'

// iOS Simulator shares the Mac's network, so localhost reaches the local
// Django dev server directly (unlike the Android emulator, which needs
// 10.0.2.2 instead).
const API_URL = process.env.MOBILE_API_URL ?? 'https://api.crewlybase.famelart.fr/api'

// Lock pinch-zoom for the Capacitor bundle only. index.html is shared with the
// web build, where `user-scalable=no` would be a real accessibility loss
// (Chrome honours it; Safari iOS ignores it). In a WKWebView it's honoured, and
// a stray pinch there zooms + pans the whole app permanently — the header slides
// under the status bar and every rect reads offset, which looks exactly like a
// broken safe-area layout.
const VIEWPORT = 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover'

writeFileSync(
  'dist/config.js',
  `window.__ENV__ = { API_URL: "${API_URL}" };\n` +
    `document.querySelector('meta[name=viewport]').content = "${VIEWPORT}";\n`,
)
