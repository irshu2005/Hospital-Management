import { useQuery, useQueryClient } from '@tanstack/react-query'
import { createContext, useContext, type ReactNode } from 'react'
import { api, ApiError } from '../lib/api'
import type { Me, Role } from '../lib/types'

type AuthState = {
  user: Me | null
  loading: boolean
  login: (email: string, password: string) => Promise<void>
  logout: () => Promise<void>
  hasRole: (...roles: Role[]) => boolean
}

const AuthContext = createContext<AuthState | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient()
  const me = useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return await api.get<Me>('/auth/me')
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null
        throw e
      }
    },
    staleTime: 5 * 60_000,
    retry: false,
  })

  const user = me.data ?? null

  // Drop every cached query except the session itself: clearing ['me'] would detach the observer above.
  const switchUser = (next: Me | null) => {
    qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' })
    qc.setQueryData(['me'], next)
  }

  const value: AuthState = {
    user,
    loading: me.isLoading,
    login: async (email, password) => switchUser(await api.post<Me>('/auth/login', { email, password })),
    logout: async () => {
      await api.post('/auth/logout')
      switchUser(null)
    },
    hasRole: (...roles) => !!user && roles.includes(user.role),
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
