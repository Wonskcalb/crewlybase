import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { isAuthenticated } from './lib/api'
import Landing from './pages/Landing'
import Login from './pages/Login'
import Register from './pages/Register'
import Dashboard from './pages/Dashboard'
import FestivalAdmin from './pages/FestivalAdmin'
import Account from './pages/Account'
import JoinAdmin from './pages/JoinAdmin'
import DevBar from './components/DevBar'

function PrivateRoute({ children }: { children: React.ReactNode }) {
  return isAuthenticated() ? <>{children}</> : <Navigate to="/login" replace />
}

export default function App() {
  return (
    <BrowserRouter>
      {import.meta.env.DEV && <><DevBar /><div className="h-7" /></>}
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
  )
}
