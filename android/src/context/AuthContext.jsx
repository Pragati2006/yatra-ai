import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  getAuthMe,
  getStoredAuthToken,
  hydrateAuthAiConsent,
  logoutUser,
  setMobileAuthUserId,
  subscribeAuthInvalidation,
} from '../services/api';
import {
  getStoredUser,
  setStoredUser,
  removeStoredUser,
} from '../utils/storage';

export function deriveDisplayName(user) {
  if (!user || typeof user !== 'object') return 'Pilgrim Devotee';
  const explicit =
    user.name ||
    user.full_name ||
    user.preferences?.name ||
    user.preferences?.full_name;
  if (explicit && String(explicit).trim()) {
    return String(explicit).trim();
  }
  const email = String(user.email || '').trim();
  if (email && email.includes('@')) {
    const local = email.split('@')[0].replace(/[._-]+/g, ' ').trim();
    if (local) {
      return local
        .split(/\s+/)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
    }
  }
  return 'Pilgrim Devotee';
}

export function normalizeAuthUser(rawUser, fallbackUser = null) {
  if (!rawUser || typeof rawUser !== 'object') return null;
  const email = rawUser.email || (fallbackUser && fallbackUser.email) || '';
  // Never merge cached details belonging to a different account
  const safeFallback =
    fallbackUser &&
    (!email || !fallbackUser.email || String(fallbackUser.email).toLowerCase() === String(email).toLowerCase())
      ? fallbackUser
      : null;

  const merged = {
    ...(safeFallback || {}),
    ...rawUser,
    email,
  };
  return {
    ...merged,
    name: deriveDisplayName(merged),
    role: merged.role || 'Devotee Pilgrim (Verified)',
    authenticatedAt: merged.authenticatedAt || merged.created_at || new Date().toISOString(),
  };
}

const AuthContext = createContext({
  user: null,
  hasToken: false,
  isAuthenticated: false,
  isHydrating: true,
  refreshAuth: async () => null,
  signInWithUser: async () => {},
  signOut: async () => {},
});

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [hasToken, setHasToken] = useState(false);
  const [isHydrating, setIsHydrating] = useState(true);
  const mountedRef = useRef(true);
  const inflightRef = useRef(null);

  const applyUnauthenticated = useCallback(async () => {
    await setMobileAuthUserId(null);
    await removeStoredUser();
    if (mountedRef.current) {
      setUser(null);
      setHasToken(false);
    }
  }, []);

  const refreshAuth = useCallback(async ({ silent = false } = {}) => {
    if (inflightRef.current) {
      return inflightRef.current;
    }

    const promise = (async () => {
      if (!silent && mountedRef.current) {
        setIsHydrating(true);
      }
      try {
        const token = await getStoredAuthToken();
        const cached = await getStoredUser();

        if (!token) {
          if (cached) {
            await removeStoredUser();
          }
          if (mountedRef.current) {
            setUser(null);
            setHasToken(false);
          }
          return null;
        }

        if (mountedRef.current) {
          setHasToken(true);
          if (cached && cached.email) {
            setUser(normalizeAuthUser(cached));
          }
        }

        try {
          const me = await getAuthMe();
          if (me?.authenticated && me?.user) {
            const normalized = normalizeAuthUser(me.user, cached);
            await setMobileAuthUserId(normalized?.user_id || null);
            await setStoredUser(normalized);
            await hydrateAuthAiConsent(me.user, me.ai_disclosure_consent);
            if (mountedRef.current) {
              setHasToken(true);
              setUser(normalized);
            }
            return normalized;
          }
          if (me && me.authenticated === false) {
            await applyUnauthenticated();
            return null;
          }
        } catch (err) {
          if (err?.status === 401 || err?.authInvalidated) {
            await applyUnauthenticated();
            return null;
          }
          // Transient offline/cold-start failure: preserve valid cached user for existing token
          if (cached && cached.email && mountedRef.current) {
            const fallbackNormalized = normalizeAuthUser(cached);
            setUser(fallbackNormalized);
            return fallbackNormalized;
          }
        }
        return cached ? normalizeAuthUser(cached) : null;
      } finally {
        if (mountedRef.current) {
          setIsHydrating(false);
        }
        inflightRef.current = null;
      }
    })();

    inflightRef.current = promise;
    return promise;
  }, [applyUnauthenticated]);

  useEffect(() => {
    mountedRef.current = true;
    refreshAuth();

    const unsubInvalidation = subscribeAuthInvalidation(() => {
      if (mountedRef.current) {
        setUser(null);
        setHasToken(false);
        setIsHydrating(false);
      }
    });

    return () => {
      mountedRef.current = false;
      unsubInvalidation();
    };
  }, [refreshAuth]);

  const signInWithUser = useCallback(async (rawUser, aiConsentStatus = null) => {
    const normalized = normalizeAuthUser(rawUser);
    if (normalized) {
      await setMobileAuthUserId(normalized.user_id || null);
      await setStoredUser(normalized);
      if (normalized.user_id) {
        await hydrateAuthAiConsent(normalized, aiConsentStatus);
      }
    }
    if (mountedRef.current) {
      setHasToken(Boolean(normalized));
      setUser(normalized);
      setIsHydrating(false);
    }
    return normalized;
  }, []);

  const signOut = useCallback(async () => {
    try {
      await logoutUser();
    } catch {
      // invalidateSessionLocally inside logoutUser handles local cleanup even offline
    } finally {
      await removeStoredUser();
      if (mountedRef.current) {
        setUser(null);
        setHasToken(false);
        setIsHydrating(false);
      }
    }
  }, []);

  const isAuthenticated = Boolean(hasToken && user);

  return (
    <AuthContext.Provider
      value={{
        user,
        hasToken,
        isAuthenticated,
        isHydrating,
        refreshAuth,
        signInWithUser,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}

export default AuthContext;

