import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import AudiencePage from './pages/AudiencePage'
import './responsive.css'
import './theme.css'
const AdminLoginPage = React.lazy(() => import('./pages/admin/LoginPage'))
const AdminDashboardPage = React.lazy(() => import('./pages/admin/DashboardPage'))
const Scorecards=React.lazy(()=>import('./cards/Scorecards'))
const Players=React.lazy(()=>import('./stats/Players'))
const LifetimeStatsPage = React.lazy(() => import('./stats/LifetimeStats'))
const RatingLeaderboard = React.lazy(() => import('./stats/RatingLeaderboard'))

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <React.Suspense fallback={<p role="status">Loading…</p>}>
      <Routes>
        {/* Public audience view — default landing page */}
        <Route path="/" element={<AudiencePage />} />

        {/* Public read-only lifetime stats dashboard */}
        <Route path="/players/:id?" element={<Players/>}/>
        <Route path="/matches/:id?" element={<Scorecards/>}/>
        <Route path="/stats" element={<LifetimeStatsPage />} />
        <Route path="/leaderboard" element={<RatingLeaderboard />} />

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
