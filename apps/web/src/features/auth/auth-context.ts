import { createContext, useContext } from 'react';
import type { AuthSession, LoginInput } from '@po/contracts';

interface AuthContextValue {
  session: AuthSession | null;
  loading: boolean;
  verificationError: string | null;
  verificationWarning: string | null;
  checking: boolean;
  checkSession: () => Promise<void>;
  login: (input: LoginInput) => Promise<void>;
  logout: () => Promise<void>;
}
export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth() {
  const value = useContext(AuthContext);
  if (!value) throw new Error('AuthProvider is required');
  return value;
}
