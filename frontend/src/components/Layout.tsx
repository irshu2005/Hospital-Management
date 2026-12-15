import { useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { ALL_ROLES, FRONT_DESK, type Role } from '../lib/types'
import { Button } from './ui'

type NavItem = { to: string; label: string; icon: string; roles: Role[] }

export const NAV: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: '▦', roles: ALL_ROLES },
  { to: '/patients', label: 'Patients', icon: '☺', roles: ALL_ROLES },
  { to: '/appointments', label: 'Appointments', icon: '◷', roles: ALL_ROLES },
  { to: '/admissions', label: 'Admissions', icon: '⌂', roles: ALL_ROLES },
  { to: '/beds', label: 'Wards & beds', icon: '▤', roles: ALL_ROLES },
  { to: '/bills', label: 'Billing', icon: '₹', roles: FRONT_DESK },
  { to: '/doctors', label: 'Doctors', icon: '✚', roles: ['Admin'] },
]

export function Layout() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const items = NAV.filter((n) => user && n.roles.includes(user.role))

  const doLogout = async () => {
    await logout()
    navigate('/login', { replace: true })
  }

  return (
    <div className="min-h-screen lg:flex">
      {open && <div className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden" onClick={() => setOpen(false)} aria-hidden />}
      <aside className={`fixed inset-y-0 left-0 z-40 flex w-64 flex-col bg-brand-900 text-brand-50 transition-transform lg:static lg:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}
        aria-label="Main navigation">
        <div className="flex items-center justify-between px-5 py-5">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white text-lg font-bold text-brand-700">✚</span>
            <div>
              <p className="font-semibold leading-tight text-white">HIMS</p>
              <p className="text-xs text-brand-100/70">City Care Hospital (demo)</p>
            </div>
          </div>
          <button type="button" className="rounded-md p-1 text-brand-100 hover:bg-white/10 lg:hidden" onClick={() => setOpen(false)} aria-label="Close navigation">✕</button>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto px-3 pb-4">
          {items.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.to === '/'} onClick={() => setOpen(false)}
              className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${isActive ? 'bg-white/15 font-medium text-white' : 'text-brand-100/80 hover:bg-white/10 hover:text-white'}`}>
              <span className="w-5 text-center" aria-hidden>{n.icon}</span>
              {n.to === '/appointments' && user?.role === 'Doctor' ? 'My appointments' : n.label}
            </NavLink>
          ))}
        </nav>
        <p className="px-5 pb-4 text-[11px] text-brand-100/50">Demo data only · not for clinical use</p>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur sm:px-6">
          <button type="button" className="rounded-md p-2 text-slate-600 hover:bg-slate-100 lg:hidden" onClick={() => setOpen(true)} aria-label="Open navigation">☰</button>
          <div className="flex-1" />
          <div className="flex items-center gap-3">
            <div className="text-right">
              <p className="text-sm font-medium text-slate-800">{user?.name}</p>
              <p className="text-xs text-slate-500">{user?.role}</p>
            </div>
            <Button variant="secondary" onClick={doLogout}>Log out</Button>
          </div>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
