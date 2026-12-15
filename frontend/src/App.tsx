import type { ReactNode } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useAuth } from './auth/AuthContext'
import { Layout } from './components/Layout'
import { EmptyState, Loading } from './components/ui'
import { FRONT_DESK, type Role } from './lib/types'
import { AdmissionsPage } from './pages/AdmissionsPage'
import { AppointmentsPage } from './pages/AppointmentsPage'
import { BedBoardPage } from './pages/BedBoardPage'
import { BillDetailPage } from './pages/BillDetailPage'
import { BillsPage } from './pages/BillsPage'
import { ConsultationPage } from './pages/ConsultationPage'
import { DashboardPage } from './pages/DashboardPage'
import { DischargePage } from './pages/DischargePage'
import { DoctorsPage } from './pages/DoctorsPage'
import { LoginPage } from './pages/LoginPage'
import { PatientProfilePage } from './pages/PatientProfilePage'
import { PatientsPage } from './pages/PatientsPage'

function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <Loading label="Checking session…" />
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />
  return <>{children}</>
}

function RequireRole({ roles, children }: { roles: Role[]; children: ReactNode }) {
  const { hasRole } = useAuth()
  return hasRole(...roles) ? <>{children}</> : <EmptyState title="Not available for your role" message="Ask an administrator if you need access." />
}

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth><Layout /></RequireAuth>}>
        <Route index element={<DashboardPage />} />
        <Route path="patients" element={<PatientsPage />} />
        <Route path="patients/:id" element={<PatientProfilePage />} />
        <Route path="appointments" element={<AppointmentsPage />} />
        <Route path="appointments/:id" element={<ConsultationPage />} />
        <Route path="admissions" element={<AdmissionsPage />} />
        <Route path="admissions/:id/discharge" element={<DischargePage />} />
        <Route path="beds" element={<BedBoardPage />} />
        <Route path="doctors" element={<RequireRole roles={['Admin']}><DoctorsPage /></RequireRole>} />
        <Route path="bills" element={<RequireRole roles={FRONT_DESK}><BillsPage /></RequireRole>} />
        <Route path="bills/:id" element={<RequireRole roles={FRONT_DESK}><BillDetailPage /></RequireRole>} />
        <Route path="*" element={<EmptyState title="Page not found" message="The page you are looking for does not exist." />} />
      </Route>
    </Routes>
  )
}
