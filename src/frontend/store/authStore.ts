// =============================================================================
// GTV Media Sales — Store Zustand : Authentification
// Gère le token JWT et l'utilisateur connecté.
// persist middleware : survit au refresh de page (sessionStorage).
// =============================================================================

import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { AuthUser } from '../../api/types';

if (typeof window !== 'undefined') {
  window.localStorage.removeItem('gtv-auth');
  window.localStorage.removeItem('gtv_token');
}

interface AuthStore {
  user: AuthUser | null;
  token: string | null;
  isAuthenticated: boolean;
  login: (token: string, user: AuthUser) => void;
  logout: () => void;
}

export const useAuthStore = create<AuthStore>()(
  persist(
    (set) => ({
      user:            null,
      token:           null,
      isAuthenticated: false,

      login: (token, user) => {
        sessionStorage.setItem('gtv_token', token);
        localStorage.removeItem('gtv_token');
        set({ token, user, isAuthenticated: true });
      },

      logout: () => {
        sessionStorage.removeItem('gtv_token');
        localStorage.removeItem('gtv_token');
        set({ token: null, user: null, isAuthenticated: false });
      },
    }),
    {
      name: 'gtv-auth',
      storage: createJSONStorage(() => sessionStorage),
      // Ne persiste que le token et l'user, pas les fonctions
      partialize: (state) => ({ token: state.token, user: state.user, isAuthenticated: state.isAuthenticated }),
    }
  )
);
