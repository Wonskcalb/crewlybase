import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { IonApp } from '@ionic/react'
import { isAuthenticated } from './lib/api'
import Landing from './pages/Landing'
import Login from './pages/Login'
import Register from './pages/Register'
import Dashboard from './pages/Dashboard'
import FestivalAdmin from './pages/FestivalAdmin'
import Account from './pages/Account'
import JoinAdmin from './pages/JoinAdmin'
import DevBar from './components/DevBar'
import ThemeProvider from './components/ThemeProvider'
import { ToastProvider } from './components/ui/Toast'

function PrivateRoute({ children }: { children: React.ReactNode }) {
  return isAuthenticated() ? <>{children}</> : <Navigate to="/login" replace />
}

export default function App() {
  return (
    <>
    {/* Outside IonApp on purpose: ion-app has `contain: layout`, which would
        make it the containing block for the bar's own `position: fixed`. */}
    {import.meta.env.DEV && <DevBar />}
    <IonApp>
    <ThemeProvider>
      <ToastProvider>
        <BrowserRouter>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route path="/login" element={<Login />} />
            <Route path="/register" element={<Register />} />
            <Route
              path="/dashboard"
              element={<PrivateRoute><Dashboard /></PrivateRoute>}
            />
            <Route
              path="/festivals/:id"
              element={<PrivateRoute><FestivalAdmin /></PrivateRoute>}
            />
            <Route
              path="/account"
              element={<PrivateRoute><Account /></PrivateRoute>}
            />
            <Route
              path="/join-admin"
              element={<PrivateRoute><JoinAdmin /></PrivateRoute>}
            />
          </Routes>
        </BrowserRouter>
      </ToastProvider>
    </ThemeProvider>
    </IonApp>
    </>
  )
}
