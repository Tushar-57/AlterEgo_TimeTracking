import React, { createContext, useContext, useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { clearSession, markSessionActive, setStoredAuthToken, getStoredAuthToken, clearStoredAuthToken } from '../utils/auth';
import { useTaskStore } from '../store/taskStore';
import { releaseTaskBoard } from '../store/taskBoardSync';
import { resetActiveTimer } from '../store/activeTimer';
import { resetFocus } from '../components/Focus/focusStore';

interface User {
  name?: string;
  email: string;
  onboardingCompleted: boolean; // Added onboardingCompleted
}

interface AuthContextType {
  error: { status: number; message: string } | null;
  clearError: () => void;
  isAuthenticated: boolean;
  login: (userData?: User, token?: string | null) => void;
  logout: () => void;
  loading: boolean;
  user: User | null;
  setOnboardingCompleted: (completed: boolean) => void;
  token: string | null;
}

const AuthContext = createContext<AuthContextType>({
  error: null,
  isAuthenticated: false,
  clearError: () => {},
  login: () => {},
  logout: () => {},
  loading: true,
  user: null,
  setOnboardingCompleted: () => {},
  token: null,
});

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
  const navigate = useNavigate();
  const [state, setState] = useState<{
    error: { status: number; message: string } | null;
    isAuthenticated: boolean;
    loading: boolean;
    user: User | null;
  }>({
    error: null,
    isAuthenticated: false,
    loading: true,
    user: null,
  });


  const login = (userData?: User, token?: string | null) => {
    markSessionActive();
    if (token) {
      setStoredAuthToken(token);
    }
    // Before anything renders, so one account never sees another's tasks.
    if (userData?.email) {
      useTaskStore.getState().adoptOwner(userData.email);
    }
    setState({
      isAuthenticated: true,
      loading: false,
      error: null,
      user: userData || null,
    });
  };

  const logout = () => {
    releaseTaskBoard(); // First: it needs the token that is about to be cleared.
    resetActiveTimer();
    resetFocus();
    clearSession();
    clearStoredAuthToken();
    fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
    }).catch((error) => {
      console.warn('Logout request failed:', error);
    });
    setState({
      isAuthenticated: false,
      loading: false,
      error: null,
      user: null,
    });
    navigate('/login', { replace: true });
  };

  const clearError = () => setState(prev => ({ ...prev, error: null }));

  const setOnboardingCompleted = (completed: boolean) => {
    setState(prev => ({
      ...prev,
      user: prev.user ? { ...prev.user, onboardingCompleted: completed } : null,
    }));
  };

  useEffect(() => {
    // On mount, validate session via cookie only
    const validateAuth = async (): Promise<boolean> => {
      const storedToken = getStoredAuthToken();
      // Signing in while this is still waiting puts a new token in place. Its
      // answer is about the old one, and must not sign them back out.
      const isStale = () => getStoredAuthToken() !== storedToken;
      const setUnauthenticatedState = () => {
        setState(prev => ({
          ...prev,
          loading: false,
          isAuthenticated: false,
          user: null,
          error: null,
        }));
        clearSession();
        // No redirect here. This runs on every page, the public ones included, and
        // sending everyone without a session to /login made /signup, /verify-email
        // and /forgot-password impossible to reach. The protected routes already
        // send signed-out visitors to /login themselves.
      };
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 8000);
        const headers: HeadersInit = {};
        if (storedToken) {
          headers['Authorization'] = `Bearer ${storedToken}`;
        }
        const response = await fetch('/api/auth/validate', {
          method: 'GET',
          credentials: 'include',
          signal: controller.signal,
          headers,
        });
        clearTimeout(timeoutId);
        if (isStale()) return false;
        if (response.status === 401 || response.status === 403) {
          // The server rejected this token; stop sending it.
          clearStoredAuthToken();
          setUnauthenticatedState();
          return false;
        }
        if (!response.ok) {
          throw new Error(`Auth validation failed with status ${response.status}`);
        }
        const data = await response.json() as { valid: boolean; user: User };
        if (data.valid === true) {
          useTaskStore.getState().adoptOwner(data.user.email);
          setState({
            isAuthenticated: true,
            loading: false,
            error: null,
            user: {
              email: data.user.email,
              name: data.user.name,
              onboardingCompleted: data.user.onboardingCompleted,
            },
          });
          return true;
        } else {
          setUnauthenticatedState();
          return false;
        }
      } catch {
        if (!isStale()) setUnauthenticatedState();
        return false;
      }
    };
    validateAuth();
    // Once, on load. useNavigate hands back a new function on every route change,
    // so depending on it re-validated on each navigation, and a check that started
    // before a login could land after it and sign the user straight back out.
  }, []);

  const token = getStoredAuthToken();
  const value = { ...state, login, logout, clearError, setOnboardingCompleted, token };

  return (
    <AuthContext.Provider value={value}>
      {state.loading ? <LoadingSpinner /> : children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);

export const LoadingSpinner = () => (
  <div className="flex justify-center items-center h-screen">
    <div className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-indigo-500"></div>
  </div>
);