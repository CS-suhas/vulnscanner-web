import { Loader2, LogIn, Shield, ShieldAlert } from 'lucide-react';
import { UserManager, WebStorageStateStore, type User } from 'oidc-client-ts';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { AuthConfigResponse, UserInfoResponse } from '../api/generated/model';
import { apiFetch, setAuthTokenProvider } from '../api/mutator';

export interface AuthContextValue {
  oidcEnabled: boolean;
  isAuthenticated: boolean;
  user: UserInfoResponse | null;
  vulnfixerUrl: string;
  login: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  oidcEnabled: false,
  isAuthenticated: true,
  user: null,
  vulnfixerUrl: '',
  login: async () => {},
  logout: async () => {},
});

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}

const CALLBACK_PATH = '/auth/callback';

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [config, setConfig] = useState<AuthConfigResponse | null>(null);
  const [oidcUser, setOidcUser] = useState<User | null>(null);
  const [me, setMe] = useState<UserInfoResponse | null>(null);
  const managerRef = useRef<UserManager | null>(null);
  const tokenRef = useRef<string | null>(null);

  useEffect(() => {
    setAuthTokenProvider(() => tokenRef.current);
  }, []);

  const fetchCurrentUser = useCallback(async () => {
    try {
      const resp = await apiFetch<{ data: UserInfoResponse; status: number }>('/api/auth/me');
      if (resp.status === 200) {
        setMe(resp.data);
      }
    } catch {
      setMe(null);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      try {
        const resp = await apiFetch<{ data: AuthConfigResponse; status: number }>('/api/auth/config');
        const cfg = resp.data;
        if (cancelled) return;
        setConfig(cfg);

        if (!cfg.enabled || !cfg.issuer_url || !cfg.client_id) {
          tokenRef.current = null;
          await fetchCurrentUser();
          if (!cancelled) setLoading(false);
          return;
        }

        const manager = new UserManager({
          authority: cfg.issuer_url,
          client_id: cfg.client_id,
          redirect_uri: `${window.location.origin}${CALLBACK_PATH}`,
          post_logout_redirect_uri: window.location.origin,
          response_type: 'code',
          scope: 'openid profile email',
          automaticSilentRenew: true,
          userStore: new WebStorageStateStore({ store: window.sessionStorage }),
        });
        managerRef.current = manager;

        manager.events.addUserLoaded((loaded) => {
          tokenRef.current = loaded.access_token;
          setOidcUser(loaded);
          void fetchCurrentUser();
        });
        manager.events.addUserUnloaded(() => {
          tokenRef.current = null;
          setOidcUser(null);
          setMe(null);
        });

        let user: User | null = null;
        if (window.location.pathname === CALLBACK_PATH) {
          user = await manager.signinRedirectCallback();
          const returnTo =
            typeof user.state === 'object' && user.state !== null && 'returnTo' in user.state
              ? String((user.state as { returnTo?: string }).returnTo || '/')
              : '/';
          window.history.replaceState({}, '', returnTo);
        } else {
          user = await manager.getUser();
          if (user && user.expired) {
            try {
              user = await manager.signinSilent();
            } catch {
              user = null;
            }
          }
        }

        if (cancelled) return;
        if (user && !user.expired) {
          tokenRef.current = user.access_token;
          setOidcUser(user);
          await fetchCurrentUser();
        }
        setLoading(false);
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Failed to initialize authentication.');
        setLoading(false);
      }
    }

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, [fetchCurrentUser]);

  const login = useCallback(async () => {
    const manager = managerRef.current;
    if (!manager) return;
    await manager.signinRedirect({
      state: { returnTo: window.location.pathname + window.location.search },
    });
  }, []);

  const logout = useCallback(async () => {
    const manager = managerRef.current;
    tokenRef.current = null;
    setOidcUser(null);
    setMe(null);
    if (manager) {
      await manager.signoutRedirect();
    }
  }, []);

  const oidcEnabled = Boolean(config?.enabled);
  const isAuthenticated = !oidcEnabled || Boolean(oidcUser && !oidcUser.expired);
  const vulnfixerUrl = config?.vulnfixer_url ?? '';

  const value = useMemo<AuthContextValue>(
    () => ({
      oidcEnabled,
      isAuthenticated,
      user: me,
      vulnfixerUrl,
      login,
      logout,
    }),
    [oidcEnabled, isAuthenticated, me, vulnfixerUrl, login, logout],
  );

  if (loading) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#F7F7F5] text-zinc-700">
        <div className="flex items-center gap-2 text-xs">
          <Loader2 className="h-4 w-4 animate-spin text-zinc-900" />
          Initializing session...
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#F7F7F5] p-6">
        <div className="w-full max-w-md rounded-lg border border-red-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-2 text-sm font-semibold text-red-700">
            <ShieldAlert className="h-4 w-4" />
            Authentication Error
          </div>
          <p className="mt-2 text-xs text-zinc-600">{error}</p>
          <button
            type="button"
            onClick={() => window.location.assign('/')}
            className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (oidcEnabled && !isAuthenticated) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-[#F7F7F5] p-6">
        <div className="w-full max-w-sm rounded-lg border border-zinc-200 bg-white p-6 shadow-sm">
          <div className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-zinc-900" strokeWidth={2.25} />
            <h1 className="text-base font-semibold tracking-tight text-zinc-900">VulnScanner</h1>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-zinc-600">
            Sign in with your organization&apos;s Keycloak account to run vulnerability scans and manage scan reports.
          </p>
          <button
            type="button"
            onClick={() => void login()}
            className="mt-5 flex w-full items-center justify-center gap-2 rounded-md bg-zinc-900 px-4 py-2 text-xs font-medium text-white transition hover:bg-zinc-800"
          >
            <LogIn className="h-3.5 w-3.5" />
            Sign in with SSO
          </button>
        </div>
      </div>
    );
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
