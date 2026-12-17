import React, { createContext, useContext, useEffect, useState } from "react";
import { apiFetch, tokenStore } from "../api/client";

export interface AuthUser {
  id: string;
  email: string;
  full_name: string;
  is_superuser: boolean;
  roles: string[];
  permissions: string[];
  scopes: Record<string, string[]>;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
  hasPermission: (code: string) => boolean;
  hasScope: (scopeType: "warehouse" | "department", id: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!tokenStore.getAccess()) {
      setLoading(false);
      return;
    }
    apiFetch<AuthUser>("/auth/me")
      .then(setUser)
      .catch(() => tokenStore.clear())
      .finally(() => setLoading(false));
  }, []);

  const login = async (email: string, password: string) => {
    const res = await apiFetch<{ access_token: string; refresh_token: string; user: AuthUser }>(
      "/auth/login",
      { method: "POST", body: JSON.stringify({ email, password }) }
    );
    tokenStore.set(res.access_token, res.refresh_token);
    setUser(res.user);
  };

  const logout = () => {
    tokenStore.clear();
    setUser(null);
  };

  const hasPermission = (code: string) =>
    Boolean(user && (user.is_superuser || user.permissions.includes(code)));

  const hasScope = (scopeType: "warehouse" | "department", id: string) =>
    Boolean(user && (user.is_superuser || user.scopes[scopeType]?.includes(id)));

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, hasPermission, hasScope }}>
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}

export const PermissionGate: React.FC<{
  permission: string;
  fallback?: React.ReactNode;
  children: React.ReactNode;
}> = ({ permission, fallback = null, children }) => {
  const { hasPermission } = useAuth();
  return hasPermission(permission) ? <>{children}</> : <>{fallback}</>;
};
