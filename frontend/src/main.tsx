import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { setupIonicReact } from '@ionic/react'
import './index.css'
import './i18n'
import App from './App.tsx'

// No forced mode: Ionic auto-detects iOS vs Android (Capacitor.getPlatform())
// and gives each its native look — matters once Android ships too.
setupIonicReact()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
