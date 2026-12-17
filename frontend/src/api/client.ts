export const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "/api/v1";

const ACCESS_SESSION_KEY = "warden_access_token";
let inMemoryAccessToken: string | null =
  typeof sessionStorage !== "undefined" ? sessionStorage.getItem(ACCESS_SESSION_KEY) : null;

export const tokenStore = {
  getAccess: () => inMemoryAccessToken,
  setAccess: (access: string) => {
    inMemoryAccessToken = access;
    try {
      sessionStorage.setItem(ACCESS_SESSION_KEY, access);
    } catch {
      /* ignore private mode storage errors */
    }
  },
  // Backward-compatible helper (refresh token is now stored in an HttpOnly cookie by FastAPI)
  set: (access: string, _refresh?: string) => {
    tokenStore.setAccess(access);
  },
  clear: () => {
    inMemoryAccessToken = null;
    try {
      sessionStorage.removeItem(ACCESS_SESSION_KEY);
    } catch {
      /* ignore */
    }
  },
};

async function tryRefresh(): Promise<string | null> {
  const res = await fetch(`${API_BASE}/auth/refresh`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  if (!res.ok) {
    tokenStore.clear();
    return null;
  }
  const data = await res.json();
  tokenStore.setAccess(data.access_token);
  return data.access_token;
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const isFormData = init.body instanceof FormData;
  const makeRequest = (token: string | null) =>
    fetch(`${API_BASE}${path}`, {
      ...init,
      credentials: "include",
      headers: {
        ...(isFormData ? {} : { "Content-Type": "application/json" }),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init.headers,
      },
    });

  let res = await makeRequest(tokenStore.getAccess());
  if (res.status === 401 && path !== "/auth/login" && path !== "/auth/signup") {
    const newAccess = await tryRefresh();
    if (newAccess) res = await makeRequest(newAccess);
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(err.detail || "Request failed");
  }
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

export const wardenApi = {
  async checkReady(): Promise<boolean> {
    try {
      const root = API_BASE.replace(/\/api\/v1\/?$/, "");
      const res = await fetch(`${root}/health/ready`, { credentials: "include" });
      return res.ok;
    } catch {
      return false;
    }
  },
  bootstrapStatus: () => apiFetch<{ needs_super_admin: boolean }>("/auth/bootstrap-status"),
  signup: (body: { org_name: string; full_name: string; email: string; password: string; invite_token?: string }) =>
    apiFetch<{ access_token: string; user: unknown }>("/auth/signup", { method: "POST", body: JSON.stringify(body) }),
  login: (body: { email: string; password: string }) =>
    apiFetch<{ access_token: string; user: unknown }>("/auth/login", { method: "POST", body: JSON.stringify(body) }),
  logout: () => apiFetch<void>("/auth/logout", { method: "POST" }),
  me: () => apiFetch<{
    id: string;
    email: string;
    full_name: string;
    org_name: string;
    team_name: string;
    is_superuser: boolean;
    roles: string[];
    permissions: string[];
  }>("/auth/me"),
  createEmployee: (body: Record<string, unknown>) =>
    apiFetch<unknown>("/shifts/employees", { method: "POST", body: JSON.stringify(body) }),
  updateEmployee: (id: string, body: Record<string, unknown>) =>
    apiFetch<unknown>(`/shifts/employees/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  deleteEmployee: (id: string) =>
    apiFetch<void>(`/shifts/employees/${id}`, { method: "DELETE" }),
  createShift: (body: Record<string, unknown>) =>
    apiFetch<unknown>("/shifts/types", { method: "POST", body: JSON.stringify(body) }),
  toggleShift: (id: string) =>
    apiFetch<unknown>(`/shifts/types/${id}/toggle`, { method: "PATCH" }),
  createLeave: (body: Record<string, unknown>) =>
    apiFetch<unknown>("/shifts/leaves", { method: "POST", body: JSON.stringify(body) }),
  reviewLeave: (id: string, status: "APPROVED" | "REJECTED") =>
    apiFetch<unknown>(`/shifts/leaves/${id}`, { method: "PATCH", body: JSON.stringify({ status }) }),
  createClaim: (body: Record<string, unknown>) =>
    apiFetch<unknown>("/shifts/claims", { method: "POST", body: JSON.stringify(body) }),
  reviewClaim: (id: string, status: "APPROVED" | "REJECTED" | "SETTLED") =>
    apiFetch<unknown>(`/shifts/claims/${id}`, { method: "PATCH", body: JSON.stringify({ status }) }),
  createItem: (body: Record<string, unknown>) =>
    apiFetch<unknown>("/inventory/items", { method: "POST", body: JSON.stringify(body) }),
  updateItem: (id: string, body: Record<string, unknown>) =>
    apiFetch<unknown>(`/inventory/items/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  postMove: (body: Record<string, unknown>) =>
    apiFetch<unknown>("/inventory/moves", { method: "POST", body: JSON.stringify(body) }),
  listUsers: () => apiFetch<unknown[]>("/rbac/users"),
  getOrgTree: () => apiFetch<{ tree: Record<string, unknown[]>; total_users: number }>("/rbac/org-tree"),
  listInvites: () => apiFetch<unknown[]>("/rbac/invites"),
  createInvite: (body: Record<string, unknown>) =>
    apiFetch<unknown>("/rbac/invites", { method: "POST", body: JSON.stringify(body) }),
  revokeInvite: (id: string) => apiFetch<unknown>(`/rbac/invites/${id}`, { method: "DELETE" }),
  listEmployees: () => apiFetch<unknown[]>("/shifts/employees"),
  revealEmployeeKyc: (id: string) =>
    apiFetch<{ employee_id: string; aadhaar_no: string; pan_no: string; voter_id_no: string }>(
      `/shifts/employees/${id}/kyc/reveal`,
      { method: "POST" }
    ),
  uploadEmployeePhoto: (id: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return apiFetch<unknown>(`/shifts/employees/${id}/photo`, { method: "POST", body: form });
  },
  listShifts: () => apiFetch<unknown[]>("/shifts/types"),
  listLeaves: () => apiFetch<unknown[]>("/shifts/leaves"),
  listClaims: () => apiFetch<unknown[]>("/shifts/claims"),
  listItems: () => apiFetch<unknown[]>("/inventory/items"),
  listLedger: () => apiFetch<unknown[]>("/inventory/ledger"),
  reverseMove: (id: string) => apiFetch<unknown>(`/inventory/moves/${id}/reverse`, { method: "POST" }),
};
