export const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "/api/v1";
export const API_ORIGIN = API_BASE.replace(/\/api\/v1\/?$/, "");

export function resolveApiAssetUrl(path: string | null | undefined): string {
  if (!path) return "";
  if (/^(https?:|data:|blob:)/i.test(path)) return path;
  if (path.startsWith("/")) return `${API_ORIGIN}${path}`;
  return path;
}

const ACCESS_SESSION_KEY = "warden_access_token";
const HAS_SESSION_KEY = "warden_has_session";
let inMemoryAccessToken: string | null =
  typeof sessionStorage !== "undefined" ? sessionStorage.getItem(ACCESS_SESSION_KEY) : null;

export const tokenStore = {
  getAccess: () => inMemoryAccessToken,
  hasSession: () => {
    if (inMemoryAccessToken) return true;
    try {
      return localStorage.getItem(HAS_SESSION_KEY) === "1";
    } catch {
      return false;
    }
  },
  setAccess: (access: string) => {
    inMemoryAccessToken = access;
    try {
      sessionStorage.setItem(ACCESS_SESSION_KEY, access);
      localStorage.setItem(HAS_SESSION_KEY, "1");
    } catch {
      /* ignore private mode storage errors */
    }
  },
  set: (access: string, _refresh?: string) => {
    tokenStore.setAccess(access);
  },
  clear: () => {
    inMemoryAccessToken = null;
    try {
      sessionStorage.removeItem(ACCESS_SESSION_KEY);
      localStorage.removeItem(HAS_SESSION_KEY);
    } catch {
      /* ignore */
    }
  },
};

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 45000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function tryRefresh(): Promise<string | null> {
  try {
    const res = await fetchWithTimeout(
      `${API_BASE}/auth/refresh`,
      {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      },
      10000
    );
    if (!res.ok) {
      tokenStore.clear();
      return null;
    }
    const data = await res.json();
    tokenStore.setAccess(data.access_token);
    return data.access_token;
  } catch {
    return null;
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}, timeoutMs = 45000): Promise<T> {
  const isFormData = init.body instanceof FormData;
  const makeRequest = (token: string | null) =>
    fetchWithTimeout(
      `${API_BASE}${path}`,
      {
        ...init,
        credentials: "include",
        headers: {
          ...(isFormData ? {} : { "Content-Type": "application/json" }),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...init.headers,
        },
      },
      timeoutMs
    );

  let res = await makeRequest(tokenStore.getAccess());
  if (res.status === 401 && path !== "/auth/login" && path !== "/auth/signup" && path !== "/auth/bootstrap-status") {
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
      const res = await fetchWithTimeout(`${API_BASE}/auth/bootstrap-status`, { credentials: "include" }, 8000);
      return res.ok;
    } catch {
      return false;
    }
  },
  bootstrapStatus: () => apiFetch<{ needs_super_admin: boolean; email_verification_required?: boolean }>("/auth/bootstrap-status", {}, 8000),
  signup: (body: { org_name: string; full_name: string; email: string; password: string; invite_token?: string; verification_code?: string }) =>
    apiFetch<{ access_token: string; user: unknown }>("/auth/signup", { method: "POST", body: JSON.stringify(body) }),
  login: (body: { email: string; password: string }) =>
    apiFetch<{ access_token: string; user: unknown }>("/auth/login", { method: "POST", body: JSON.stringify(body) }),
  logout: () => apiFetch<void>("/auth/logout", { method: "POST" }),
  me: () =>
    apiFetch<{
      id: string;
      email: string;
      full_name: string;
      org_name: string;
      team_name: string;
      is_superuser: boolean;
      fre_completed?: boolean;
      roles: string[];
      permissions: string[];
      scopes?: Record<string, string[]>;
    }>("/auth/me", {}, 10000),
  completeFre: () =>
    apiFetch<{ ok: boolean; fre_completed: boolean }>("/auth/me/fre-complete", { method: "POST" }),

  // Sites & Attendance
  listSites: () => apiFetch<any[]>("/attendance/sites"),
  createSite: (body: { name: string; code: string; latitude: number; longitude: number; radius_meters: number; geofence_enabled?: boolean }) =>
    apiFetch<any>("/attendance/sites", { method: "POST", body: JSON.stringify(body) }),
  listAttendance: (startDate: string, endDate: string) =>
    apiFetch<any[]>(
      `/attendance/records?start_date=${encodeURIComponent(startDate)}&end_date=${encodeURIComponent(endDate)}`
    ),
  enrollFace: (body: { employee_id: string; embedding: number[]; model_version?: string }) =>
    apiFetch<any>("/attendance/face/enroll", { method: "POST", body: JSON.stringify(body) }),
  manualAttendance: (body: Record<string, unknown>) =>
    apiFetch<any>("/attendance/manual", { method: "POST", body: JSON.stringify(body) }),

  // Departments, Employees, Shifts, Leaves, Claims
  listDepartments: () => apiFetch<any[]>("/shifts/departments"),
  createDepartment: (body: { code: string; name: string }) =>
    apiFetch<any>("/shifts/departments", { method: "POST", body: JSON.stringify(body) }),
  listEmployees: () => apiFetch<any[]>("/shifts/employees"),
  createEmployee: (body: Record<string, unknown>) =>
    apiFetch<any>("/shifts/employees", { method: "POST", body: JSON.stringify(body) }),
  updateEmployee: (id: string, body: Record<string, unknown>) =>
    apiFetch<any>(`/shifts/employees/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  deleteEmployee: (id: string) => apiFetch<void>(`/shifts/employees/${id}`, { method: "DELETE" }),
  offboardEmployee: (id: string, body: { left_at: string; exit_reason?: string }) =>
    apiFetch<any>(`/shifts/employees/${id}/offboard`, { method: "POST", body: JSON.stringify(body) }),
  revealEmployeeKyc: (id: string) =>
    apiFetch<{ employee_id: string; aadhaar_no: string; pan_no: string; voter_id_no: string }>(
      `/shifts/employees/${id}/kyc/reveal`,
      { method: "POST" }
    ),
  uploadEmployeePhoto: (id: string, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return apiFetch<any>(`/shifts/employees/${id}/photo`, { method: "POST", body: form });
  },
  listShifts: () => apiFetch<any[]>("/shifts/types"),
  createShift: (body: Record<string, unknown>) =>
    apiFetch<any>("/shifts/types", { method: "POST", body: JSON.stringify(body) }),
  updateShift: (id: string, body: Record<string, unknown>) =>
    apiFetch<any>(`/shifts/types/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  toggleShift: (id: string) => apiFetch<any>(`/shifts/types/${id}/toggle`, { method: "PATCH" }),
  listLeaves: () => apiFetch<any[]>("/shifts/leaves"),
  createLeave: (body: Record<string, unknown>) =>
    apiFetch<any>("/shifts/leaves", { method: "POST", body: JSON.stringify(body) }),
  reviewLeave: (id: string, status: "APPROVED" | "REJECTED") =>
    apiFetch<any>(`/shifts/leaves/${id}`, { method: "PATCH", body: JSON.stringify({ status }) }),
  listClaims: () => apiFetch<any[]>("/shifts/claims"),
  createClaim: (body: Record<string, unknown>) =>
    apiFetch<any>("/shifts/claims", { method: "POST", body: JSON.stringify(body) }),
  reviewClaim: (id: string, status: "APPROVED" | "REJECTED" | "SETTLED") =>
    apiFetch<any>(`/shifts/claims/${id}`, { method: "PATCH", body: JSON.stringify({ status }) }),

  // Inventory & Site Stock
  listWarehouses: () => apiFetch<any[]>("/inventory/warehouses"),
  createWarehouse: (body: { code: string; name: string; location?: string; site_id?: string | null }) =>
    apiFetch<any>("/inventory/warehouses", { method: "POST", body: JSON.stringify(body) }),
  listItems: () => apiFetch<any[]>("/inventory/items"),
  createItem: (body: Record<string, unknown>) =>
    apiFetch<any>("/inventory/items", { method: "POST", body: JSON.stringify(body) }),
  updateItem: (id: string, body: Record<string, unknown>) =>
    apiFetch<any>(`/inventory/items/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  toggleItem: (id: string) => apiFetch<any>(`/inventory/items/${id}/toggle`, { method: "PATCH" }),
  listBalances: () => apiFetch<any[]>("/inventory/balances"),
  listLedger: () => apiFetch<any[]>("/inventory/ledger"),
  postMove: (body: Record<string, unknown>) =>
    apiFetch<any>("/inventory/moves", { method: "POST", body: JSON.stringify(body) }),
  postTransfer: (body: Record<string, unknown>) =>
    apiFetch<any[]>("/inventory/transfers", { method: "POST", body: JSON.stringify(body) }),
  reverseMove: (id: string) => apiFetch<any>(`/inventory/moves/${id}/reverse`, { method: "POST" }),

  // Payroll / Wages
  listWageRules: () => apiFetch<any[]>("/payroll/rules"),
  createWageRule: (body: Record<string, unknown>) =>
    apiFetch<any>("/payroll/rules", { method: "POST", body: JSON.stringify(body) }),
  toggleWageRule: (id: string) => apiFetch<any>(`/payroll/rules/${id}/toggle`, { method: "PATCH" }),
  listWageProfiles: () => apiFetch<any[]>("/payroll/wage-profiles"),
  upsertWageProfile: (body: Record<string, unknown>) =>
    apiFetch<any>("/payroll/wage-profiles", { method: "POST", body: JSON.stringify(body) }),
  listPayrollRuns: () => apiFetch<any[]>("/payroll/runs"),
  generatePayrollRun: (body: { period_start: string; period_end: string }) =>
    apiFetch<any>("/payroll/runs", { method: "POST", body: JSON.stringify(body) }),
  lockPayrollRun: (id: string) => apiFetch<any>(`/payroll/runs/${id}/lock`, { method: "POST" }),

  // RBAC, Users, Invites, Audit & Branding
  listRoles: () => apiFetch<any[]>("/rbac/roles"),
  createRole: (body: {
    name: string;
    description?: string;
    permission_codes?: string[];
    site_scope_mode?: "ALL" | "ASSIGNED";
    assigned_site_ids?: string[];
  }) =>
    apiFetch<any>("/rbac/roles", { method: "POST", body: JSON.stringify(body) }),
  updateRole: (
    id: string,
    body: {
      name?: string;
      description?: string;
      permission_codes?: string[];
      site_scope_mode?: "ALL" | "ASSIGNED";
      assigned_site_ids?: string[];
    }
  ) =>
    apiFetch<any>(`/rbac/roles/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  listUsers: () => apiFetch<any[]>("/rbac/users"),
  updateUser: (
    id: string,
    body: {
      full_name?: string;
      team_name?: string;
      is_active?: boolean;
      role_names?: string[];
      scopes?: { scope_type: string; scope_id: string }[];
    }
  ) => apiFetch<any>(`/rbac/users/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  getOrgTree: () => apiFetch<{ tree: Record<string, any[]>; total_users: number }>("/rbac/org-tree"),
  listInvites: () => apiFetch<any[]>("/rbac/invites"),
  createInvite: (body: Record<string, unknown>) =>
    apiFetch<any>("/rbac/invites", { method: "POST", body: JSON.stringify(body) }),
  revokeInvite: (id: string) => apiFetch<any>(`/rbac/invites/${id}`, { method: "DELETE" }),
  listAuditLogs: () => apiFetch<any[]>("/rbac/audit-logs"),
  updateBranding: (body: Record<string, unknown>) =>
    apiFetch<any>("/config/branding", { method: "PUT", body: JSON.stringify(body) }),
  updateSite: (
    siteId: string,
    body: { name?: string; latitude?: number; longitude?: number; radius_meters?: number; geofence_enabled?: boolean }
  ) => apiFetch<any>(`/attendance/sites/${siteId}`, { method: "PATCH", body: JSON.stringify(body) }),
  faceCheckIn: (body: {
    embedding: number[];
    liveness_verified: boolean;
    liveness_score?: number;
    employee_code?: string;
    site_id?: string;
    latitude?: number;
    longitude?: number;
    punch_type?: "IN" | "OUT" | "AUTO";
    device_name?: string;
  }) => apiFetch<any>("/attendance/face/checkin", { method: "POST", body: JSON.stringify(body) }),
  forcePunchOut: (body: {
    employee_id: string;
    attendance_date: string;
    punch_out_time: string;
    reason: string;
  }) => apiFetch<any>("/attendance/force-punch-out", { method: "POST", body: JSON.stringify(body) }),
  forgotPassword: (email: string) =>
    apiFetch<{ status: string; message: string }>("/auth/forgot-password", {
      method: "POST",
      body: JSON.stringify({ email }),
    }),
  sendVerificationCode: (email: string, purpose: "SIGNUP" | "PASSWORD_RESET" = "SIGNUP") =>
    apiFetch<{ status: string; email_sent: boolean; expires_in_minutes: number; message: string }>(
      "/auth/send-verification-code",
      {
        method: "POST",
        body: JSON.stringify({ email, purpose }),
      }
    ),
  resetPassword: (body: { token?: string; email?: string; code?: string; new_password: string }) =>
    apiFetch<{ status: string; message: string }>("/auth/reset-password", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  resendInvite: (inviteId: string) =>
    apiFetch<{ email_sent: boolean; email: string; url: string }>(`/rbac/invites/${inviteId}/resend`, {
      method: "POST",
    }),
  adminResetUserPassword: (userId: string) =>
    apiFetch<{ email_sent: boolean; reset_url: string; expires_at: string }>(`/rbac/users/${userId}/reset-password`, {
      method: "POST",
    }),
};
