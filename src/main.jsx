import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import AudiencePage from './pages/AudiencePage'
import './responsive.css'
const AdminLoginPage = React.lazy(() => import('./pages/admin/LoginPage'))
const AdminDashboardPage = React.lazy(() => import('./pages/admin/DashboardPage'))
const LifetimeStatsPage = React.lazy(() => import('./stats/LifetimeStats'))

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <React.Suspense fallback={<p role="status">Loading…</p>}>
      <Routes>
        {/* Public audience view — default landing page */}
        <Route path="/" element={<AudiencePage />} />

        {/* Public read-only lifetime stats dashboard */}
        <Route path="/stats" element={<LifetimeStatsPage />} />

        {/* Admin portal */}
        <Route path="/admin/login" element={<AdminLoginPage />} />
        <Route path="/admin/dashboard" element={<AdminDashboardPage />} />

        {/* Legacy redirect: /admin → /admin/login */}
        <Route path="/admin" element={<Navigate to="/admin/login" replace />} />

        {/* Catch-all → audience page */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      </React.Suspense>
    </BrowserRouter>
  </React.StrictMode>
)
