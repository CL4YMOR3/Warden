import React, { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  ArrowsLeftRight,
  Buildings,
  CurrencyInr,
  IdentificationCard,
  List,
  MagnifyingGlass,
  Moon,
  Package,
  Plus,
  SlidersHorizontal,
  SquaresFour,
  Camera,
  CheckCircle,
  Sun,
  UsersThree,
  X,
} from "@phosphor-icons/react";
import { ThemeProvider, useTheme } from "./context/ThemeContext";
import {
  AdvanceClaim,
  AuditItem,
  computeBreakdown,
  EmployeeItem,
  fromBackendPermissionCodes,
  INITIAL_ROLES,
  InviteLink,
  ItemMaster,
  LeaveRequest,
  LedgerEntry,
  UserAccount,
  PayrollRun,
  PermissionId,
  RoleDef,
  ShiftDef,
  StockItem,
  toBackendPermissionCodes,
  WageRule,
  WorkSite,
} from "./data/v5Store";
import { HubPage } from "./pages/HubPage";
import { SitesPage } from "./pages/SitesPage";
import { InventoryPage } from "./pages/InventoryPage";
import { WagesPage } from "./pages/WagesPage";
import { StudioPage } from "./pages/StudioPage";
import { EmployeesPage } from "./pages/EmployeesPage";
import { UsersPage } from "./pages/UsersPage";
import { OnboardingFlow } from "./components/OnboardingFlow";
import { resolveApiAssetUrl, tokenStore, wardenApi } from "./api/client";
import { AuthGate, LiveAuthUser } from "./components/AuthGate";
import { WelcomeWizard } from "./components/WelcomeWizard";
import { SetupChecklist } from "./components/SetupChecklist";
import { GuidedTour } from "./components/GuidedTour";
import { SiteLocationPicker } from "./components/SiteLocationPicker";
import { FaceCameraModal, FaceCaptureResult, FaceCheckInResult } from "./components/FaceCameraModal";
import { getOfflineQueueCount, registerAutoOfflineSync } from "./utils/offlineQueue";

const PERSIST_KEY = "warden_workspace_state_v1";
const todayIso = () => new Date().toISOString().slice(0, 10);
const isUuid = (val: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

const roleSlotFor = (dbName: string): string | null => {
  const lower = dbName.trim().toLowerCase();
  if (lower === "superadmin" || lower === "super admin") return "role-super-admin";
  if (lower === "hrmanager" || lower === "hr manager") return "role-hr";
  if (lower === "sitesupervisor" || lower === "site supervisor") return "role-supervisor";
  if (lower === "storekeeper") return "role-storekeeper";
  if (lower === "viewer" || lower === "executive (read-only)") return "role-exec";
  return null;
};

const displayRoleLabelFor = (dbName: string): string => {
  const lower = dbName.trim().toLowerCase();
  if (lower === "superadmin") return "Super Admin";
  if (lower === "hrmanager") return "HR Manager";
  if (lower === "sitesupervisor") return "Site Supervisor";
  if (lower === "storekeeper") return "StoreKeeper";
  return dbName;
};

const isProtectedSuperAdminRole = (role: { id?: string; backendName?: string; name?: string }) => {
  if (role.id === "role-super-admin") return true;
  const bn = (role.backendName || "").trim().toLowerCase();
  const nm = (role.name || "").trim().toLowerCase();
  return bn === "superadmin" || nm === "super admin" || nm === "superadmin";
};

const resolveActiveRoleIdForUser = (u: LiveAuthUser, availableRoles: RoleDef[]): string => {
  if (u.is_superuser) return "role-super-admin";
  const userRoleNames = (u.roles || []).map((n) => n.trim().toLowerCase());
  for (const rn of userRoleNames) {
    const match = availableRoles.find(
      (r) =>
        (r.backendName && r.backendName.trim().toLowerCase() === rn) ||
        r.name.trim().toLowerCase() === rn ||
        r.id === roleSlotFor(rn)
    );
    if (match) return match.id;
  }
  return "role-supervisor";
};

const formatRunLabel = (periodStart: string): string => {
  const d = new Date(`${periodStart}T00:00:00`);
  if (Number.isNaN(d.getTime())) return periodStart;
  return d.toLocaleDateString("en-US", { month: "short", year: "numeric" });
};

const clearInvitePathFromUrl = () => {
  if (
    typeof window !== "undefined" &&
    (window.location.pathname.startsWith("/invite/") || window.location.pathname.startsWith("/reset-password/"))
  ) {
    window.history.replaceState({}, "", "/");
  }
};

const formatIstTime = (iso?: string | null): string | null => {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
};

function loadPersisted<T>(key: string, fallback: T): T {
  try {
    localStorage.removeItem("warden_v5_persisted_state");
    const raw = localStorage.getItem(PERSIST_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed && key in parsed ? (parsed[key] as T) : fallback;
  } catch {
    return fallback;
  }
}

type PageId = "hub" | "sites" | "employees" | "inventory" | "payroll" | "users" | "studio";

interface ToastItem {
  id: number;
  message: string;
}

function AppShell() {
  const { branding, setBranding, cycleThemeMode, formatMoney } = useTheme();
  const [page, setPage] = useState<PageId>("hub");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  const [sites, setSites] = useState<WorkSite[]>([]);
  const [selectedSiteId, setSelectedSiteId] = useState<string>("");
  const [roles, setRoles] = useState<RoleDef[]>(INITIAL_ROLES);
  const [activeRoleId, setActiveRoleId] = useState<string>(INITIAL_ROLES[0].id);
  const [employees, setEmployees] = useState<EmployeeItem[]>([]);
  const [shifts, setShifts] = useState<ShiftDef[]>([]);
  const [items, setItems] = useState<ItemMaster[]>([]);
  const [stock, setStock] = useState<StockItem[]>([]);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [leaves, setLeaves] = useState<LeaveRequest[]>([]);
  const [advances, setAdvances] = useState<AdvanceClaim[]>([]);
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [invites, setInvites] = useState<InviteLink[]>([]);
  const [apiConnected, setApiConnected] = useState<boolean>(false);
  const [authChecked, setAuthChecked] = useState<boolean>(false);
  const [liveUser, setLiveUser] = useState<LiveAuthUser | null>(null);
  const [needsSuperAdmin, setNeedsSuperAdmin] = useState<boolean>(false);
  const [emailVerificationRequired, setEmailVerificationRequired] = useState(false);
  const [showAuthScreen, setShowAuthScreen] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    const path = window.location.pathname;
    return path.startsWith("/signup") || path.startsWith("/login") || path.startsWith("/invite/");
  });
  const [showWelcomeWizard, setShowWelcomeWizard] = useState(false);
  const [showTour, setShowTour] = useState(false);
  const [checklistDismissed, setChecklistDismissed] = useState(() => {
    try { return localStorage.getItem("warden_checklist_dismissed") === "1"; } catch { return false; }
  });
  const [onboardingState, setOnboardingState] = useState<null | { mode: "first-signup" | "invite"; invite: InviteLink | null }>(null);
  const [wageRules, setWageRules] = useState<WageRule[]>([]);
  const [runs, setRuns] = useState<PayrollRun[]>([]);
  const [selectedRunId, setSelectedRunId] = useState<string>("");
  const [audit, setAudit] = useState<AuditItem[]>([]);
  const [departments, setDepartments] = useState<{ id: string; code: string; name: string }[]>([]);
  const [warehouses, setWarehouses] = useState<{ id: string; code: string; name: string; site_id?: string | null }[]>([]);

  const [offlineMode, setOfflineMode] = useState(false);
  const [offlineQueueCount, setOfflineQueueCount] = useState(() => getOfflineQueueCount());

  // Persist workspace state so page refresh does not wipe edits in local/preview mode
  useEffect(() => {
    try {
      localStorage.setItem(
        PERSIST_KEY,
        JSON.stringify({ sites, roles, employees, shifts, items, stock, ledger, leaves, advances, users, invites })
      );
    } catch {
      /* ignore storage quota errors */
    }
  }, [sites, roles, employees, shifts, items, stock, ledger, leaves, advances, users, invites]);

  // Hydrate workspace state from live Neon PostgreSQL APIs
  const hydrateLiveWorkspace = async (user: LiveAuthUser) => {
    const userCan = (code: string) =>
      user.is_superuser ||
      (user.permissions || []).includes("*") ||
      (user.permissions || []).includes(code);
    const today = todayIso();

    const [
      sitesRes,
      attRes,
      whRes,
      deptRes,
      empsRes,
      wpRes,
      shiftsRes,
      itemsRes,
      balRes,
      ledRes,
      leavesRes,
      claimsRes,
      usersRes,
      invRes,
      rulesRes,
      runsRes,
      rolesRes,
    ] = await Promise.allSettled([
      userCan("attendance:read") ? wardenApi.listSites() : Promise.resolve(null),
      userCan("attendance:read") ? wardenApi.listAttendance(today, today) : Promise.resolve(null),
      userCan("inventory:read") ? wardenApi.listWarehouses() : Promise.resolve(null),
      userCan("shifts:read") ? wardenApi.listDepartments() : Promise.resolve(null),
      userCan("shifts:read") ? wardenApi.listEmployees() : Promise.resolve(null),
      userCan("payroll:read") ? wardenApi.listWageProfiles() : Promise.resolve(null),
      userCan("shifts:read") ? wardenApi.listShifts() : Promise.resolve(null),
      userCan("inventory:read") ? wardenApi.listItems() : Promise.resolve(null),
      userCan("inventory:read") ? wardenApi.listBalances() : Promise.resolve(null),
      userCan("inventory:read") ? wardenApi.listLedger() : Promise.resolve(null),
      userCan("shifts:read") ? wardenApi.listLeaves() : Promise.resolve(null),
      userCan("shifts:read") ? wardenApi.listClaims() : Promise.resolve(null),
      userCan("rbac:read") ? wardenApi.listUsers() : Promise.resolve(null),
      userCan("rbac:read") ? wardenApi.listInvites() : Promise.resolve(null),
      userCan("payroll:read") ? wardenApi.listWageRules() : Promise.resolve(null),
      userCan("payroll:read") ? wardenApi.listPayrollRuns() : Promise.resolve(null),
      userCan("rbac:read") ? wardenApi.listRoles() : Promise.resolve(null),
    ]);

    const attByEmp = new Map<string, any>();
    if (attRes.status === "fulfilled" && Array.isArray(attRes.value)) {
      attRes.value.forEach((rec: any) => {
        attByEmp.set(String(rec.employee_id), rec);
      });
    }

    const whList: { id: string; code: string; name: string; site_id?: string | null }[] =
      whRes.status === "fulfilled" && Array.isArray(whRes.value)
        ? whRes.value.map((w: any) => ({
            id: String(w.id),
            code: w.code || "",
            name: w.name || "",
            site_id: w.site_id ? String(w.site_id) : null,
          }))
        : [];
    setWarehouses(whList);

    const deptList: { id: string; code: string; name: string }[] =
      deptRes.status === "fulfilled" && Array.isArray(deptRes.value)
        ? deptRes.value.map((d: any) => ({ id: String(d.id), code: d.code || "", name: d.name || "" }))
        : [];
    setDepartments(deptList);
    const deptById = new Map(deptList.map((d) => [d.id, d.name]));

    const whToSite = new Map<string, string>();
    let mappedSites: WorkSite[] = [];
    if (sitesRes.status === "fulfilled" && Array.isArray(sitesRes.value)) {
      mappedSites = sitesRes.value.map((st: any) => {
        const sid = String(st.id);
        const linkedWh =
          whList.find((w) => w.site_id === sid) ||
          whList.find((w) => w.code && w.code === st.code) ||
          whList.find((w) => w.name.toLowerCase() === String(st.name || "").toLowerCase());
        if (linkedWh) whToSite.set(linkedWh.id, sid);
        return {
          id: sid,
          code: st.code || "",
          warehouseId: linkedWh?.id,
          name: st.name,
          lat: Number(st.latitude ?? 22.5726),
          lng: Number(st.longitude ?? 88.3639),
          radiusM: Number(st.radius_meters ?? 150),
          geofenceEnabled: st.geofence_enabled !== false,
          active: st.is_active !== false,
        };
      });
      setSites(mappedSites);
      if (mappedSites[0]) setSelectedSiteId(mappedSites[0].id);
    } else {
      setSites([]);
    }

    const wpMap = new Map<string, any>();
    if (wpRes.status === "fulfilled" && Array.isArray(wpRes.value)) {
      wpRes.value.forEach((wp: any) => wpMap.set(String(wp.employee_id), wp));
    }

    if (empsRes.status === "fulfilled" && Array.isArray(empsRes.value)) {
      setEmployees(
        empsRes.value.map((e: any) => {
          const eid = String(e.id);
          const wp = wpMap.get(eid);
          const att = attByEmp.get(eid);
          const attStatus: EmployeeItem["statusToday"] =
            att?.status === "PRESENT" ||
            att?.status === "CHECKED_IN" ||
            att?.status === "HALF_DAY" ||
            att?.status === "ABSENT"
              ? att.status
              : "PENDING";
          const inTime = formatIstTime(att?.first_in);
          const outTime = formatIstTime(att?.last_out);
          return {
            id: eid,
            name: e.full_name,
            phone: e.phone || "",
            joinedAt: e.joined_at || todayIso(),
            photoDataUrl: resolveApiAssetUrl(e.photo_url),
            aadhaarNo: e.aadhaar_masked || "",
            panNo: e.pan_masked || "",
            voterIdNo: e.voter_id_masked || "",
            dept: e.designation || deptById.get(String(e.department_id)) || "Operations",
            siteId: e.site_id ? String(e.site_id) : "",
            shift: "Day Shift",
            payType: wp?.pay_mode === "MONTHLY" ? "MONTHLY" : "DAILY",
            rate: Number(wp?.base_rate ?? 800),
            otHours: att ? Math.round((Number(att.overtime_minutes ?? 0) / 60) * 10) / 10 : 0,
            allowances: Number(wp?.fixed_allowance ?? 0),
            deductions: Number(wp?.other_deductions ?? 0),
            faceEnrolled: Boolean(e.face_enrolled),
            statusToday: attStatus,
            punchTime: inTime ? (outTime ? `${inTime}–${outTime} IST` : `In ${inTime} IST`) : att ? `${att.work_date} IST` : null,
            punchInTime: inTime,
            punchOutTime: outTime,
            workedMinutes: att?.worked_minutes != null ? Number(att.worked_minutes) : undefined,
            missedPunchOut: Boolean(att?.missed_punch_out),
            gps: null,
            distM: att?.geofence_distance_m != null ? Math.round(Number(att.geofence_distance_m)) : null,
            isLeft: !e.is_active,
            leftAt: e.left_at || null,
          };
        })
      );
    } else {
      setEmployees([]);
    }

    if (shiftsRes.status === "fulfilled" && Array.isArray(shiftsRes.value)) {
      setShifts(
        shiftsRes.value.map((sh: any) => ({
          id: String(sh.id),
          name: sh.name,
          startTime: String(sh.start_time || "06:00").slice(0, 5),
          endTime: String(sh.end_time || "14:00").slice(0, 5),
          graceMin: Number(sh.grace_minutes ?? 15),
          allowance: Number(sh.daily_allowance ?? 0),
          active: sh.is_active !== false,
        }))
      );
    } else {
      setShifts([]);
    }

    const mappedItems: ItemMaster[] =
      itemsRes.status === "fulfilled" && Array.isArray(itemsRes.value)
        ? itemsRes.value.map((it: any) => ({
            id: String(it.id),
            sku: it.sku,
            name: it.name,
            group: (it.item_group || "Consumables") as ItemMaster["group"],
            baseUnit: it.uom || "pcs",
            packUnit: it.pack_uom || "box",
            packFactor: Number(it.pack_size ?? 1),
            defaultReorder: Number(it.reorder_level ?? 20),
            unitCost: Number(it.default_cost ?? 0),
            barcode: it.barcode || "",
            active: it.is_active !== false,
          }))
        : [];
    setItems(mappedItems);
    const itemById = new Map(mappedItems.filter((i) => i.id).map((i) => [i.id!, i]));

    if (balRes.status === "fulfilled" && Array.isArray(balRes.value)) {
      setStock(
        balRes.value.map((b: any) => {
          const item = itemById.get(String(b.item_id));
          const resolvedSiteId = whToSite.get(String(b.warehouse_id)) || mappedSites[0]?.id || String(b.warehouse_id);
          return {
            sku: b.sku || item?.sku || String(b.item_id),
            name: b.item_name || item?.name || b.sku || "Item",
            siteId: resolvedSiteId,
            onHand: Number(b.qty_on_hand ?? 0),
            reorderAt: Number(b.reorder_level ?? item?.defaultReorder ?? 20),
            unit: b.uom || item?.baseUnit || "pcs",
            binLocation: "Main",
            batchNo: "—",
            expiryDate: null,
            unitCost: Number(item?.unitCost ?? 0),
          };
        })
      );
    } else {
      setStock([]);
    }

    if (ledRes.status === "fulfilled" && Array.isArray(ledRes.value)) {
      setLedger(
        ledRes.value.map((l: any) => {
          const item = itemById.get(String(l.item_id));
          const resolvedSiteId =
            (l.site_id ? String(l.site_id) : "") ||
            whToSite.get(String(l.warehouse_id)) ||
            mappedSites[0]?.id ||
            String(l.warehouse_id);
          const mt = String(l.move_type || "");
          const type: LedgerEntry["type"] =
            mt === "OUT" || mt === "SITE_USE"
              ? "OUT"
              : mt === "TRANSFER_IN" || mt === "TRANSFER_OUT"
                ? "TRANSFER"
                : mt === "RECONCILE" || mt === "ADJUSTMENT"
                  ? "ADJUST"
                  : mt === "REVERSAL"
                    ? "REVERSAL"
                    : "IN";
          const purpose: LedgerEntry["purpose"] =
            mt === "SITE_USE" || mt === "OUT"
              ? "SITE_USE"
              : mt === "RETURN"
                ? "RETURN"
                : mt === "RECONCILE" || mt === "ADJUSTMENT"
                  ? "RECONCILE"
                  : mt === "TRANSFER_IN" || mt === "TRANSFER_OUT"
                    ? "TRANSFER"
                    : mt === "REVERSAL"
                      ? "REVERSAL"
                      : "RECEIPT";
          return {
            id: String(l.id),
            time: l.created_at ? new Date(l.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "Recent",
            type,
            purpose,
            sku: item?.sku || String(l.item_id),
            siteId: resolvedSiteId,
            delta: Number(l.qty_delta ?? 0),
            balance: Number(l.qty_delta ?? 0),
            note: l.reference_no || "",
            reversed: Boolean(l.reversed_entry_id),
          };
        })
      );
    } else {
      setLedger([]);
    }

    if (leavesRes.status === "fulfilled" && Array.isArray(leavesRes.value)) {
      setLeaves(
        leavesRes.value.map((lv: any) => ({
          id: String(lv.id),
          empId: String(lv.employee_id),
          siteId: lv.site_id ? String(lv.site_id) : "",
          leaveType: lv.leave_type || "CASUAL",
          days: Number(lv.days ?? 1),
          fromDate: lv.start_date || "",
          toDate: lv.end_date || "",
          reason: lv.reason || "",
          status: lv.status || "PENDING",
        }))
      );
    } else {
      setLeaves([]);
    }

    if (claimsRes.status === "fulfilled" && Array.isArray(claimsRes.value)) {
      setAdvances(
        claimsRes.value.map((cl: any) => ({
          id: String(cl.id),
          empId: String(cl.employee_id),
          siteId: cl.site_id ? String(cl.site_id) : "",
          kind: cl.claim_type || "EXPENSE",
          amount: Number(cl.amount ?? 0),
          note: cl.description || "",
          status: (cl.status || "PENDING") as AdvanceClaim["status"],
          date: cl.created_at ? String(cl.created_at).slice(0, 10) : todayIso(),
        }))
      );
    } else {
      setAdvances([]);
    }

    let mergedRoles: RoleDef[] = [...INITIAL_ROLES];
    if (rolesRes.status === "fulfilled" && Array.isArray(rolesRes.value) && rolesRes.value.length > 0) {
      rolesRes.value.forEach((br: any) => {
        const bid = String(br.id);
        const dbName = String(br.name || "");
        const slotId = roleSlotFor(dbName);
        const existingIdx = mergedRoles.findIndex(
          (r) => r.backendId === bid || r.id === bid || (slotId !== null && r.id === slotId)
        );
        const rawCodes = Array.isArray(br.permissions)
          ? br.permissions
          : Array.isArray(br.permission_codes)
            ? br.permission_codes
            : null;
        const mappedPerms = rawCodes !== null ? fromBackendPermissionCodes(rawCodes) : undefined;
        const mappedScope: "ALL" | "ASSIGNED" = br.site_scope_mode === "ALL" ? "ALL" : "ASSIGNED";
        const mappedAssignedSites: string[] = Array.isArray(br.assigned_site_ids)
          ? br.assigned_site_ids.map(String)
          : [];
        const isSuperAdmin = isProtectedSuperAdminRole({ id: slotId || bid, backendName: dbName, name: dbName });
        if (existingIdx >= 0) {
          mergedRoles[existingIdx] = {
            ...mergedRoles[existingIdx],
            backendId: bid,
            backendName: dbName,
            name: isSuperAdmin ? "Super Admin" : displayRoleLabelFor(dbName),
            isSystem: isSuperAdmin,
            scopeMode: isSuperAdmin ? "ALL" : mappedScope,
            assignedSites: isSuperAdmin ? [] : mappedAssignedSites,
            permissions: isSuperAdmin
              ? mergedRoles[existingIdx].permissions
              : mappedPerms ?? mergedRoles[existingIdx].permissions,
          };
        } else {
          mergedRoles.push({
            id: bid,
            backendId: bid,
            backendName: dbName,
            name: displayRoleLabelFor(dbName),
            isSystem: false,
            scopeMode: mappedScope,
            assignedSites: mappedAssignedSites,
            permissions: mappedPerms ?? ["sites:view", "employees:view", "inventory:view"],
          });
        }
      });
      setRoles(mergedRoles);
    }
    setActiveRoleId((prev) =>
      user.is_superuser
        ? mergedRoles.some((r) => r.id === prev)
          ? prev
          : "role-super-admin"
        : resolveActiveRoleIdForUser(user, mergedRoles)
    );

    const resolveRoleIdByName = (roleName: string | undefined, isSuper?: boolean) => {
      if (isSuper) return "role-super-admin";
      const clean = (roleName || "").trim().toLowerCase();
      const found = mergedRoles.find(
        (r) =>
          (r.backendName && r.backendName.trim().toLowerCase() === clean) ||
          r.name.trim().toLowerCase() === clean ||
          r.id === roleSlotFor(clean)
      );
      return found?.id || "role-supervisor";
    };

    if (usersRes.status === "fulfilled" && Array.isArray(usersRes.value) && usersRes.value.length > 0) {
      setUsers(
        usersRes.value.map((u: any) => ({
          id: String(u.id),
          name: u.full_name,
          email: u.email,
          roleId: resolveRoleIdByName(u.roles?.[0], Boolean(u.is_superuser)),
          team: u.team_name || "Operations",
          managerId: u.manager_id ? String(u.manager_id) : null,
          assignedSites: Array.isArray(u.scopes?.site) ? u.scopes.site.map(String) : [],
          status: u.is_active ? "ACTIVE" : "SUSPENDED",
          isSuperAdmin: Boolean(u.is_superuser),
        }))
      );
    } else {
      setUsers([
        {
          id: user.id,
          name: user.full_name,
          email: user.email,
          roleId: resolveRoleIdByName(user.roles?.[0], user.is_superuser),
          team: user.team_name || "Executive",
          managerId: null,
          assignedSites: Array.isArray(user.scopes?.site) ? user.scopes.site.map(String) : [],
          status: "ACTIVE",
          isSuperAdmin: user.is_superuser,
        },
      ]);
    }

    if (invRes.status === "fulfilled" && Array.isArray(invRes.value)) {
      const origin = typeof window !== "undefined" ? window.location.origin : "https://warden007.vercel.app";
      setInvites(
        invRes.value.map((iv: any) => ({
          id: String(iv.id),
          token: iv.token,
          url: iv.url || `${origin}/invite/${iv.token}`,
          email: iv.email,
          roleId: resolveRoleIdByName(iv.role_name, false),
          team: iv.team_name || "Operations",
          managerId: iv.manager_id ? String(iv.manager_id) : null,
          assignedSites: Array.isArray(iv.assigned_site_ids) ? iv.assigned_site_ids.map(String) : [],
          status: iv.status || "PENDING",
          expiresAt: iv.expires_at ? String(iv.expires_at).slice(0, 10) : "7 days",
        }))
      );
    } else {
      setInvites([]);
    }

    if (rulesRes.status === "fulfilled" && Array.isArray(rulesRes.value)) {
      setWageRules(
        rulesRes.value.map((wr: any) => ({
          id: String(wr.id),
          name: wr.name,
          ruleType: wr.rule_type || "BONUS",
          calcMode: wr.calc_mode || "FIXED",
          value: Number(wr.value ?? 0),
          active: wr.is_active !== false,
        }))
      );
    } else {
      setWageRules([]);
    }

    if (runsRes.status === "fulfilled" && Array.isArray(runsRes.value)) {
      const mappedRuns: PayrollRun[] = runsRes.value.map((r: any) => ({
        id: String(r.id),
        label: formatRunLabel(String(r.period_start || "")),
        period: `${r.period_start} – ${r.period_end}`,
        workingDays: 26,
        status: r.status === "LOCKED" ? "LOCKED" : "DRAFT",
      }));
      setRuns(mappedRuns);
      setSelectedRunId((prev) =>
        mappedRuns.some((r) => r.id === prev) ? prev : mappedRuns[0]?.id || ""
      );
    } else {
      setRuns([]);
    }
  };

  // Check Neon/FastAPI bootstrap status, authenticate if session exists, and register online auto-sync
  const verifyBackendAndAuth = async () => {
    setAuthChecked(false);
    try {
      const boot = await wardenApi.bootstrapStatus();
      setApiConnected(true);
      setNeedsSuperAdmin(boot.needs_super_admin);
      setEmailVerificationRequired(Boolean(boot.email_verification_required));
      if (boot.needs_super_admin) {
        tokenStore.clear();
        setLiveUser(null);
      } else if (tokenStore.hasSession()) {
        try {
          const me = await wardenApi.me();
          setLiveUser(me);
          clearInvitePathFromUrl();
          setActiveRoleId(resolveActiveRoleIdForUser(me, INITIAL_ROLES));
          if (me.org_name) setBranding((prev) => ({ ...prev, org_name: me.org_name }));
          if (me.fre_completed) {
            try { localStorage.setItem(`warden_fre_done_${me.id}`, "1"); } catch {}
            setShowWelcomeWizard(false);
          } else if (me.is_superuser) {
            try {
              if (!localStorage.getItem(`warden_fre_done_${me.id}`)) {
                setShowWelcomeWizard(true);
              }
            } catch {}
          }
          hydrateLiveWorkspace(me).catch(() => undefined);
        } catch {
          tokenStore.clear();
          setLiveUser(null);
        }
      } else {
        setLiveUser(null);
      }
    } catch {
      setApiConnected(false);
      setLiveUser(null);
    } finally {
      setAuthChecked(true);
    }
  };

  useEffect(() => {
    void verifyBackendAndAuth();

    const unsubscribe = registerAutoOfflineSync((res) => {
      setOfflineQueueCount(res.remaining);
      if (res.accepted > 0) {
        pushToast(`Synced ${res.accepted} queued punch(es) to Neon`);
      }
    });
    return () => {
      unsubscribe();
    };
  }, []);

  const [wakingServer, setWakingServer] = useState(false);
  useEffect(() => {
    if (authChecked) {
      setWakingServer(false);
      return;
    }
    const t = window.setTimeout(() => setWakingServer(true), 3000);
    return () => window.clearTimeout(t);
  }, [authChecked]);

  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // Modal state via native <dialog>
  const [activeModal, setActiveModal] = useState<
    null | "site" | "employee" | "shift" | "rule" | "stock" | "transfer" | "item" | "reconcile" | "leave" | "claim" | "invite" | "editUser" | "role" | "lock"
  >(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  // Form states
  const [siteForm, setSiteForm] = useState({
    name: "",
    lat: "22.5726",
    lng: "88.3639",
    radiusM: "150",
    geofenceEnabled: true,
  });
  const [editingEmpId, setEditingEmpId] = useState<string | null>(null);
  const [empForm, setEmpForm] = useState({
    name: "",
    phone: "",
    joinedAt: "",
    photoDataUrl: "",
    aadhaarNo: "",
    panNo: "",
    voterIdNo: "",
    dept: "",
    siteId: "",
    shift: "",
    payType: "DAILY" as "DAILY" | "MONTHLY",
    rate: "",
    otHours: "0",
    allowances: "0",
    deductions: "0",
  });
  const [editingShiftId, setEditingShiftId] = useState<string | null>(null);
  const [shiftForm, setShiftForm] = useState({
    name: "",
    startTime: "06:00",
    endTime: "14:00",
    graceMin: "15",
    allowance: "0",
  });
  const [ruleForm, setRuleForm] = useState({
    name: "",
    ruleType: "BONUS" as WageRule["ruleType"],
    calcMode: "FIXED" as WageRule["calcMode"],
    value: "500",
  });
  const [stockForm, setStockForm] = useState({
    sku: "",
    purpose: "SITE_USE" as "SITE_USE" | "RECEIPT" | "RETURN",
    qty: "10",
    note: "Issued for site work",
  });
  const [editingItemSku, setEditingItemSku] = useState<string | null>(null);
  const [itemForm, setItemForm] = useState({
    sku: "",
    name: "",
    group: "Packaging" as ItemMaster["group"],
    baseUnit: "pcs",
    packUnit: "box",
    packFactor: "10",
    defaultReorder: "40",
    unitCost: "120",
    barcode: "",
  });
  const [reconcileForm, setReconcileForm] = useState({
    sku: "",
    siteId: "",
    countedQty: "0",
    note: "Physical bin count",
  });
  const [leaveForm, setLeaveForm] = useState({
    empId: "",
    siteId: "",
    leaveType: "CASUAL" as LeaveRequest["leaveType"],
    days: "1",
    fromDate: todayIso(),
    toDate: todayIso(),
    reason: "",
  });
  const [claimForm, setClaimForm] = useState({
    empId: "",
    siteId: "",
    kind: "EXPENSE" as AdvanceClaim["kind"],
    amount: "",
    note: "",
  });
  const [transferForm, setTransferForm] = useState({
    sku: "",
    fromSiteId: "",
    toSiteId: "",
    qty: "1",
    note: "Inter-site rebalance",
  });
  const [roleForm, setRoleForm] = useState({ name: "", scopeMode: "ASSIGNED" as "ALL" | "ASSIGNED" });
  const [inviteForm, setInviteForm] = useState({
    name: "",
    email: "",
    roleId: "role-supervisor",
    team: "Operations",
    managerId: "",
    siteId: "",
  });
  const [pendingEmpPhotoFile, setPendingEmpPhotoFile] = useState<File | null>(null);
  const [editUserId, setEditUserId] = useState<string | null>(null);
  const [editUserForm, setEditUserForm] = useState({
    roleId: "role-supervisor",
    team: "Operations",
    managerId: "",
    assignedSites: [] as string[],
  });
  const [pendingFaceCapture, setPendingFaceCapture] = useState<FaceCaptureResult | null>(null);
  const [faceEnrollTarget, setFaceEnrollTarget] = useState<
    null | { mode: "new" } | { mode: "existing"; empId: string; empName: string }
  >(null);

  const activeRole = roles.find((r) => r.id === activeRoleId) || roles[0];
  const livePerms = useMemo(
    () => (liveUser && !liveUser.is_superuser ? fromBackendPermissionCodes(liveUser.permissions || []) : null),
    [liveUser]
  );
  const hasPerm = (p: PermissionId) => {
    if (livePerms) return livePerms.includes(p);
    return activeRole.permissions.includes(p);
  };

  const visibleSites = useMemo(() => {
    if (liveUser && !liveUser.is_superuser) {
      const scopedSiteIds = liveUser.scopes?.site;
      if (Array.isArray(scopedSiteIds) && scopedSiteIds.length > 0) {
        return sites.filter((s) => scopedSiteIds.includes(s.id));
      }
      if (liveUser.site_scope_mode === "ALL") return sites;
      if (liveUser.site_scope_mode === "ASSIGNED") return [];
      if (activeRole.scopeMode === "ALL") return sites;
      return [];
    }
    if (activeRole.scopeMode === "ALL") return sites;
    return sites.filter((s) => activeRole.assignedSites.includes(s.id));
  }, [sites, activeRole, liveUser]);

  const effectiveScopeAll =
    liveUser && !liveUser.is_superuser
      ? !(Array.isArray(liveUser.scopes?.site) && liveUser.scopes!.site.length > 0) &&
        (liveUser.site_scope_mode === "ALL" || (!liveUser.site_scope_mode && activeRole.scopeMode === "ALL"))
      : activeRole.scopeMode === "ALL";

  const visibleSiteIds = useMemo(() => new Set(visibleSites.map((s) => s.id)), [visibleSites]);
  const visibleEmployees = useMemo(
    () => (effectiveScopeAll ? employees : employees.filter((e) => !e.siteId || visibleSiteIds.has(e.siteId))),
    [employees, effectiveScopeAll, visibleSiteIds]
  );
  const visibleStock = useMemo(
    () => (effectiveScopeAll ? stock : stock.filter((s) => visibleSiteIds.has(s.siteId))),
    [stock, effectiveScopeAll, visibleSiteIds]
  );
  const visibleLedger = useMemo(
    () => (effectiveScopeAll ? ledger : ledger.filter((l) => visibleSiteIds.has(l.siteId))),
    [ledger, effectiveScopeAll, visibleSiteIds]
  );

  useEffect(() => {
    if (visibleSites.length > 0 && !visibleSiteIds.has(selectedSiteId)) {
      setSelectedSiteId(visibleSites[0].id);
    }
  }, [visibleSites, visibleSiteIds, selectedSiteId]);

  useEffect(() => {
    if (page !== "users" || !apiConnected || !liveUser) return;
    const canReadRbac =
      liveUser.is_superuser ||
      (liveUser.permissions || []).includes("*") ||
      (liveUser.permissions || []).includes("rbac:read");
    if (!canReadRbac) return;
    let cancelled = false;
    (async () => {
      try {
        const [usersRes, invRes] = await Promise.allSettled([
          wardenApi.listUsers(),
          wardenApi.listInvites(),
        ]);
        if (cancelled) return;
        const resolveRid = (roleName: string | undefined, isSuper?: boolean) => {
          if (isSuper) return "role-super-admin";
          const clean = (roleName || "").trim().toLowerCase();
          const found = roles.find(
            (r) =>
              (r.backendName && r.backendName.trim().toLowerCase() === clean) ||
              r.name.trim().toLowerCase() === clean ||
              r.id === roleSlotFor(clean)
          );
          return found ? found.id : "role-exec";
        };
        if (usersRes.status === "fulfilled" && Array.isArray(usersRes.value)) {
          setUsers(
            usersRes.value.map((u: any) => ({
              id: String(u.id),
              name: u.full_name || u.email,
              email: u.email,
              roleId: resolveRid(u.roles?.[0], Boolean(u.is_superuser)),
              team: u.team_name || "Operations",
              managerId: u.manager_id ? String(u.manager_id) : null,
              assignedSites: Array.isArray(u.scopes?.site) ? u.scopes.site.map(String) : [],
              status: u.is_active ? "ACTIVE" : "SUSPENDED",
              isSuperAdmin: Boolean(u.is_superuser),
              joinedAt: (u.onboarded_at || todayIso()).slice(0, 10),
            }))
          );
        }
        if (invRes.status === "fulfilled" && Array.isArray(invRes.value)) {
          const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost:5173";
          setInvites(
            invRes.value.map((iv: any) => ({
              id: String(iv.id),
              name: iv.invitee_name || undefined,
              email: iv.email,
              roleId: resolveRid(iv.role_name, false),
              team: iv.team_name || "Operations",
              managerId: iv.manager_id ? String(iv.manager_id) : null,
              assignedSites: Array.isArray(iv.assigned_site_ids) ? iv.assigned_site_ids.map(String) : [],
              status: iv.status || "PENDING",
              token: String(iv.token || ""),
              url: `${origin}/invite/${iv.token}`,
              expiresAt: (iv.expires_at || todayIso()).slice(0, 10),
            }))
          );
        }
      } catch {
        // Keep current cached users/invites on transient error
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [page, apiConnected, liveUser]);

  const navItems = useMemo(() => {
    const items: { id: PageId; label: string; shortLabel: string; icon: React.ReactNode; visible: boolean }[] = [
      { id: "hub", label: "Hub", shortLabel: "Hub", icon: <SquaresFour size={18} weight="duotone" className="nav-icon" />, visible: true },
      { id: "sites", label: "Sites", shortLabel: "Sites", icon: <Buildings size={18} weight="duotone" className="nav-icon" />, visible: hasPerm("sites:view") },
      { id: "employees", label: "Staff", shortLabel: "Staff", icon: <IdentificationCard size={18} weight="duotone" className="nav-icon" />, visible: hasPerm("employees:view") },
      { id: "inventory", label: "Site stock", shortLabel: "Stock", icon: <Package size={18} weight="duotone" className="nav-icon" />, visible: hasPerm("inventory:view") },
      { id: "payroll", label: "Wages", shortLabel: "Wages", icon: <CurrencyInr size={18} weight="duotone" className="nav-icon" />, visible: hasPerm("payroll:view") },
      {
        id: "users",
        label: "Users",
        shortLabel: "Users",
        icon: <UsersThree size={18} weight="duotone" className="nav-icon" />,
        visible: hasPerm("users:manage"),
      },
      {
        id: "studio",
        label: "Studio",
        shortLabel: "Studio",
        icon: <SlidersHorizontal size={18} weight="duotone" className="nav-icon" />,
        visible: hasPerm("rbac:manage") || hasPerm("branding:edit"),
      },
    ];
    return items.filter((i) => i.visible);
  }, [activeRole, livePerms]);

  useEffect(() => {
    if (!navItems.some((n) => n.id === page)) {
      setPage(navItems[0]?.id || "hub");
    }
  }, [navItems, page]);

  const closeModal = () => {
    const dlg = dialogRef.current;
    if (dlg && dlg.open) dlg.close();
    setActiveModal(null);
  };

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    const shouldShow = Boolean(activeModal) && !faceEnrollTarget;
    if (shouldShow && !dlg.open) {
      try {
        dlg.showModal();
      } catch {
        dlg.setAttribute("open", "true");
      }
    }
    if (!shouldShow && dlg.open) dlg.close();
  }, [activeModal, faceEnrollTarget]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "/") {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (["1", "2", "3", "4", "5", "6", "7"].includes(e.key)) {
        const idx = Number(e.key) - 1;
        if (navItems[idx]) setPage(navItems[idx].id);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [navItems]);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const target = (e.target as HTMLElement | null)?.closest?.(".glass-interactive") as HTMLElement | null;
      if (!target) return;
      const rect = target.getBoundingClientRect();
      target.style.setProperty("--mx", `${e.clientX - rect.left}px`);
      target.style.setProperty("--my", `${e.clientY - rect.top}px`);
    };
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    return () => window.removeEventListener("pointermove", onPointerMove);
  }, []);

  const pushToast = (message: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-3), { id, message }]);
    setTimeout(() => setToasts((prev) => prev.filter((tItem) => tItem.id !== id)), 3400);
  };

  const logAudit = (action: string) => {
    const now = new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });
    setAudit((prev) => [{ time: `${now} IST`, actor: activeRole.name, action }, ...prev.slice(0, 7)]);
  };

  const handleMarkAttendance = async (
    empId: string,
    status: EmployeeItem["statusToday"],
    method: string,
    siteId: string
  ) => {
    const site = sites.find((s) => s.id === siteId);
    const nowStr = new Date().toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
    if (apiConnected && !offlineMode && isUuid(empId)) {
      try {
        await wardenApi.manualAttendance({
          employee_id: empId,
          work_date: todayIso(),
          worked_minutes: status === "PRESENT" ? 480 : status === "HALF_DAY" ? 240 : 0,
          overtime_minutes: 0,
          status,
        });
      } catch (err) {
        pushToast(err instanceof Error ? err.message : "Failed to save attendance to Neon");
        return;
      }
    }
    setEmployees((prev) =>
      prev.map((e) =>
        e.id === empId
          ? {
              ...e,
              statusToday: status,
              punchTime: `${nowStr} IST`,
              gps: site ? `${site.lat.toFixed(4)}, ${site.lng.toFixed(4)}` : "22.5850, 88.3426",
              distM: Math.floor(14 + Math.random() * 26),
            }
          : e
      )
    );
    if (offlineMode) {
      setOfflineQueueCount((c) => c + 1);
      pushToast(`Queued offline (${method}) for ${empId}`);
    } else {
      pushToast(`Recorded ${status} via ${method}`);
    }
    logAudit(`Marked ${empId} ${status} (${method})`);
  };

  const handleEnrollFace = (empId: string) => {
    const emp = employees.find((e) => e.id === empId);
    setFaceEnrollTarget({
      mode: "existing",
      empId,
      empName: emp?.name || empId,
    });
  };

  const handleCompleteFaceEnroll = async (result: FaceCaptureResult) => {
    if (!faceEnrollTarget) return;
    if (faceEnrollTarget.mode === "new") {
      setPendingFaceCapture(result);
      setEmpForm((prev) => ({ ...prev, photoDataUrl: result.previewUrl }));
      if (result.photoBlob) {
        const file = new File([result.photoBlob], `face-${Date.now()}.jpg`, { type: "image/jpeg" });
        setPendingEmpPhotoFile(file);
      }
      setFaceEnrollTarget(null);
      pushToast("Captured 128-D face descriptor");
      return;
    }

    const { empId, empName } = faceEnrollTarget;
    let updatedPhotoUrl: string | undefined;
    if (apiConnected && isUuid(empId)) {
      await wardenApi.enrollFace({
        employee_id: empId,
        embedding: result.embedding,
        model_version: "vladmandic-face-api-128d",
      });
      if (result.photoBlob) {
        const file = new File([result.photoBlob], `face-${empId}.jpg`, { type: "image/jpeg" });
        const pRes = await wardenApi.uploadEmployeePhoto(empId, file).catch(() => null);
        if (pRes?.photo_url) {
          const resolved = resolveApiAssetUrl(pRes.photo_url);
          updatedPhotoUrl = `${resolved}${resolved.includes("?") ? "&" : "?"}v=${Date.now()}`;
        }
      }
    } else {
      updatedPhotoUrl = result.previewUrl;
    }
    setEmployees((prev) =>
      prev.map((e) =>
        e.id === empId
          ? { ...e, faceEnrolled: true, photoDataUrl: updatedPhotoUrl || e.photoDataUrl }
          : e
      )
    );
    setFaceEnrollTarget(null);
    pushToast(`Enrolled AI face profile for ${empName}`);
    logAudit(`Enrolled live 128-D face profile for ${empName}`);
  };

  const handleUpdateSiteGeofence = async (siteId: string, geofenceEnabled: boolean, radiusM: number) => {
    const clampedRadius = Math.max(25, Math.min(5000, Math.round(radiusM)));
    if (apiConnected && isUuid(siteId)) {
      await wardenApi.updateSite(siteId, {
        geofence_enabled: geofenceEnabled,
        radius_meters: clampedRadius,
      });
    }
    setSites((prev) =>
      prev.map((s) =>
        s.id === siteId ? { ...s, geofenceEnabled, radiusM: clampedRadius } : s
      )
    );
    pushToast(
      geofenceEnabled
        ? `Geofence updated: ${clampedRadius}m radius`
        : "Geofence turned off for this site"
    );
    logAudit(`Updated site geofence (${geofenceEnabled ? `${clampedRadius}m` : "OFF"})`);
  };

  const handleFaceCheckInSuccess = (res: FaceCheckInResult, _siteId: string) => {
    const inTime = formatIstTime(res.first_in);
    const outTime = formatIstTime(res.last_out);
    const statusNext: EmployeeItem["statusToday"] = res.punch_type === "OUT" ? "PRESENT" : "CHECKED_IN";
    setEmployees((prev) =>
      prev.map((e) => {
        if (e.name.toLowerCase() !== res.employee_name.toLowerCase() && e.id !== res.employee_code) {
          return e;
        }
        return {
          ...e,
          statusToday: statusNext,
          punchInTime: inTime || e.punchInTime,
          punchOutTime: outTime || e.punchOutTime,
          workedMinutes: res.worked_minutes != null ? res.worked_minutes : e.workedMinutes,
          missedPunchOut: false,
          punchTime: inTime ? (outTime ? `${inTime}–${outTime} IST` : `In ${inTime} IST`) : e.punchTime,
          distM: res.geofence_distance_m != null ? Math.round(res.geofence_distance_m) : e.distM,
        };
      })
    );
    pushToast(
      `${res.employee_name} — ${res.punch_type === "IN" ? "Punched In" : "Punched Out"}${
        res.geofence_distance_m != null ? ` (${Math.round(res.geofence_distance_m)}m)` : ""
      }`
    );
    logAudit(`AI Face ${res.punch_type} for ${res.employee_name}`);
  };

  const handleForcePunchOut = async (
    empId: string,
    attendanceDate: string,
    punchOutIso: string,
    reason: string
  ) => {
    let workedMinutes: number | null = null;
    if (apiConnected && isUuid(empId)) {
      const res = await wardenApi.forcePunchOut({
        employee_id: empId,
        attendance_date: attendanceDate,
        punch_out_time: punchOutIso,
        reason,
      });
      workedMinutes = res?.worked_minutes != null ? Number(res.worked_minutes) : null;
    }
    const outTime = formatIstTime(punchOutIso);
    setEmployees((prev) =>
      prev.map((e) =>
        e.id === empId
          ? {
              ...e,
              statusToday: "PRESENT",
              punchOutTime: outTime,
              workedMinutes: workedMinutes ?? e.workedMinutes,
              missedPunchOut: false,
              punchTime: e.punchInTime && outTime ? `${e.punchInTime}–${outTime} IST` : e.punchTime,
            }
          : e
      )
    );
    pushToast("Recorded Force Punch Out override");
    logAudit(`Force punch-out override for ${empId}: ${reason}`);
  };

  const handleResetUserPassword = async (userId: string) => {
    if (!apiConnected || !isUuid(userId)) {
      pushToast("Connect to backend to issue password reset links");
      return;
    }
    try {
      const targetUser = users.find((u) => u.id === userId);
      const userLabel = targetUser?.email || targetUser?.name || "user";
      const res = await wardenApi.adminResetUserPassword(userId);
      if (res.reset_url && navigator.clipboard) {
        navigator.clipboard.writeText(res.reset_url).catch(() => {});
      }
      pushToast(
        res.email_sent
          ? `Reset email sent to ${userLabel} (link also copied)`
          : `Reset link copied for ${userLabel} (share via WhatsApp)`
      );
      logAudit(`Issued password reset for ${userLabel}`);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Failed to create password reset link");
    }
  };

  const handleUploadEmployeePhoto = async (empId: string, file: File) => {
    if (apiConnected && isUuid(empId)) {
      try {
        const res = await wardenApi.uploadEmployeePhoto(empId, file);
        const rawUrl = res?.photo_url || `/api/v1/shifts/employees/${empId}/photo`;
        const resolved = resolveApiAssetUrl(rawUrl);
        const bust = `${resolved}${resolved.includes("?") ? "&" : "?"}v=${Date.now()}`;
        setEmployees((prev) => prev.map((e) => (e.id === empId ? { ...e, photoDataUrl: bust } : e)));
        pushToast("Saved employee photo");
        return;
      } catch (err) {
        pushToast(err instanceof Error ? err.message : "Failed to upload photo");
        return;
      }
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setEmployees((prev) => prev.map((e) => (e.id === empId ? { ...e, photoDataUrl: reader.result as string } : e)));
        pushToast("Updated employee photo");
      }
    };
    reader.readAsDataURL(file);
  };

  const ensureDepartmentId = async (deptName: string): Promise<string> => {
    const clean = deptName.trim() || "Operations";
    const existing = departments.find((d) => d.name.toLowerCase() === clean.toLowerCase());
    if (existing) return existing.id;
    const code = `DEP-${clean.replace(/[^A-Za-z]/g, "").slice(0, 4).toUpperCase() || "OPS"}-${Math.floor(10 + Math.random() * 89)}`;
    const created = await wardenApi.createDepartment({ code, name: clean });
    const mapped = { id: String(created.id), code: created.code, name: created.name };
    setDepartments((prev) => [...prev, mapped]);
    return mapped.id;
  };

  const ensureWarehouseForSite = async (siteId: string): Promise<string | null> => {
    const site = sites.find((s) => s.id === siteId);
    if (site?.warehouseId && isUuid(site.warehouseId)) return site.warehouseId;
    const bySite = warehouses.find((w) => w.site_id === siteId);
    if (bySite && isUuid(bySite.id)) return bySite.id;
    if (site && site.code) {
      const byCode = warehouses.find((w) => w.code === site.code);
      if (byCode && isUuid(byCode.id)) return byCode.id;
    }
    const name = site?.name || "Main Store";
    const code = site?.code || `WH-${name.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase() || "STR"}-${Math.floor(10 + Math.random() * 89)}`;
    const created = await wardenApi.createWarehouse({
      code,
      name,
      site_id: isUuid(siteId) ? siteId : null,
    });
    const whId = String(created.id);
    setWarehouses((prev) => [...prev, { id: whId, code, name, site_id: isUuid(siteId) ? siteId : null }]);
    if (site) {
      setSites((prev) => prev.map((s) => (s.id === siteId ? { ...s, warehouseId: whId } : s)));
    }
    return whId;
  };

  const handleSaveSite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!siteForm.name.trim()) return;
    const siteName = siteForm.name.trim();
    const lat = Number(siteForm.lat) || 22.5726;
    const lng = Number(siteForm.lng) || 88.3639;
    const radiusM = Math.max(25, Math.min(5000, Number(siteForm.radiusM) || 150));
    const geofenceEnabled = siteForm.geofenceEnabled;
    const code = `WH-${siteName.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase() || "NEW"}-${Math.floor(10 + Math.random() * 89)}`;
    let id = code;
    let warehouseId: string | undefined;
    if (apiConnected) {
      try {
        const res = await wardenApi.createSite({
          name: siteName,
          code,
          latitude: lat,
          longitude: lng,
          radius_meters: radiusM,
          geofence_enabled: geofenceEnabled,
        });
        id = String(res.id);
        const wh = await wardenApi.createWarehouse({ code, name: siteName, site_id: id }).catch(() => null);
        if (wh?.id) {
          warehouseId = String(wh.id);
          setWarehouses((prev) => [...prev, { id: warehouseId!, code, name: siteName, site_id: id }]);
        }
      } catch (err) {
        pushToast(err instanceof Error ? err.message : "Failed to save site to Neon");
        return;
      }
    }
    const newSite: WorkSite = { id, code, warehouseId, name: siteName, lat, lng, radiusM, geofenceEnabled, active: true };
    setSites((prev) => [...prev, newSite]);
    setSelectedSiteId(id);
    closeModal();
    setSiteForm({ name: "", lat: "22.5726", lng: "88.3639", radiusM: "150", geofenceEnabled: true });
    pushToast(`Created site ${newSite.name}`);
    logAudit(`Created work site ${newSite.name}`);
  };

  const handleOpenEmployeeModal = (editId: string | null, defaultSiteId: string) => {
    setEditingEmpId(editId);
    setPendingEmpPhotoFile(null);
    setPendingFaceCapture(null);
    if (editId) {
      const existing = employees.find((e) => e.id === editId);
      if (existing) {
        setEmpForm({
          name: existing.name,
          phone: existing.phone,
          joinedAt: existing.joinedAt,
          photoDataUrl: existing.photoDataUrl,
          aadhaarNo: existing.aadhaarNo,
          panNo: existing.panNo,
          voterIdNo: existing.voterIdNo,
          dept: existing.dept,
          siteId: existing.siteId,
          shift: existing.shift,
          payType: existing.payType,
          rate: String(existing.rate),
          otHours: String(existing.otHours),
          allowances: String(existing.allowances),
          deductions: String(existing.deductions),
        });
      }
    } else {
      setEmpForm({
        name: "",
        phone: "",
        joinedAt: todayIso(),
        photoDataUrl: "",
        aadhaarNo: "",
        panNo: "",
        voterIdNo: "",
        dept: "Operations",
        siteId: defaultSiteId || visibleSites[0]?.id || "",
        shift: shifts[0] ? `${shifts[0].name} (${shifts[0].startTime})` : "Day Shift",
        payType: "DAILY",
        rate: "800",
        otHours: "0",
        allowances: "0",
        deductions: "0",
      });
    }
    setActiveModal("employee");
  };

  const handleSaveEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!empForm.name.trim()) return;
    const deptName = empForm.dept.trim() || "Operations";
    const resolvedSiteId = empForm.siteId || visibleSites[0]?.id || "";
    const joinedIso = /^\d{4}-\d{2}-\d{2}$/.test(empForm.joinedAt.trim()) ? empForm.joinedAt.trim() : todayIso();
    const rateNum = Number(empForm.rate) || 0;
    const allowanceNum = Number(empForm.allowances) || 0;
    const deductionNum = Number(empForm.deductions) || 0;

    if (editingEmpId) {
      let updated: Partial<EmployeeItem> = {};
      if (apiConnected && isUuid(editingEmpId)) {
        try {
          const departmentId = await ensureDepartmentId(deptName);
          const payload: Record<string, unknown> = {
            full_name: empForm.name.trim(),
            phone: empForm.phone.trim(),
            joined_at: joinedIso,
            department_id: departmentId,
            site_id: isUuid(resolvedSiteId) ? resolvedSiteId : null,
            designation: deptName,
          };
          if (empForm.aadhaarNo.trim() && !empForm.aadhaarNo.includes("•")) payload.aadhaar_no = empForm.aadhaarNo.trim();
          if (empForm.panNo.trim() && !empForm.panNo.includes("•")) payload.pan_no = empForm.panNo.trim().toUpperCase();
          if (empForm.voterIdNo.trim() && !empForm.voterIdNo.includes("•")) payload.voter_id_no = empForm.voterIdNo.trim().toUpperCase();
          const res = await wardenApi.updateEmployee(editingEmpId, payload);
          await wardenApi
            .upsertWageProfile({
              employee_id: editingEmpId,
              pay_mode: empForm.payType,
              base_rate: rateNum,
              fixed_allowance: allowanceNum,
              other_deductions: deductionNum,
            })
            .catch(() => undefined);
          updated = {
            aadhaarNo: res.aadhaar_masked || empForm.aadhaarNo.trim(),
            panNo: res.pan_masked || empForm.panNo.trim().toUpperCase(),
            voterIdNo: res.voter_id_masked || empForm.voterIdNo.trim().toUpperCase(),
          };
          if (pendingEmpPhotoFile) {
            const pRes = await wardenApi.uploadEmployeePhoto(editingEmpId, pendingEmpPhotoFile).catch(() => null);
            if (pRes?.photo_url) {
              const resolved = resolveApiAssetUrl(pRes.photo_url);
              updated.photoDataUrl = `${resolved}${resolved.includes("?") ? "&" : "?"}v=${Date.now()}`;
            }
          }
        } catch (err) {
          pushToast(err instanceof Error ? err.message : "Failed to update employee in Neon");
          return;
        }
      }
      setEmployees((prev) =>
        prev.map((emp) =>
          emp.id === editingEmpId
            ? {
                ...emp,
                name: empForm.name.trim(),
                phone: empForm.phone.trim(),
                joinedAt: joinedIso,
                photoDataUrl: updated.photoDataUrl ?? empForm.photoDataUrl,
                aadhaarNo: updated.aadhaarNo ?? empForm.aadhaarNo.trim(),
                panNo: updated.panNo ?? empForm.panNo.trim().toUpperCase(),
                voterIdNo: updated.voterIdNo ?? empForm.voterIdNo.trim().toUpperCase(),
                dept: deptName,
                siteId: resolvedSiteId,
                shift: empForm.shift,
                payType: empForm.payType,
                rate: rateNum,
                otHours: Number(empForm.otHours) || 0,
                allowances: allowanceNum,
                deductions: deductionNum,
              }
            : emp
        )
      );
      pushToast(`Updated ${empForm.name}`);
      logAudit(`Updated employee ${editingEmpId}`);
    } else {
      if (!pendingFaceCapture) {
        pushToast("Live face capture is mandatory before onboarding a worker");
        return;
      }
      let newId = `EMP-${101 + employees.length}`;
      let aadhaarDisplay = empForm.aadhaarNo.trim();
      let panDisplay = empForm.panNo.trim().toUpperCase();
      let voterDisplay = empForm.voterIdNo.trim().toUpperCase();
      let savedPhotoUrl = empForm.photoDataUrl;
      if (apiConnected) {
        try {
          const departmentId = await ensureDepartmentId(deptName);
          const empCode = `EMP-${Date.now().toString().slice(-5)}`;
          const res = await wardenApi.createEmployee({
            employee_code: empCode,
            full_name: empForm.name.trim(),
            phone: empForm.phone.trim(),
            joined_at: joinedIso,
            aadhaar_no: empForm.aadhaarNo.trim(),
            pan_no: empForm.panNo.trim().toUpperCase(),
            voter_id_no: empForm.voterIdNo.trim().toUpperCase(),
            department_id: departmentId,
            site_id: isUuid(resolvedSiteId) ? resolvedSiteId : null,
            designation: deptName,
          });
          newId = String(res.id);
          aadhaarDisplay = res.aadhaar_masked || aadhaarDisplay;
          panDisplay = res.pan_masked || panDisplay;
          voterDisplay = res.voter_id_masked || voterDisplay;
          await wardenApi
            .upsertWageProfile({
              employee_id: newId,
              pay_mode: empForm.payType,
              base_rate: rateNum,
              fixed_allowance: allowanceNum,
              other_deductions: deductionNum,
            })
            .catch(() => undefined);
          const photoToUpload =
            pendingEmpPhotoFile ||
            (pendingFaceCapture?.photoBlob
              ? new File([pendingFaceCapture.photoBlob], `face-${newId}.jpg`, { type: "image/jpeg" })
              : null);
          if (photoToUpload) {
            const pRes = await wardenApi.uploadEmployeePhoto(newId, photoToUpload).catch(() => null);
            if (pRes?.photo_url) {
              const resolved = resolveApiAssetUrl(pRes.photo_url);
              savedPhotoUrl = `${resolved}${resolved.includes("?") ? "&" : "?"}v=${Date.now()}`;
            }
          }
          if (pendingFaceCapture?.embedding?.length === 128) {
            await wardenApi.enrollFace({
              employee_id: newId,
              embedding: pendingFaceCapture.embedding,
              model_version: "vladmandic-face-api-128d",
            });
          }
        } catch (err) {
          pushToast(err instanceof Error ? err.message : "Failed to save employee to Neon");
          return;
        }
      }
      const created: EmployeeItem = {
        id: newId,
        name: empForm.name.trim(),
        phone: empForm.phone.trim(),
        joinedAt: joinedIso,
        photoDataUrl: savedPhotoUrl,
        aadhaarNo: aadhaarDisplay,
        panNo: panDisplay,
        voterIdNo: voterDisplay,
        dept: deptName,
        siteId: resolvedSiteId,
        shift: empForm.shift,
        payType: empForm.payType,
        rate: rateNum,
        faceEnrolled: Boolean(pendingFaceCapture?.embedding?.length === 128),
        statusToday: "PENDING",
        punchTime: null,
        gps: null,
        distM: null,
        otHours: Number(empForm.otHours) || 0,
        allowances: allowanceNum,
        deductions: deductionNum,
        isLeft: false,
        leftAt: null,
      };
      setEmployees((prev) => [created, ...prev]);
      pushToast(`Added ${created.name}`);
      logAudit(`Added employee ${created.name}`);
    }
    closeModal();
  };

  const handleOpenShiftModal = (shiftId: string | null) => {
    setEditingShiftId(shiftId);
    if (shiftId) {
      const sh = shifts.find((s) => s.id === shiftId);
      if (sh) {
        setShiftForm({
          name: sh.name,
          startTime: sh.startTime,
          endTime: sh.endTime,
          graceMin: String(sh.graceMin),
          allowance: String(sh.allowance),
        });
      }
    } else {
      setShiftForm({ name: "", startTime: "14:00", endTime: "22:00", graceMin: "15", allowance: "60" });
    }
    setActiveModal("shift");
  };

  const handleSaveShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shiftForm.name.trim()) return;
    const graceMinutes = Math.max(0, Number(shiftForm.graceMin) || 0);
    const dailyAllowance = Math.max(0, Number(shiftForm.allowance) || 0);
    if (editingShiftId) {
      if (apiConnected && isUuid(editingShiftId)) {
        try {
          await wardenApi.updateShift(editingShiftId, {
            name: shiftForm.name.trim(),
            start_time: shiftForm.startTime,
            end_time: shiftForm.endTime,
            grace_minutes: graceMinutes,
            daily_allowance: dailyAllowance,
          });
        } catch (err) {
          pushToast(err instanceof Error ? err.message : "Failed to update shift in Neon");
          return;
        }
      }
      setShifts((prev) =>
        prev.map((s) =>
          s.id === editingShiftId
            ? {
                ...s,
                name: shiftForm.name.trim(),
                startTime: shiftForm.startTime,
                endTime: shiftForm.endTime,
                graceMin: graceMinutes,
                allowance: dailyAllowance,
              }
            : s
        )
      );
      pushToast(`Updated shift ${shiftForm.name}`);
    } else {
      let id = `SHF-${Date.now().toString().slice(-3)}`;
      if (apiConnected) {
        try {
          const res = await wardenApi.createShift({
            name: shiftForm.name.trim(),
            start_time: shiftForm.startTime,
            end_time: shiftForm.endTime,
            grace_minutes: graceMinutes,
            daily_allowance: dailyAllowance,
            is_active: true,
          });
          id = String(res.id);
        } catch (err) {
          pushToast(err instanceof Error ? err.message : "Failed to create shift in Neon");
          return;
        }
      }
      const created: ShiftDef = {
        id,
        name: shiftForm.name.trim(),
        startTime: shiftForm.startTime,
        endTime: shiftForm.endTime,
        graceMin: graceMinutes,
        allowance: dailyAllowance,
        active: true,
      };
      setShifts((prev) => [...prev, created]);
      pushToast(`Created shift ${created.name}`);
    }
    closeModal();
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleForm.name.trim()) return;
    let id = `rule-${Date.now()}`;
    const value = Number(ruleForm.value) || 0;
    if (apiConnected) {
      try {
        const res = await wardenApi.createWageRule({
          name: ruleForm.name.trim(),
          rule_type: ruleForm.ruleType,
          calc_mode: ruleForm.calcMode,
          value,
          is_active: true,
        });
        id = String(res.id);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : "Failed to create wage rule in Neon");
        return;
      }
    }
    const created: WageRule = {
      id,
      name: ruleForm.name.trim(),
      ruleType: ruleForm.ruleType,
      calcMode: ruleForm.calcMode,
      value,
      active: true,
    };
    setWageRules((prev) => [...prev, created]);
    closeModal();
    setRuleForm({ name: "", ruleType: "BONUS", calcMode: "FIXED", value: "500" });
    pushToast(`Added wage rule "${created.name}"`);
    logAudit(`Created wage rule ${created.name}`);
  };

  const handleSaveStockMove = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Math.max(1, Number(stockForm.qty) || 0);
    const master = items.find((it) => it.sku === stockForm.sku);
    const found = stock.find((s) => s.sku === stockForm.sku && (!selectedSiteId || s.siteId === selectedSiteId)) || stock.find((s) => s.sku === stockForm.sku);
    let createdNewStock = false;
    let resolvedItem: StockItem;
    if (found) {
      resolvedItem = found;
    } else {
      if (!master) {
        pushToast("Select a valid SKU first");
        return;
      }
      resolvedItem = {
        sku: master.sku,
        name: master.name,
        siteId: selectedSiteId || visibleSites[0]?.id || "UNASSIGNED",
        onHand: 0,
        reorderAt: master.defaultReorder,
        unit: master.baseUnit,
        binLocation: "Main",
        batchNo: "—",
        expiryDate: null,
        unitCost: master.unitCost,
      };
      createdNewStock = true;
    }
    const isOut = stockForm.purpose === "SITE_USE";
    const delta = isOut ? -qty : qty;
    const nextBal = Math.max(0, resolvedItem.onHand + delta);
    const entryType: LedgerEntry["type"] = isOut ? "OUT" : "IN";
    let entryId = `LDG-${9085 + ledger.length}`;

    if (apiConnected) {
      if (!master?.id || !isUuid(master.id)) {
        pushToast("Item is not synced with Neon yet");
        return;
      }
      const targetSiteId = resolvedItem.siteId !== "UNASSIGNED" ? resolvedItem.siteId : visibleSites[0]?.id || "";
      if (!targetSiteId) {
        pushToast("Create a site before posting stock movements");
        return;
      }
      try {
        const warehouseId = await ensureWarehouseForSite(targetSiteId);
        if (!warehouseId) {
          pushToast("No warehouse linked to this site");
          return;
        }
        const res = await wardenApi.postMove({
          warehouse_id: warehouseId,
          site_id: isUuid(targetSiteId) ? targetSiteId : null,
          item_id: master.id,
          move_type: stockForm.purpose,
          qty,
          unit_cost: resolvedItem.unitCost,
          reference_no: stockForm.note || "Site stock move",
        });
        entryId = String(res.id);
        resolvedItem = { ...resolvedItem, siteId: targetSiteId };
      } catch (err) {
        pushToast(err instanceof Error ? err.message : "Failed to post stock movement");
        return;
      }
    }

    setStock((prev) =>
      createdNewStock
        ? [...prev, { ...resolvedItem, onHand: nextBal }]
        : prev.map((s) => (s.sku === resolvedItem.sku && s.siteId === resolvedItem.siteId ? { ...s, onHand: nextBal } : s))
    );
    setLedger((prev) => [
      {
        id: entryId,
        time: "Just now",
        type: entryType,
        purpose: stockForm.purpose,
        sku: resolvedItem.sku,
        siteId: resolvedItem.siteId,
        delta,
        balance: nextBal,
        note: stockForm.note || "Site stock move",
      },
      ...prev,
    ]);
    closeModal();
    pushToast(`Posted ${stockForm.purpose.replace("_", " ")} ${qty} × ${resolvedItem.sku}`);
    logAudit(`${stockForm.purpose} ${qty} × ${resolvedItem.sku}`);
  };

  const handleOpenItemModal = (sku: string | null) => {
    setEditingItemSku(sku);
    if (sku) {
      const it = items.find((x) => x.sku === sku);
      if (it) {
        setItemForm({
          sku: it.sku,
          name: it.name,
          group: it.group,
          baseUnit: it.baseUnit,
          packUnit: it.packUnit,
          packFactor: String(it.packFactor),
          defaultReorder: String(it.defaultReorder),
          unitCost: String(it.unitCost),
          barcode: it.barcode,
        });
      }
    } else {
      setItemForm({
        sku: `SKU-${620 + items.length}`,
        name: "",
        group: "Packaging",
        baseUnit: "pcs",
        packUnit: "box",
        packFactor: "10",
        defaultReorder: "40",
        unitCost: "150",
        barcode: `8901${620 + items.length}001`,
      });
    }
    setActiveModal("item");
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemForm.sku.trim() || !itemForm.name.trim()) return;
    const sku = itemForm.sku.trim().toUpperCase();
    const payload: ItemMaster = {
      sku,
      name: itemForm.name.trim(),
      group: itemForm.group,
      baseUnit: itemForm.baseUnit.trim() || "pcs",
      packUnit: itemForm.packUnit.trim() || "box",
      packFactor: Math.max(1, Number(itemForm.packFactor) || 1),
      defaultReorder: Math.max(0, Number(itemForm.defaultReorder) || 0),
      unitCost: Math.max(0, Number(itemForm.unitCost) || 0),
      barcode: itemForm.barcode.trim() || "8900000000",
      active: true,
    };
    if (editingItemSku) {
      const existing = items.find((x) => x.sku === editingItemSku);
      if (apiConnected && existing?.id && isUuid(existing.id)) {
        try {
          await wardenApi.updateItem(existing.id, {
            name: payload.name,
            item_group: payload.group,
            barcode: payload.barcode,
            uom: payload.baseUnit,
            pack_uom: payload.packUnit,
            pack_size: payload.packFactor,
            default_cost: payload.unitCost,
            reorder_level: payload.defaultReorder,
          });
        } catch (err) {
          pushToast(err instanceof Error ? err.message : "Failed to update SKU in Neon");
          return;
        }
      }
      setItems((prev) => prev.map((x) => (x.sku === editingItemSku ? { ...x, ...payload } : x)));
      setStock((prev) =>
        prev.map((s) =>
          s.sku === editingItemSku
            ? { ...s, name: payload.name, unit: payload.baseUnit, reorderAt: payload.defaultReorder, unitCost: payload.unitCost }
            : s
        )
      );
      pushToast(`Updated item ${payload.sku}`);
    } else {
      let itemId: string | undefined;
      if (apiConnected) {
        try {
          const res = await wardenApi.createItem({
            sku: payload.sku,
            name: payload.name,
            item_group: payload.group,
            barcode: payload.barcode,
            uom: payload.baseUnit,
            pack_uom: payload.packUnit,
            pack_size: payload.packFactor,
            default_cost: payload.unitCost,
            reorder_level: payload.defaultReorder,
            is_active: true,
          });
          itemId = String(res.id);
        } catch (err) {
          pushToast(err instanceof Error ? err.message : "Failed to save SKU to Neon");
          return;
        }
      }
      const savedItem: ItemMaster = { ...payload, id: itemId };
      setItems((prev) => [savedItem, ...prev]);
      const defaultSite = visibleSites.find((s) => s.id === selectedSiteId) || visibleSites[0];
      if (defaultSite) {
        setStock((prev) => [
          {
            sku: payload.sku,
            name: payload.name,
            siteId: defaultSite.id,
            binLocation: "Store > New",
            batchNo: "B-2612",
            expiryDate: null,
            onHand: 0,
            reorderAt: payload.defaultReorder,
            unit: payload.baseUnit,
            unitCost: payload.unitCost,
          },
          ...prev,
        ]);
      }
      pushToast(`Created item ${payload.sku}`);
    }
    closeModal();
  };

  const handleSaveReconcile = async (e: React.FormEvent) => {
    e.preventDefault();
    const row =
      stock.find((s) => s.sku === reconcileForm.sku && s.siteId === reconcileForm.siteId) ||
      visibleStock[0];
    if (!row) {
      pushToast("No stock row selected to reconcile");
      return;
    }
    const counted = Math.max(0, Number(reconcileForm.countedQty) || 0);
    const delta = counted - row.onHand;
    if (delta === 0) {
      closeModal();
      pushToast(`${row.sku} already matches counted quantity (${counted})`);
      return;
    }
    let entryId = `LDG-${9085 + ledger.length}`;
    if (apiConnected) {
      const master = items.find((it) => it.sku === row.sku);
      if (!master?.id || !isUuid(master.id)) {
        pushToast("Item is not synced with Neon yet");
        return;
      }
      try {
        const warehouseId = await ensureWarehouseForSite(row.siteId);
        if (!warehouseId) {
          pushToast("No warehouse linked to this site");
          return;
        }
        const res = await wardenApi.postMove({
          warehouse_id: warehouseId,
          site_id: isUuid(row.siteId) ? row.siteId : null,
          item_id: master.id,
          move_type: "RECONCILE",
          qty: delta,
          unit_cost: row.unitCost,
          reference_no: reconcileForm.note || "Physical stock count",
        });
        entryId = String(res.id);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : "Failed to post reconciliation");
        return;
      }
    }
    setStock((prev) => prev.map((s) => (s.sku === row.sku && s.siteId === row.siteId ? { ...s, onHand: counted } : s)));
    setLedger((prev) => [
      {
        id: entryId,
        time: "Just now",
        type: "ADJUST",
        purpose: "RECONCILE",
        sku: row.sku,
        siteId: row.siteId,
        delta,
        balance: counted,
        note: reconcileForm.note || "Physical stock count",
      },
      ...prev,
    ]);
    closeModal();
    pushToast(`Reconciled ${row.sku} to ${counted} ${row.unit}`);
    logAudit(`Reconciled ${row.sku} (${delta >= 0 ? "+" : ""}${delta})`);
  };

  const handleReverseLedger = async (entryId: string) => {
    const orig = ledger.find((l) => l.id === entryId);
    if (!orig || orig.reversed) return;
    let revId = `LDG-${9085 + ledger.length}`;
    if (apiConnected && isUuid(entryId)) {
      try {
        const res = await wardenApi.reverseMove(entryId);
        revId = String(res.id);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : "Failed to reverse ledger entry");
        return;
      }
    }
    const revDelta = -orig.delta;
    const st = stock.find((s) => s.sku === orig.sku && s.siteId === orig.siteId);
    const nextBal = Math.max(0, (st?.onHand ?? orig.balance) + revDelta);
    setStock((prev) => prev.map((s) => (s.sku === orig.sku && s.siteId === orig.siteId ? { ...s, onHand: nextBal } : s)));
    setLedger((prev) => [
      {
        id: revId,
        time: "Just now",
        type: "REVERSAL",
        purpose: "REVERSAL",
        sku: orig.sku,
        siteId: orig.siteId,
        delta: revDelta,
        balance: nextBal,
        note: `Reversal of ${orig.id}`,
      },
      ...prev.map((l) => (l.id === entryId ? { ...l, reversed: true } : l)),
    ]);
    pushToast(`Reversed entry ${orig.id}`);
    logAudit(`Reversed ledger ${orig.id}`);
  };

  const handleSaveLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    const empId = leaveForm.empId || visibleEmployees[0]?.id || "";
    const siteId = leaveForm.siteId || selectedSiteId || "";
    if (!empId) {
      pushToast("Add an employee before recording leave");
      return;
    }
    const days = Math.max(0.5, Number(leaveForm.days) || 1);
    const startIso = /^\d{4}-\d{2}-\d{2}$/.test(leaveForm.fromDate) ? leaveForm.fromDate : todayIso();
    const endIso = /^\d{4}-\d{2}-\d{2}$/.test(leaveForm.toDate) ? leaveForm.toDate : startIso;
    let id = `LV-${302 + leaves.length}`;
    let status: LeaveRequest["status"] = "PENDING";
    if (apiConnected && isUuid(empId)) {
      try {
        const res = await wardenApi.createLeave({
          employee_id: empId,
          site_id: isUuid(siteId) ? siteId : null,
          leave_type: leaveForm.leaveType,
          start_date: startIso,
          end_date: endIso,
          days,
          reason: leaveForm.reason || "Leave request",
        });
        id = String(res.id);
        status = (res.status as LeaveRequest["status"]) || "PENDING";
      } catch (err) {
        pushToast(err instanceof Error ? err.message : "Failed to save leave");
        return;
      }
    }
    const newLeave: LeaveRequest = {
      id,
      empId,
      siteId,
      leaveType: leaveForm.leaveType,
      days,
      fromDate: startIso,
      toDate: endIso,
      reason: leaveForm.reason || "Leave request",
      status,
    };
    setLeaves((prev) => [newLeave, ...prev]);
    closeModal();
    pushToast(`Recorded ${newLeave.leaveType} leave`);
    logAudit(`Added ${newLeave.leaveType} leave for ${newLeave.empId}`);
  };

  const handleSaveClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    const empId = claimForm.empId || visibleEmployees[0]?.id || "";
    const siteId = claimForm.siteId || selectedSiteId || "";
    if (!empId) {
      pushToast("Add an employee before recording a claim");
      return;
    }
    const amount = Math.max(1, Number(claimForm.amount) || 0);
    let id = `AC-${203 + advances.length}`;
    if (apiConnected && isUuid(empId)) {
      try {
        const res = await wardenApi.createClaim({
          employee_id: empId,
          site_id: isUuid(siteId) ? siteId : null,
          claim_type: claimForm.kind,
          amount,
          description: claimForm.note || claimForm.kind,
        });
        id = String(res.id);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : "Failed to save claim");
        return;
      }
    }
    const newClaim: AdvanceClaim = {
      id,
      empId,
      siteId,
      kind: claimForm.kind,
      amount,
      note: claimForm.note || claimForm.kind,
      date: todayIso(),
      status: "APPROVED",
    };
    setAdvances((prev) => [newClaim, ...prev]);
    closeModal();
    pushToast(`Added ${newClaim.kind} (${formatMoney(newClaim.amount)})`);
    logAudit(`Recorded ${newClaim.kind} for ${newClaim.empId}`);
  };

  const handleSaveTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Math.max(1, Number(transferForm.qty) || 0);
    const src =
      stock.find((s) => s.sku === transferForm.sku && (!transferForm.fromSiteId || s.siteId === transferForm.fromSiteId)) ||
      stock.find((s) => s.sku === transferForm.sku) ||
      visibleStock[0];
    if (!src) {
      pushToast("No source stock available to transfer");
      return;
    }
    const destSiteId = transferForm.toSiteId || sites.find((s) => s.id !== src.siteId)?.id || "";
    if (!destSiteId || destSiteId === src.siteId) {
      pushToast("Choose a different destination site");
      return;
    }
    let outId = `LDG-${9085 + ledger.length}`;
    if (apiConnected) {
      const master = items.find((it) => it.sku === src.sku);
      if (!master?.id || !isUuid(master.id)) {
        pushToast("Item is not synced with Neon yet");
        return;
      }
      try {
        const fromWh = await ensureWarehouseForSite(src.siteId);
        const toWh = await ensureWarehouseForSite(destSiteId);
        if (!fromWh || !toWh || fromWh === toWh) {
          pushToast("Source and destination sites must map to distinct warehouses");
          return;
        }
        const entries = await wardenApi.postTransfer({
          from_warehouse_id: fromWh,
          to_warehouse_id: toWh,
          item_id: master.id,
          qty,
          reference_no: transferForm.note || "Inter-site transfer",
        });
        if (entries?.[0]?.id) outId = String(entries[0].id);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : "Transfer failed");
        return;
      }
    }
    const nextSrcBal = Math.max(0, src.onHand - qty);
    const existingDest = stock.find((s) => s.sku === src.sku && s.siteId === destSiteId);
    const nextDestBal = (existingDest?.onHand ?? 0) + qty;
    setStock((prev) => {
      const updated = prev.map((s) =>
        s.sku === src.sku && s.siteId === src.siteId
          ? { ...s, onHand: nextSrcBal }
          : s.sku === src.sku && s.siteId === destSiteId
            ? { ...s, onHand: nextDestBal }
            : s
      );
      if (!existingDest) {
        updated.push({
          ...src,
          siteId: destSiteId,
          onHand: nextDestBal,
        });
      }
      return updated;
    });
    setLedger((prev) => [
      {
        id: outId,
        time: "Just now",
        type: "TRANSFER",
        purpose: "TRANSFER",
        sku: src.sku,
        siteId: destSiteId,
        delta: qty,
        balance: nextDestBal,
        note: `From ${src.siteId}: ${transferForm.note}`,
      },
      ...prev,
    ]);
    closeModal();
    pushToast(`Transferred ${qty} × ${src.sku}`);
    logAudit(`Transferred ${qty} × ${src.sku} → ${transferForm.toSiteId}`);
  };

  const resolveBackendRoleName = (role?: RoleDef) => {
    if (!role) return "SiteSupervisor";
    if (role.backendName) return role.backendName;
    if (role.name === "Super Admin") return "SuperAdmin";
    if (role.name === "HR Manager") return "HRManager";
    if (role.name === "Site Supervisor") return "SiteSupervisor";
    if (role.name === "StoreKeeper" || role.name === "Storekeeper") return "StoreKeeper";
    if (role.name === "Viewer" || role.name === "Executive (Read-Only)") return "Viewer";
    return role.name;
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteForm.email.trim()) return;
    const origin = typeof window !== "undefined" ? window.location.origin : "https://warden007.vercel.app";
    let token = `wd-${Math.random().toString(36).slice(2, 10)}`;
    let invId = `INV-${203 + invites.length}`;
    let inviteUrl = `${origin}/invite/${token}`;
    let inviteEmailSent = false;
    const targetRole = roles.find((r) => r.id === inviteForm.roleId);
    const assignedSites =
      targetRole?.scopeMode === "ALL" ? [] : inviteForm.siteId ? [inviteForm.siteId] : [];
    if (apiConnected) {
      try {
        const res = await wardenApi.createInvite({
          email: inviteForm.email.trim(),
          role_name: resolveBackendRoleName(targetRole),
          team_name: inviteForm.team.trim() || "Operations",
          expires_in_days: 7,
          assigned_site_ids: assignedSites.filter(isUuid),
        });
        invId = String(res.id);
        token = res.token || token;
        inviteUrl = `${origin}/invite/${token}`;
        inviteEmailSent = Boolean((res as any).email_sent);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : "Failed to create invite in Neon");
        return;
      }
    }
    const created: InviteLink = {
      id: invId,
      token,
      url: inviteUrl,
      email: inviteForm.email.trim(),
      inviteeName: inviteForm.name.trim() || undefined,
      roleId: inviteForm.roleId,
      team: inviteForm.team.trim() || "Operations",
      managerId: inviteForm.managerId || null,
      assignedSites,
      status: "PENDING",
      expiresAt: "7 days",
    };
    setInvites((prev) => [created, ...prev]);
    closeModal();
    setInviteForm((p) => ({ ...p, name: "", email: "" }));
    if (navigator.clipboard) navigator.clipboard.writeText(inviteUrl).catch(() => {});
    pushToast(
      inviteEmailSent
        ? `Invitation emailed directly to ${created.email} (link also copied)`
        : `Created invite link for ${created.inviteeName || created.email} (copied to clipboard)`
    );
    logAudit(`Sent invite link to ${created.email}`);
  };

  const handleRegenerateInvite = async (inv: InviteLink) => {
    const origin = typeof window !== "undefined" ? window.location.origin : "https://warden007.vercel.app";
    let token = `wd-${Math.random().toString(36).slice(2, 10)}`;
    let nextId = `INV-${Date.now()}`;
    let inviteUrl = `${origin}/invite/${token}`;
    const targetRole = roles.find((r) => r.id === inv.roleId);
    if (apiConnected) {
      try {
        const res = await wardenApi.createInvite({
          email: inv.email,
          role_name: resolveBackendRoleName(targetRole),
          team_name: inv.team || "Operations",
          expires_in_days: 7,
          assigned_site_ids: (inv.assignedSites || []).filter(isUuid),
        });
        nextId = String(res.id);
        token = res.token || token;
        inviteUrl = `${origin}/invite/${token}`;
      } catch (err) {
        pushToast(err instanceof Error ? err.message : "Failed to regenerate invite");
        return;
      }
    }
    setInvites((prev) =>
      prev.map((x) =>
        x.id === inv.id
          ? { ...x, id: nextId, token, url: inviteUrl, status: "PENDING", expiresAt: "7 days" }
          : x
      )
    );
    pushToast(`Regenerated invite link for ${inv.email}`);
    logAudit(`Regenerated invite link for ${inv.email}`);
  };

  const handleOpenEditUserModal = (userId: string) => {
    const u = users.find((x) => x.id === userId);
    if (!u) return;
    setEditUserId(userId);
    setEditUserForm({
      roleId: u.roleId,
      team: u.team,
      managerId: u.managerId || "",
      assignedSites: u.assignedSites || [],
    });
    setActiveModal("editUser");
  };

  const handleSaveEditUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUserId) return;
    const targetUser = users.find((u) => u.id === editUserId);
    const targetRole = roles.find((r) => r.id === editUserForm.roleId);
    const nextTeam = editUserForm.team.trim() || targetUser?.team || "Operations";
    if (apiConnected && isUuid(editUserId)) {
      try {
        await wardenApi.updateUser(editUserId, {
          team_name: nextTeam,
          role_names: targetUser?.isSuperAdmin ? undefined : [resolveBackendRoleName(targetRole)],
          scopes: targetUser?.isSuperAdmin
            ? undefined
            : editUserForm.assignedSites.filter(isUuid).map((sid) => ({ scope_type: "site", scope_id: sid })),
        });
      } catch (err) {
        pushToast(err instanceof Error ? err.message : "Failed to update user in Neon");
        return;
      }
    }
    setUsers((prev) =>
      prev.map((u) =>
        u.id === editUserId
          ? {
              ...u,
              roleId: u.isSuperAdmin ? u.roleId : editUserForm.roleId,
              team: nextTeam,
              managerId: u.isSuperAdmin ? null : editUserForm.managerId || null,
              assignedSites: u.isSuperAdmin ? [] : editUserForm.assignedSites,
            }
          : u
      )
    );
    setActiveModal(null);
    pushToast("Updated user role and site access");
    logAudit(`Updated user ${editUserId} hierarchy`);
  };

  const persistRoleUpdate = async (nextRole: RoleDef) => {
    const remoteId = nextRole.backendId || (isUuid(nextRole.id) ? nextRole.id : "");
    if (!apiConnected || !remoteId) return;
    try {
      await wardenApi.updateRole(remoteId, {
        permission_codes: toBackendPermissionCodes(nextRole.permissions),
        site_scope_mode: nextRole.scopeMode,
        assigned_site_ids: nextRole.assignedSites.filter(isUuid),
      });
    } catch (err) {
      pushToast(err instanceof Error ? err.message : "Failed to save role settings to Neon");
    }
  };

  const handleSaveRole = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = roleForm.name.trim();
    if (!trimmed) return;
    const defaultPerms: PermissionId[] = ["sites:view", "employees:view", "inventory:view"];
    const defaultAssigned = roleForm.scopeMode === "ASSIGNED" && sites[0] ? [sites[0].id] : [];
    let roleId = `role-${Date.now()}`;
    let backendId: string | undefined;
    if (apiConnected) {
      try {
        const res = await wardenApi.createRole({
          name: trimmed,
          permission_codes: toBackendPermissionCodes(defaultPerms),
          site_scope_mode: roleForm.scopeMode,
          assigned_site_ids: defaultAssigned.filter(isUuid),
        });
        backendId = String(res.id);
        roleId = backendId;
      } catch (err) {
        pushToast(err instanceof Error ? err.message : "Failed to create role");
        return;
      }
    }
    const newRole: RoleDef = {
      id: roleId,
      backendId,
      backendName: trimmed,
      name: trimmed,
      scopeMode: roleForm.scopeMode,
      assignedSites: defaultAssigned,
      permissions: defaultPerms,
    };
    setRoles((prev) => [...prev, newRole]);
    setActiveModal(null);
    setRoleForm({ name: "", scopeMode: "ASSIGNED" });
    pushToast(`Created role "${newRole.name}"`);
  };

  const handleRenameRole = async (roleId: string, nextName: string) => {
    const trimmed = nextName.trim();
    const target = roles.find((r) => r.id === roleId);
    if (!trimmed || !target || isProtectedSuperAdminRole(target)) return;
    const remoteId = target.backendId || (isUuid(target.id) ? target.id : "");
    if (apiConnected && remoteId) {
      try {
        await wardenApi.updateRole(remoteId, { name: trimmed });
      } catch (err) {
        pushToast(err instanceof Error ? err.message : "Failed to rename role");
        return;
      }
    }
    setRoles((prev) =>
      prev.map((r) => (r.id === roleId ? { ...r, name: trimmed, backendName: trimmed } : r))
    );
    pushToast(`Renamed role to "${trimmed}"`);
  };

  const handleSaveBranding = async () => {
    if (apiConnected) {
      try {
        await wardenApi.updateBranding({
          org_name: branding.org_name,
          logo_data_url: branding.logo_data_url,
          accent_hex: branding.accent_hex,
          glass_preset: branding.glass_preset,
          default_mode: branding.default_mode,
          currency_symbol: branding.currency_symbol,
        });
      } catch (err) {
        pushToast(err instanceof Error ? err.message : "Failed to save appearance");
        return;
      }
    }
    pushToast("Saved organization & appearance");
  };

  const handleGeneratePayrollRun = async (periodStart: string, periodEnd: string) => {
    let runId = `RUN-${Date.now()}`;
    let runStatus: "DRAFT" | "LOCKED" = "DRAFT";
    if (apiConnected) {
      try {
        const res = await wardenApi.generatePayrollRun({ period_start: periodStart, period_end: periodEnd });
        runId = String(res.id);
        runStatus = res.status === "LOCKED" ? "LOCKED" : "DRAFT";
      } catch (err) {
        pushToast(err instanceof Error ? err.message : "Failed to generate payroll run");
        return;
      }
    }
    const created: PayrollRun = {
      id: runId,
      label: formatRunLabel(periodStart),
      period: `${periodStart} – ${periodEnd}`,
      workingDays: 26,
      status: runStatus,
    };
    setRuns((prev) => [created, ...prev]);
    setSelectedRunId(runId);
    pushToast(`Generated pay run for ${created.label}`);
    logAudit(`Generated payroll run ${created.label}`);
  };

  const handleLockRun = async () => {
    const targetRunId = selectedRunId || runs[0]?.id || "";
    if (!targetRunId) return;
    if (apiConnected && isUuid(targetRunId)) {
      try {
        await wardenApi.lockPayrollRun(targetRunId);
      } catch (err) {
        pushToast(err instanceof Error ? err.message : "Failed to lock payroll run");
        return;
      }
    }
    setRuns((prev) =>
      prev.map((r) => (r.id === targetRunId ? { ...r, status: "LOCKED" } : r))
    );
    setActiveModal(null);
    pushToast("Payroll run locked");
    logAudit(`Locked payroll run ${targetRunId}`);
  };

  const handleExportCsv = () => {
    const run =
      runs.find((r) => r.id === selectedRunId) ||
      runs[0] || {
        id: "current",
        label: "Current",
        period: todayIso(),
        workingDays: 26,
        status: "DRAFT" as const,
      };
    const siteNameById = new Map(sites.map((st) => [st.id, st.name]));
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const header = [
      "Employee Code",
      "Name",
      "Site",
      "Department",
      "Pay Type",
      "Base Rate",
      "Days Worked",
      "OT Hours",
      "Allowances",
      "Deductions",
      "Net Payable (INR)",
      "Run Period",
      "Run Status",
    ].join(",");
    const body = visibleEmployees
      .map((emp) => {
        const c = computeBreakdown(emp, run, wageRules, formatMoney);
        return [
          esc(emp.id.slice(0, 8)),
          esc(emp.name),
          esc(siteNameById.get(emp.siteId) || emp.siteId),
          esc(emp.dept),
          esc(emp.payType),
          emp.rate,
          run.workingDays,
          emp.otHours,
          emp.allowances,
          c.deductions,
          c.net,
          esc(run.period),
          esc(run.status),
        ].join(",");
      })
      .join("\n");
    const ym = todayIso().slice(0, 7);
    const filename = `warden-payroll-${ym}.csv`;
    const blob = new Blob([`\uFEFF${header}\n${body}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    pushToast(`Exported ${filename}`);
  };

  const initials = branding.org_name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");

  const pageMeta: Record<PageId, { title: string; sub: string }> = {
    hub: { title: "Hub", sub: `${visibleSites.length} active sites in your scope` },
    sites: { title: "Sites", sub: "Record on-site attendance, manage staff, and view roles" },
    employees: { title: "Staff", sub: "Manage staff records, KYC IDs, photos, and work shifts" },
    inventory: { title: "Site stock", sub: "Track stock sent to sites for use and view all moves" },
    payroll: { title: "Wages", sub: "Calculate pay runs, custom rules, and exit settlements" },
    users: { title: "Users", sub: "Manage user accounts, teams, reporting tree, and invite links" },
    studio: { title: "Studio", sub: "Set role access, site scopes, and organization appearance" },
  };

  // Extract invite/reset token or route mode (/signup, /login, /invite/<token>, /reset-password/<token>)
  const pathname = typeof window !== "undefined" ? window.location.pathname : "/";
  const urlInviteMatch = pathname.match(/^\/invite\/([^/]+)/);
  const urlInviteToken = urlInviteMatch ? decodeURIComponent(urlInviteMatch[1]) : undefined;
  const urlResetMatch = pathname.match(/^\/reset-password\/([^/]+)/);
  const urlResetToken = urlResetMatch ? decodeURIComponent(urlResetMatch[1]) : undefined;
  const initialAuthMode: "login" | "signup" | "invite" | undefined = urlInviteToken
    ? "invite"
    : pathname.startsWith("/signup")
      ? "signup"
      : pathname.startsWith("/login")
        ? "login"
        : undefined;

  if (!authChecked) {
    return (
      <main className="auth-shell">
        <section className="auth-panel" aria-busy="true" aria-live="polite" style={{ maxWidth: 420, textAlign: "center" }}>
          <img src="/warden-logo.png" alt="Warden logo" className="auth-logo-img" style={{ margin: "0 auto 12px" }} />
          <h1 className="auth-title">Warden</h1>
          <p className="auth-subtitle">
            {wakingServer
              ? "Waking up server (first load can take ~30s)..."
              : "Connecting to workspace..."}
          </p>
        </section>
      </main>
    );
  }

  if (!liveUser || showAuthScreen) {
    return (
      <AuthGate
        apiConnected={apiConnected}
        needsSuperAdmin={needsSuperAdmin}
        initialMode={initialAuthMode}
        inviteToken={urlInviteToken}
        resetToken={urlResetToken}
        emailVerificationRequired={emailVerificationRequired}
        onRetryConnection={() => void verifyBackendAndAuth()}
        onAuthenticated={(u) => {
          setLiveUser(u);
          setNeedsSuperAdmin(false);
          setShowAuthScreen(false);
          clearInvitePathFromUrl();
          setActiveRoleId(resolveActiveRoleIdForUser(u, INITIAL_ROLES));
          if (u.org_name) setBranding((prev) => ({ ...prev, org_name: u.org_name }));
          if (apiConnected) hydrateLiveWorkspace(u).catch(() => undefined);
          if (u.fre_completed) {
            try { localStorage.setItem(`warden_fre_done_${u.id}`, "1"); } catch {}
            setShowWelcomeWizard(false);
          } else if (u.is_superuser) {
            try {
              if (!localStorage.getItem(`warden_fre_done_${u.id}`)) {
                setShowWelcomeWizard(true);
              }
            } catch {
              setShowWelcomeWizard(true);
            }
          } else {
            setShowWelcomeWizard(false);
          }
          pushToast(`Signed in as ${u.full_name}`);
        }}
      />
    );
  }

  return (
    <div className="app-shell">
      <a href="#main-content" className="skip-link visually-hidden">Skip to main content</a>
      <div className="scroll-edge-top" aria-hidden="true" />
      {mobileNavOpen && (
        <div
          className="mobile-backdrop"
          onClick={() => setMobileNavOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside className={`sidebar-shell ${mobileNavOpen ? "open" : ""}`} aria-label="Primary">
        <div>
          <div className="brand-header">
            <div className="brand-id">
              <div className="brand-mark">
                <img src={branding.logo_data_url || "/warden-logo.png"} alt={branding.org_name || "Warden"} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div className="brand-title truncate">{branding.app_title}</div>
                <div className="brand-sub truncate">{branding.org_name}</div>
              </div>
            </div>
          </div>

          <nav className="nav-list" aria-label="Main navigation">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                className="nav-btn glass-interactive"
                aria-current={page === item.id ? "page" : undefined}
                onClick={() => {
                  setPage(item.id);
                  setMobileNavOpen(false);
                }}
              >
                {page === item.id && (
                  <motion.span
                    layoutId="sidebar-glass-lens"
                    className="nav-active-lens"
                    transition={{ type: "spring", stiffness: 440, damping: 34, mass: 0.7 }}
                    aria-hidden="true"
                  />
                )}
                <span className="nav-left">
                  {item.icon}
                  <span className="truncate">{item.label}</span>
                </span>
              </button>
            ))}
          </nav>

          {(!liveUser || liveUser.is_superuser) &&
            (page === "studio" || activeRoleId !== "role-super-admin") && (
            <div className="sidebar-section">
              <label className="field-label" htmlFor="session-role-select">
                Session role preview
              </label>
              <select
                id="session-role-select"
                className="field-input"
                value={activeRoleId}
                onChange={(e) => {
                  setActiveRoleId(e.target.value);
                  const r = roles.find((x) => x.id === e.target.value);
                  if (r) pushToast(`Switched session to ${r.name}`);
                }}
              >
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="btn btn-ghost mobile-only"
              aria-label="Toggle navigation"
              onClick={() => setMobileNavOpen((o) => !o)}
            >
              <List size={18} weight="bold" />
            </button>
            <div>
              <h1 className="page-title">{pageMeta[page].title}</h1>
              <p className="page-subtitle">{pageMeta[page].sub}</p>
            </div>
          </div>

          <div className="topbar-cluster">
            <search className="search-wrap">
              <MagnifyingGlass size={15} className="search-icon" aria-hidden="true" />
              <input
                ref={searchRef}
                type="search"
                className="field-input"
                placeholder="Search"
                spellCheck={false}
                enterKeyHint="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Global search"
              />
              <span className="keycap" aria-hidden="true">/</span>
            </search>

            {page === "sites" && hasPerm("sites:create") && (
              <button
                type="button"
                className="btn btn-primary glass-interactive"
                onClick={() => setActiveModal("site")}
              >
                <Plus size={15} weight="bold" /> Create site
              </button>
            )}

            {page === "inventory" && hasPerm("inventory:move") && (
              <>
                <button
                  type="button"
                  className="btn btn-secondary glass-interactive"
                  onClick={() => {
                    const first = visibleStock[0];
                    setReconcileForm({
                      sku: first?.sku || "",
                      siteId: first?.siteId || "",
                      countedQty: String(first?.onHand ?? 0),
                      note: "Physical bin count",
                    });
                    setActiveModal("reconcile");
                  }}
                >
                  Reconcile
                </button>
                <button
                  type="button"
                  className="btn btn-secondary glass-interactive"
                  onClick={() => {
                    const first = visibleStock[0];
                    const dest = sites.find((s) => s.id !== first?.siteId) || sites[0];
                    setTransferForm({
                      sku: first?.sku || "",
                      fromSiteId: first?.siteId || "",
                      toSiteId: dest?.id || "",
                      qty: "1",
                      note: "Inter-site rebalance",
                    });
                    setActiveModal("transfer");
                  }}
                >
                  <ArrowsLeftRight size={15} /> Transfer
                </button>
                <button
                  type="button"
                  className="btn btn-primary glass-interactive"
                  onClick={() => {
                    const firstSku = items.find((it) => it.active)?.sku || "";
                    setStockForm((p) => ({ ...p, sku: p.sku || firstSku, qty: p.qty || "1" }));
                    setActiveModal("stock");
                  }}
                >
                  <Plus size={15} weight="bold" /> Issue / Move
                </button>
              </>
            )}

            {liveUser && (
              <div
                className="chip chip-neutral topbar-user-chip"
                style={{ maxWidth: 260, overflow: "hidden", gap: 6, padding: "0 12px" }}
                title={`${liveUser.full_name} · ${liveUser.is_superuser ? activeRole.name : displayRoleLabelFor(liveUser.roles?.[0] || activeRole.name)}`}
              >
                <span className="truncate" style={{ fontWeight: 600 }}>{liveUser.full_name}</span>
                <span style={{ opacity: 0.45, flexShrink: 0 }} aria-hidden="true">·</span>
                <span className="truncate" style={{ opacity: 0.82 }}>
                  {liveUser.is_superuser
                    ? activeRole.name
                    : displayRoleLabelFor(liveUser.roles?.[0] || activeRole.name)}
                </span>
              </div>
            )}

            <button
              type="button"
              className="btn btn-secondary glass-interactive"
              onClick={async () => {
                await wardenApi.logout().catch(() => undefined);
                tokenStore.clear();
                setLiveUser(null);
                void verifyBackendAndAuth();
              }}
              title="Sign out"
            >
              Sign out
            </button>
          <button
              type="button"
              className="btn btn-secondary glass-interactive"
              onClick={cycleThemeMode}
              title={`Theme: ${branding.default_mode}`}
              aria-label="Cycle theme mode"
            >
              {branding.default_mode === "dark" ? <Moon size={16} weight="duotone" /> : <Sun size={16} weight="duotone" />}
              <span className="theme-label-text" style={{ textTransform: "capitalize" }}>{branding.default_mode}</span>
            </button>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="page-root">
          {page === "hub" && searchQuery.trim() && (
            <section className="surface-panel search-results-banner stack-3" aria-label="Search results">
              <div className="row-between">
                <h2 className="section-title">Search results for "{searchQuery.trim()}"</h2>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSearchQuery("")}>Clear</button>
              </div>
              {(() => {
                const q = searchQuery.trim().toLowerCase();
                const mSites = visibleSites.filter((x) => x.name.toLowerCase().includes(q));
                const mEmps = visibleEmployees.filter((x) => x.name.toLowerCase().includes(q) || x.dept.toLowerCase().includes(q));
                const mItems = items.filter((x) => x.name.toLowerCase().includes(q) || x.sku.toLowerCase().includes(q));
                if (mSites.length + mEmps.length + mItems.length === 0) {
                  return <p className="muted">No matching sites, staff, or SKUs found.</p>;
                }
                return (
                  <div className="row-gap-2">
                    {mSites.map((st) => (
                      <button key={st.id} type="button" className="btn btn-secondary btn-sm" onClick={() => { setSelectedSiteId(st.id); setPage("sites"); }}>
                        Site: {st.name}
                      </button>
                    ))}
                    {mEmps.map((em) => (
                      <button key={em.id} type="button" className="btn btn-secondary btn-sm" onClick={() => setPage("employees")}>
                        Staff: {em.name}
                      </button>
                    ))}
                    {mItems.map((it) => (
                      <button key={it.sku} type="button" className="btn btn-secondary btn-sm" onClick={() => setPage("inventory")}>
                        SKU: {it.sku} ({it.name})
                      </button>
                    ))}
                  </div>
                );
              })()}
            </section>
          )}
          {page === "hub" &&
            !checklistDismissed &&
            (liveUser?.is_superuser || hasPerm("sites:create")) &&
            (sites.length === 0 || employees.length === 0 || items.length === 0 || invites.length === 0) && (
            <SetupChecklist
              steps={[
                { id: "org", label: "Set up organization", done: true, onClick: () => setPage("studio") },
                { id: "site", label: "Create first site", done: sites.length > 0, onClick: () => setActiveModal("site") },
                { id: "emp", label: "Add first staff", done: employees.length > 0, onClick: () => handleOpenEmployeeModal(null, selectedSiteId) },
                { id: "sku", label: "Add first SKU", done: items.length > 0, onClick: () => handleOpenItemModal(null) },
                { id: "inv", label: "Invite a teammate", done: invites.length > 0, onClick: () => setActiveModal("invite") },
              ]}
              onStartTour={() => setShowTour(true)}
              onDismiss={() => {
                setChecklistDismissed(true);
                try { localStorage.setItem("warden_checklist_dismissed", "1"); } catch {}
              }}
            />
          )}
          {page === "hub" && (
            <HubPage
              sites={visibleSites}
              employees={visibleEmployees}
              stock={visibleStock}
              wageRules={wageRules}
              leaves={leaves}
              advances={advances}
              currentRun={
                runs.find((r) => r.id === selectedRunId) ||
                runs[0] || {
                  id: "draft-preview",
                  label: "Current run",
                  period: `${todayIso().slice(0, 7)}-01 – ${todayIso()}`,
                  workingDays: 26,
                  status: "DRAFT",
                }
              }
              auditLog={audit}
              canViewInventory={hasPerm("inventory:view")}
              canMoveInventory={hasPerm("inventory:move")}
              canCreateSite={hasPerm("sites:create")}
              canCrudEmployees={hasPerm("employees:crud")}
              canManageUsers={hasPerm("users:manage")}
              onCreateSite={() => setActiveModal("site")}
              onAddStaff={() => handleOpenEmployeeModal(null, selectedSiteId)}
              onPostStockMove={() => {
                const firstSku = items.find((it) => it.active)?.sku || "";
                setStockForm((p) => ({ ...p, sku: p.sku || firstSku, qty: p.qty || "1" }));
                setActiveModal("stock");
              }}
              onInviteTeammate={() => setActiveModal("invite")}
              onNavigateInventory={() => setPage("inventory")}
              onQuickRestock={(sku: string) => {
                setStockForm((p) => ({ ...p, sku, purpose: "RECEIPT", qty: "25", note: "Low-stock restock" }));
                setActiveModal("stock");
              }}
            />
          )}

          {page === "sites" && (
            <SitesPage
              sites={visibleSites}
              selectedSiteId={selectedSiteId}
              onSelectSite={setSelectedSiteId}
              employees={visibleEmployees}
              leaves={leaves}
              advances={advances}
              roles={roles}
              searchQuery={searchQuery}
              canTakeAttendance={hasPerm("attendance:take")}
              canCrudEmployees={hasPerm("employees:crud")}
              canEditSite={hasPerm("sites:create") || hasPerm("attendance:take")}
              offlineMode={offlineMode}
              offlineQueueCount={offlineQueueCount}
              onToggleOffline={setOfflineMode}
              onSyncOffline={() => {
                pushToast(`Synced ${offlineQueueCount} queued attendance punches`);
                setOfflineQueueCount(0);
              }}
              onMarkAttendance={handleMarkAttendance}
              onOpenEmployeeModal={handleOpenEmployeeModal}
              onEnrollFace={handleEnrollFace}
              onOffboardEmployee={async (empId) => {
                const leftDate = todayIso();
                if (apiConnected && isUuid(empId)) {
                  await wardenApi.offboardEmployee(empId, { left_at: leftDate, exit_reason: "Resigned" }).catch(() => undefined);
                }
                setEmployees((prev) =>
                  prev.map((e) =>
                    e.id === empId ? { ...e, isLeft: true, leftAt: leftDate } : e
                  )
                );
                pushToast("Marked employee as left for exit settlement");
              }}
              onOpenLeaveModal={(siteId) => {
                const firstEmp = visibleEmployees.find((e) => e.siteId === siteId) || visibleEmployees[0];
                setLeaveForm((p) => ({ ...p, siteId, empId: firstEmp?.id || p.empId }));
                setActiveModal("leave");
              }}
              onUpdateLeaveStatus={async (leaveId, status) => {
                if (apiConnected && isUuid(leaveId)) {
                  await wardenApi.reviewLeave(leaveId, status).catch(() => undefined);
                }
                setLeaves((prev) => prev.map((l) => (l.id === leaveId ? { ...l, status } : l)));
                pushToast(`Leave ${status.toLowerCase()}`);
              }}
              onCreateSite={hasPerm("sites:create") ? () => setActiveModal("site") : undefined}
              onUpdateSiteGeofence={handleUpdateSiteGeofence}
              onFaceCheckInSuccess={handleFaceCheckInSuccess}
              onForcePunchOut={handleForcePunchOut}
              onOpenClaimModal={(siteId) => {
                const firstEmp = visibleEmployees.find((e) => e.siteId === siteId) || visibleEmployees[0];
                setClaimForm((p) => ({ ...p, siteId, empId: firstEmp?.id || p.empId }));
                setActiveModal("claim");
              }}
            />
          )}

          
          {page === "employees" && hasPerm("employees:view") && (
            <EmployeesPage
              employees={visibleEmployees}
              sites={visibleSites}
              shifts={shifts}
              searchQuery={searchQuery}
              canCrud={hasPerm("employees:crud")}
              onOpenEmployeeModal={handleOpenEmployeeModal}
              onDeleteEmployee={async (empId) => {
                if (apiConnected && isUuid(empId)) {
                  await wardenApi.deleteEmployee(empId).catch(() => undefined);
                }
                setEmployees((prev) => prev.filter((e) => e.id !== empId));
                pushToast("Removed employee");
                logAudit(`Deleted employee ${empId}`);
              }}
              onOffboardEmployee={async (empId) => {
                const leftDate = todayIso();
                if (apiConnected && isUuid(empId)) {
                  await wardenApi.offboardEmployee(empId, { left_at: leftDate, exit_reason: "Resigned" }).catch(() => undefined);
                }
                setEmployees((prev) =>
                  prev.map((e) => (e.id === empId ? { ...e, isLeft: true, leftAt: leftDate } : e))
                );
                pushToast("Marked employee as left for exit settlement");
              }}
              onEnrollFace={handleEnrollFace}
              onUploadPhoto={handleUploadEmployeePhoto}
              onRevealKyc={async (empId) => {
                if (!apiConnected || !isUuid(empId)) return null;
                try {
                  const res = await wardenApi.revealEmployeeKyc(empId);
                  return {
                    aadhaar_no: res.aadhaar_no,
                    pan_no: res.pan_no,
                    voter_id_no: res.voter_id_no,
                  };
                } catch (err) {
                  pushToast(err instanceof Error ? err.message : "Unable to reveal KYC IDs");
                  return null;
                }
              }}
              onOpenShiftModal={handleOpenShiftModal}
              onToggleShiftActive={async (shiftId) => {
                if (apiConnected && isUuid(shiftId)) {
                  await wardenApi.toggleShift(shiftId).catch(() => undefined);
                }
                setShifts((prev) => prev.map((s) => (s.id === shiftId ? { ...s, active: !s.active } : s)));
                pushToast("Updated shift status");
              }}
            />
          )}

          {page === "inventory" && (
            <InventoryPage
              sites={visibleSites}
              items={items}
              stock={visibleStock}
              ledger={visibleLedger}
              searchQuery={searchQuery}
              canMove={hasPerm("inventory:move")}
              onOpenMoveModal={(sku: string) => {
                setStockForm((p) => ({ ...p, sku }));
                setActiveModal("stock");
              }}
              onOpenReconcileModal={(sku: string, siteId: string) => {
                const st = stock.find((s) => s.sku === sku && s.siteId === siteId);
                setReconcileForm({ sku, siteId, countedQty: String(st?.onHand ?? 0), note: "Physical bin count" });
                setActiveModal("reconcile");
              }}
              onOpenItemModal={handleOpenItemModal}
              onToggleItemActive={async (sku: string) => {
                const it = items.find((x) => x.sku === sku);
                if (apiConnected && it?.id && isUuid(it.id)) {
                  await wardenApi.toggleItem(it.id).catch(() => undefined);
                }
                setItems((prev) => prev.map((x) => (x.sku === sku ? { ...x, active: !x.active } : x)));
                pushToast(`Updated ${sku} status`);
              }}
              onReverseLedger={handleReverseLedger}
            />
          )}

          {page === "payroll" && (
            <WagesPage
              employees={visibleEmployees}
              sites={visibleSites}
              runs={runs}
              selectedRunId={selectedRunId}
              onSelectRun={setSelectedRunId}
              wageRules={wageRules}
              leaves={leaves}
              advances={advances}
              searchQuery={searchQuery}
              canManageRules={hasPerm("payroll:rules")}
              onToggleRule={async (id) => {
                if (apiConnected && isUuid(id)) {
                  await wardenApi.toggleWageRule(id).catch(() => undefined);
                }
                setWageRules((prev) =>
                  prev.map((r) => (r.id === id ? { ...r, active: !r.active } : r))
                );
                pushToast("Updated wage rule status");
              }}
              onOpenRuleModal={() => setActiveModal("rule")}
              onGenerateRun={handleGeneratePayrollRun}
              onRequestLockRun={() => setActiveModal("lock")}
              onExportCsv={handleExportCsv}
            />
          )}

          
          {page === "users" && hasPerm("users:manage") && (
            <UsersPage
              users={users}
              invites={invites}
              roles={roles}
              sites={sites}
              searchQuery={searchQuery}
              onOpenInviteModal={() => setActiveModal("invite")}
              onOpenEditUserModal={handleOpenEditUserModal}
              onToggleUserStatus={async (userId) => {
                const target = users.find((u) => u.id === userId);
                if (!target) return;
                const nextStatus = target.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE";
                if (apiConnected && isUuid(userId)) {
                  try {
                    await wardenApi.updateUser(userId, { is_active: nextStatus === "ACTIVE" });
                  } catch (err) {
                    pushToast(err instanceof Error ? err.message : "Failed to update user status");
                    return;
                  }
                }
                setUsers((prev) =>
                  prev.map((u) => (u.id === userId ? { ...u, status: nextStatus } : u))
                );
                pushToast("Updated user status");
              }}
              onCopyInviteLink={(url) => {
                if (navigator.clipboard) navigator.clipboard.writeText(url).catch(() => {});
                pushToast("Copied invite link");
              }}
              onRegenerateInvite={handleRegenerateInvite}
              onRevokeInvite={async (inviteId) => {
                if (apiConnected && isUuid(inviteId)) {
                  await wardenApi.revokeInvite(inviteId).catch(() => undefined);
                }
                setInvites((prev) => prev.map((i) => (i.id === inviteId ? { ...i, status: "REVOKED" } : i)));
                pushToast("Revoked invite link");
              }}
              onResetUserPassword={handleResetUserPassword}
              onResendInviteEmail={async (inv) => {
                if (!apiConnected || !isUuid(inv.id)) {
                  pushToast("Connect to backend to send invitation emails");
                  return;
                }
                try {
                  const res = await wardenApi.resendInvite(inv.id);
                  if (res.email_sent) {
                    pushToast(`Invitation emailed directly to ${res.email}`);
                  } else {
                    if (navigator.clipboard) navigator.clipboard.writeText(inv.url).catch(() => {});
                    pushToast(`Email service not configured — invite link copied for ${res.email}`);
                  }
                } catch (err) {
                  pushToast(err instanceof Error ? err.message : "Failed to resend invitation email");
                }
              }}
            />
          )}

          {page === "studio" && (
            <StudioPage
              roles={roles}
              activeRoleId={activeRoleId}
              sites={sites}
              canManageRbac={hasPerm("rbac:manage")}
              canEditBranding={hasPerm("branding:edit")}
              onToggleScopeMode={(roleId) => {
                const current = roles.find((r) => r.id === roleId);
                if (!current || isProtectedSuperAdminRole(current)) return;
                const nextRole: RoleDef = {
                  ...current,
                  scopeMode: current.scopeMode === "ALL" ? "ASSIGNED" : "ALL",
                };
                setRoles((prev) => prev.map((r) => (r.id === roleId ? nextRole : r)));
                void persistRoleUpdate(nextRole);
              }}
              onToggleSiteAssignment={(roleId, siteId) => {
                const current = roles.find((r) => r.id === roleId);
                if (!current) return;
                const exists = current.assignedSites.includes(siteId);
                const nextRole: RoleDef = {
                  ...current,
                  assignedSites: exists
                    ? current.assignedSites.filter((s) => s !== siteId)
                    : [...current.assignedSites, siteId],
                };
                setRoles((prev) => prev.map((r) => (r.id === roleId ? nextRole : r)));
                void persistRoleUpdate(nextRole);
              }}
              onTogglePermission={(roleId, perm) => {
                const current = roles.find((r) => r.id === roleId);
                if (!current || isProtectedSuperAdminRole(current)) return;
                const exists = current.permissions.includes(perm);
                const nextRole: RoleDef = {
                  ...current,
                  permissions: exists
                    ? current.permissions.filter((p) => p !== perm)
                    : [...current.permissions, perm],
                };
                setRoles((prev) => prev.map((r) => (r.id === roleId ? nextRole : r)));
                void persistRoleUpdate(nextRole);
              }}
              onRenameRole={handleRenameRole}
              onSaveBranding={handleSaveBranding}
              onPreviewRole={(roleId) => {
                setActiveRoleId(roleId);
                const r = roles.find((x) => x.id === roleId);
                if (r) pushToast(`Previewing session as ${r.name}`);
              }}
              onOpenRoleModal={() => setActiveModal("role")}
              onToast={pushToast}
            />
          )}
        </main>
      </div>

      <dialog
        ref={dialogRef}
        className="app-dialog"
        onClose={() => setActiveModal(null)}
        onClick={(e) => {
          if (e.target === dialogRef.current) setActiveModal(null);
        }}
      >
        <div className="p-5 stack-4">
          <div className="row-between">
            <h2 className="section-title">
              {activeModal === "site" && "Create work site"}
              {activeModal === "employee" && (editingEmpId ? "Edit staff" : "Add staff")}
              {activeModal === "shift" && (editingShiftId ? "Edit shift" : "New work shift")}
              {activeModal === "rule" && "New custom wage rule"}
              {activeModal === "stock" && "Post stock movement"}
              {activeModal === "item" && (editingItemSku ? "Edit SKU" : "New SKU in item master")}
              {activeModal === "reconcile" && "Reconcile site stock"}
              {activeModal === "leave" && "Submit leave request"}
              {activeModal === "claim" && "Submit advance or expense claim"}
              {activeModal === "transfer" && "Inter-site stock transfer"}
              {activeModal === "invite" && "Send invite link"}
              {activeModal === "editUser" && "Edit user role and team"}
              {activeModal === "role" && "Create custom role"}
              {activeModal === "lock" && "Lock payroll run"}
            </h2>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              aria-label="Close modal"
              onClick={closeModal}
            >
              <X size={16} />
            </button>
          </div>

          {activeModal === "site" && (
            <form onSubmit={handleSaveSite} className="stack-4">
              <div>
                <label className="field-label">Site name</label>
                <input
                  className="field-input"
                  required
                  placeholder="e.g. Durgapur Cold Yard"
                  value={siteForm.name}
                  onChange={(e) => setSiteForm((p) => ({ ...p, name: e.target.value }))}
                />
              </div>
              <SiteLocationPicker
                lat={siteForm.lat}
                lng={siteForm.lng}
                radiusM={siteForm.radiusM}
                geofenceEnabled={siteForm.geofenceEnabled}
                onChange={({ lat, lng }) => setSiteForm((p) => ({ ...p, lat, lng }))}
              />
              <div
                className="row-between"
                style={{
                  padding: "10px 12px",
                  borderRadius: 12,
                  background: "var(--surface-hover)",
                  gap: 10,
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>Enforce GPS geofence</div>
                  <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                    Block punches outside tolerance radius when turned ON.
                  </div>
                </div>
                <label className="row-gap-2" style={{ cursor: "pointer", fontSize: 13, fontWeight: 600 }}>
                  <input
                    type="checkbox"
                    checked={siteForm.geofenceEnabled}
                    onChange={(e) => setSiteForm((p) => ({ ...p, geofenceEnabled: e.target.checked }))}
                  />
                  {siteForm.geofenceEnabled ? "ON" : "OFF"}
                </label>
              </div>
              <div className="grid-3">
                <div>
                  <label className="field-label">Latitude</label>
                  <input
                    className="field-input mono"
                    value={siteForm.lat}
                    onChange={(e) => setSiteForm((p) => ({ ...p, lat: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="field-label">Longitude</label>
                  <input
                    className="field-input mono"
                    value={siteForm.lng}
                    onChange={(e) => setSiteForm((p) => ({ ...p, lng: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="field-label">Tolerance radius (m)</label>
                  <input
                    type="number"
                    min={25}
                    max={5000}
                    className="field-input mono"
                    value={siteForm.radiusM}
                    onChange={(e) => setSiteForm((p) => ({ ...p, radiusM: e.target.value }))}
                  />
                </div>
              </div>
              <div className="row-gap-2" style={{ flexWrap: "wrap" }}>
                {[100, 150, 300, 500].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className={`btn btn-sm ${Number(siteForm.radiusM) === preset ? "btn-primary" : "btn-secondary"}`}
                    onClick={() => setSiteForm((p) => ({ ...p, radiusM: String(preset) }))}
                  >
                    {preset}m
                  </button>
                ))}
              </div>
              <div className="dialog-footer">
                <button type="button" className="btn btn-secondary glass-interactive" onClick={closeModal}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary glass-interactive">
                  Create site
                </button>
              </div>
            </form>
          )}

          {activeModal === "employee" && (
            <form onSubmit={handleSaveEmployee} className="stack-4">
              <div className="grid-2">
                <div>
                  <label className="field-label">Full name</label>
                  <input
                    className="field-input"
                    required
                    value={empForm.name}
                    onChange={(e) => setEmpForm((p) => ({ ...p, name: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="field-label">Department</label>
                  <input
                    className="field-input"
                    value={empForm.dept}
                    onChange={(e) => setEmpForm((p) => ({ ...p, dept: e.target.value }))}
                  />
                </div>
              </div>
              <div className="grid-2">
                <div>
                  <label className="field-label">Site</label>
                  <select
                    className="field-input"
                    value={empForm.siteId}
                    onChange={(e) => setEmpForm((p) => ({ ...p, siteId: e.target.value }))}
                  >
                    {visibleSites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="field-label">Pay type</label>
                  <select
                    className="field-input"
                    value={empForm.payType}
                    onChange={(e) =>
                      setEmpForm((p) => ({ ...p, payType: e.target.value as "DAILY" | "MONTHLY" }))
                    }
                  >
                    <option value="DAILY">Daily wage</option>
                    <option value="MONTHLY">Monthly salary</option>
                  </select>
                </div>
              </div>
              <div className="grid-3">
                <div>
                  <label className="field-label">Rate</label>
                  <input
                    type="number"
                    className="field-input mono"
                    value={empForm.rate}
                    onChange={(e) => setEmpForm((p) => ({ ...p, rate: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="field-label">OT hours</label>
                  <input
                    type="number"
                    className="field-input mono"
                    value={empForm.otHours}
                    onChange={(e) => setEmpForm((p) => ({ ...p, otHours: e.target.value }))}
                  />
                </div>
                <div>
                  <label className="field-label">Allowance</label>
                  <input
                    type="number"
                    className="field-input mono"
                    value={empForm.allowances}
                    onChange={(e) => setEmpForm((p) => ({ ...p, allowances: e.target.value }))}
                  />
                </div>
              </div>
              <div className="grid-3">
                <div>
                  <label className="field-label">Phone</label>
                  <input className="field-input mono" value={empForm.phone} onChange={(e) => setEmpForm((p) => ({ ...p, phone: e.target.value }))} />
                </div>
                <div>
                  <label className="field-label">Work shift</label>
                  <select className="field-input" value={empForm.shift} onChange={(e) => setEmpForm((p) => ({ ...p, shift: e.target.value }))}>
                    {shifts.map((sh) => {
                      const lbl = `${sh.name} (${sh.startTime})`;
                      return <option key={sh.id} value={lbl}>{lbl} – {sh.endTime}</option>;
                    })}
                  </select>
                </div>
                <div>
                  <label className="field-label">Employee photo</label>
                  <input
                    type="file"
                    accept="image/*"
                    className="field-input"
                    style={{ padding: "5px 8px", fontSize: 12 }}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      setPendingEmpPhotoFile(file);
                      const reader = new FileReader();
                      reader.onload = () => {
                        if (typeof reader.result === "string") {
                          setEmpForm((p) => ({ ...p, photoDataUrl: reader.result as string }));
                        }
                      };
                      reader.readAsDataURL(file);
                    }}
                  />
                </div>
              </div>
              <div className="grid-3">
                <div>
                  <label className="field-label">Aadhaar card no.</label>
                  <input className="field-input mono" placeholder="0000 0000 0000" value={empForm.aadhaarNo} onChange={(e) => setEmpForm((p) => ({ ...p, aadhaarNo: e.target.value }))} />
                </div>
                <div>
                  <label className="field-label">PAN card no.</label>
                  <input className="field-input mono" placeholder="ABCDE1234F" value={empForm.panNo} onChange={(e) => setEmpForm((p) => ({ ...p, panNo: e.target.value }))} />
                </div>
                <div>
                  <label className="field-label">Voter ID (EPIC)</label>
                  <input className="field-input mono" placeholder="WB/14/102/448120" value={empForm.voterIdNo} onChange={(e) => setEmpForm((p) => ({ ...p, voterIdNo: e.target.value }))} />
                </div>
              </div>
              {!editingEmpId && (
                <div
                  className="stack-2"
                  style={{
                    padding: "12px 14px",
                    borderRadius: 14,
                    border: `1px solid ${pendingFaceCapture ? "#10b981" : "var(--border-subtle)"}`,
                    background: "var(--surface-hover)",
                  }}
                >
                  <div className="row-between" style={{ gap: 10, flexWrap: "wrap" }}>
                    <div className="row-gap-2">
                      {pendingFaceCapture ? (
                        <CheckCircle size={18} weight="fill" style={{ color: "#10b981" }} />
                      ) : (
                        <Camera size={18} />
                      )}
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 600 }}>
                          {pendingFaceCapture
                            ? "Live AI face descriptor captured (128-D)"
                            : "Mandatory live face capture (Step 2)"}
                        </div>
                        <div style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
                          {pendingFaceCapture
                            ? "Ready to onboard worker for AI face attendance."
                            : "Capture the worker's face on the supervisor's camera before saving."}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className={`btn btn-sm ${pendingFaceCapture ? "btn-secondary" : "btn-primary"} glass-interactive`}
                      onClick={() => setFaceEnrollTarget({ mode: "new" })}
                    >
                      <Camera size={14} /> {pendingFaceCapture ? "Retake face" : "Capture face"}
                    </button>
                  </div>
                  {pendingFaceCapture?.previewUrl && (
                    <img
                      src={pendingFaceCapture.previewUrl}
                      alt="Captured worker face preview"
                      style={{ width: 72, height: 72, borderRadius: 12, objectFit: "cover" }}
                    />
                  )}
                </div>
              )}
              <div className="dialog-footer">
                <button type="button" className="btn btn-secondary glass-interactive" onClick={closeModal}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary glass-interactive"
                  disabled={!editingEmpId && !pendingFaceCapture}
                  title={!editingEmpId && !pendingFaceCapture ? "Capture worker's live face first" : undefined}
                >
                  Save employee
                </button>
              </div>
            </form>
          )}

          
          {activeModal === "shift" && (
            <form onSubmit={handleSaveShift} className="stack-4">
              <div>
                <label className="field-label">Shift name</label>
                <input className="field-input" required placeholder="e.g. Evening" value={shiftForm.name} onChange={(e) => setShiftForm((p) => ({ ...p, name: e.target.value }))} />
              </div>
              <div className="grid-2">
                <div>
                  <label className="field-label">Start time</label>
                  <input type="time" className="field-input mono" value={shiftForm.startTime} onChange={(e) => setShiftForm((p) => ({ ...p, startTime: e.target.value }))} />
                </div>
                <div>
                  <label className="field-label">End time</label>
                  <input type="time" className="field-input mono" value={shiftForm.endTime} onChange={(e) => setShiftForm((p) => ({ ...p, endTime: e.target.value }))} />
                </div>
              </div>
              <div className="grid-2">
                <div>
                  <label className="field-label">Late grace (minutes)</label>
                  <input type="number" min="0" className="field-input mono" value={shiftForm.graceMin} onChange={(e) => setShiftForm((p) => ({ ...p, graceMin: e.target.value }))} />
                </div>
                <div>
                  <label className="field-label">Shift allowance / day</label>
                  <input type="number" min="0" className="field-input mono" value={shiftForm.allowance} onChange={(e) => setShiftForm((p) => ({ ...p, allowance: e.target.value }))} />
                </div>
              </div>
              <div className="dialog-footer">
                <button type="button" className="btn btn-secondary glass-interactive" onClick={closeModal}>Cancel</button>
                <button type="submit" className="btn btn-primary glass-interactive">{editingShiftId ? "Save shift" : "Create shift"}</button>
              </div>
            </form>
          )}

          {activeModal === "rule" && (
            <form onSubmit={handleSaveRule} className="stack-4">
              <div>
                <label className="field-label">Rule name</label>
                <input
                  className="field-input"
                  required
                  placeholder="e.g. Night shift allowance"
                  value={ruleForm.name}
                  onChange={(e) => setRuleForm((p) => ({ ...p, name: e.target.value }))}
                />
              </div>
              <div className="grid-3">
                <div>
                  <label className="field-label">Type</label>
                  <select
                    className="field-input"
                    value={ruleForm.ruleType}
                    onChange={(e) =>
                      setRuleForm((p) => ({ ...p, ruleType: e.target.value as WageRule["ruleType"] }))
                    }
                  >
                    <option value="OVERTIME">Overtime</option>
                    <option value="BONUS">Bonus</option>
                    <option value="DEDUCTION">Deduction</option>
                    <option value="SHIFT_DIFF">Shift diff</option>
                  </select>
                </div>
                <div>
                  <label className="field-label">Mode</label>
                  <select
                    className="field-input"
                    value={ruleForm.calcMode}
                    onChange={(e) =>
                      setRuleForm((p) => ({ ...p, calcMode: e.target.value as WageRule["calcMode"] }))
                    }
                  >
                    <option value="FIXED">Fixed</option>
                    <option value="PERCENT">Percent</option>
                    <option value="MULTIPLIER">Multiplier</option>
                  </select>
                </div>
                <div>
                  <label className="field-label">Value</label>
                  <input
                    type="number"
                    step="0.1"
                    className="field-input mono"
                    value={ruleForm.value}
                    onChange={(e) => setRuleForm((p) => ({ ...p, value: e.target.value }))}
                  />
                </div>
              </div>
              <div className="dialog-footer">
                <button type="button" className="btn btn-secondary glass-interactive" onClick={closeModal}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary glass-interactive">
                  Create rule
                </button>
              </div>
            </form>
          )}

          {activeModal === "stock" && (
            <form onSubmit={handleSaveStockMove} className="stack-4">
              <div>
                <label className="field-label">Item SKU</label>
                <select
                  className="field-input"
                  value={stockForm.sku}
                  onChange={(e) => setStockForm((p) => ({ ...p, sku: e.target.value }))}
                >
                  <option value="">Select SKU from item master</option>
                  {items
                    .filter((it) => it.active)
                    .map((it) => {
                      const bal = visibleStock.find((st) => st.sku === it.sku);
                      return (
                        <option key={it.sku} value={it.sku}>
                          {it.sku} — {it.name} ({bal ? bal.onHand : 0} {it.baseUnit})
                        </option>
                      );
                    })}
                </select>
              </div>
              <div className="grid-2">
                <div>
                  <label className="field-label">Action</label>
                  <select
                    className="field-input"
                    value={stockForm.purpose}
                    onChange={(e) =>
                      setStockForm((p) => ({ ...p, purpose: e.target.value as "SITE_USE" | "RECEIPT" | "RETURN" }))
                    }
                  >
                    <option value="SITE_USE">Issue for site use (-)</option>
                    <option value="RECEIPT">Receive to site (+)</option>
                    <option value="RETURN">Return to store (+)</option>
                  </select>
                </div>
                <div>
                  <label className="field-label">Quantity</label>
                  <input
                    type="number"
                    min="1"
                    className="field-input mono"
                    value={stockForm.qty}
                    onChange={(e) => setStockForm((p) => ({ ...p, qty: e.target.value }))}
                  />
                </div>
              </div>
              <div>
                <label className="field-label">Reference note</label>
                <input
                  className="field-input"
                  value={stockForm.note}
                  onChange={(e) => setStockForm((p) => ({ ...p, note: e.target.value }))}
                />
              </div>
              <div className="dialog-footer">
                <button type="button" className="btn btn-secondary glass-interactive" onClick={closeModal}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary glass-interactive">
                  Post movement
                </button>
              </div>
            </form>
          )}

          
          {activeModal === "item" && (
            <form onSubmit={handleSaveItem} className="stack-4">
              <div className="grid-2">
                <div>
                  <label className="field-label">SKU code</label>
                  <input className="field-input mono" required disabled={!!editingItemSku} value={itemForm.sku} onChange={(e) => setItemForm((p) => ({ ...p, sku: e.target.value }))} />
                </div>
                <div>
                  <label className="field-label">Item group</label>
                  <select className="field-input" value={itemForm.group} onChange={(e) => setItemForm((p) => ({ ...p, group: e.target.value as ItemMaster["group"] }))}>
                    <option value="Packaging">Packaging</option>
                    <option value="Cold Chain">Cold Chain</option>
                    <option value="Safety">Safety</option>
                    <option value="Consumables">Consumables</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="field-label">Item name</label>
                <input className="field-input" required value={itemForm.name} onChange={(e) => setItemForm((p) => ({ ...p, name: e.target.value }))} />
              </div>
              <div className="grid-3">
                <div>
                  <label className="field-label">Base unit</label>
                  <input className="field-input" value={itemForm.baseUnit} onChange={(e) => setItemForm((p) => ({ ...p, baseUnit: e.target.value }))} />
                </div>
                <div>
                  <label className="field-label">Pack unit</label>
                  <input className="field-input" value={itemForm.packUnit} onChange={(e) => setItemForm((p) => ({ ...p, packUnit: e.target.value }))} />
                </div>
                <div>
                  <label className="field-label">Units / pack</label>
                  <input type="number" min="1" className="field-input mono" value={itemForm.packFactor} onChange={(e) => setItemForm((p) => ({ ...p, packFactor: e.target.value }))} />
                </div>
              </div>
              <div className="grid-3">
                <div>
                  <label className="field-label">Reorder level</label>
                  <input type="number" min="0" className="field-input mono" value={itemForm.defaultReorder} onChange={(e) => setItemForm((p) => ({ ...p, defaultReorder: e.target.value }))} />
                </div>
                <div>
                  <label className="field-label">Unit cost</label>
                  <input type="number" min="0" className="field-input mono" value={itemForm.unitCost} onChange={(e) => setItemForm((p) => ({ ...p, unitCost: e.target.value }))} />
                </div>
                <div>
                  <label className="field-label">Barcode</label>
                  <input className="field-input mono" value={itemForm.barcode} onChange={(e) => setItemForm((p) => ({ ...p, barcode: e.target.value }))} />
                </div>
              </div>
              <div className="dialog-footer">
                <button type="button" className="btn btn-secondary glass-interactive" onClick={closeModal}>Cancel</button>
                <button type="submit" className="btn btn-primary glass-interactive">{editingItemSku ? "Save SKU" : "Create SKU"}</button>
              </div>
            </form>
          )}

          {activeModal === "reconcile" && (
            <form onSubmit={handleSaveReconcile} className="stack-4">
              <div>
                <label className="field-label">Item at site</label>
                <select
                  className="field-input"
                  value={`${reconcileForm.sku}::${reconcileForm.siteId}`}
                  onChange={(e) => {
                    const [sku, siteId] = e.target.value.split("::");
                    const st = stock.find((s) => s.sku === sku && s.siteId === siteId);
                    setReconcileForm((p) => ({ ...p, sku, siteId, countedQty: String(st?.onHand ?? 0) }));
                  }}
                >
                  {visibleStock.map((s) => {
                    const sName = sites.find((st) => st.id === s.siteId)?.name || s.siteId;
                    return (
                      <option key={`${s.sku}-${s.siteId}`} value={`${s.sku}::${s.siteId}`}>
                        {s.sku} — {s.name} ({sName}: {s.onHand} {s.unit})
                      </option>
                    );
                  })}
                </select>
              </div>
              <div className="grid-2">
                <div>
                  <label className="field-label">Counted physical quantity</label>
                  <input type="number" min="0" className="field-input mono" value={reconcileForm.countedQty} onChange={(e) => setReconcileForm((p) => ({ ...p, countedQty: e.target.value }))} />
                </div>
                <div>
                  <label className="field-label">Audit note</label>
                  <input className="field-input" value={reconcileForm.note} onChange={(e) => setReconcileForm((p) => ({ ...p, note: e.target.value }))} />
                </div>
              </div>
              <div className="dialog-footer">
                <button type="button" className="btn btn-secondary glass-interactive" onClick={closeModal}>Cancel</button>
                <button type="submit" className="btn btn-primary glass-interactive">Post reconciliation</button>
              </div>
            </form>
          )}

          {activeModal === "leave" && (
            <form onSubmit={handleSaveLeave} className="stack-4">
              <div className="grid-2">
                <div>
                  <label className="field-label">Employee</label>
                  <select className="field-input" value={leaveForm.empId} onChange={(e) => setLeaveForm((p) => ({ ...p, empId: e.target.value }))}>
                    {visibleEmployees.filter((e) => !e.isLeft).map((emp) => (
                      <option key={emp.id} value={emp.id}>{emp.name} ({emp.siteId})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="field-label">Leave type</label>
                  <select className="field-input" value={leaveForm.leaveType} onChange={(e) => setLeaveForm((p) => ({ ...p, leaveType: e.target.value as LeaveRequest["leaveType"] }))}>
                    <option value="CASUAL">Casual (Paid)</option>
                    <option value="SICK">Sick (Paid)</option>
                    <option value="EARNED">Earned (Paid)</option>
                    <option value="LOP">Loss of Pay (Unpaid)</option>
                  </select>
                </div>
              </div>
              <div className="grid-3">
                <div>
                  <label className="field-label">Days</label>
                  <input type="number" step="0.5" min="0.5" className="field-input mono" value={leaveForm.days} onChange={(e) => setLeaveForm((p) => ({ ...p, days: e.target.value }))} />
                </div>
                <div>
                  <label className="field-label">From</label>
                  <input className="field-input" value={leaveForm.fromDate} onChange={(e) => setLeaveForm((p) => ({ ...p, fromDate: e.target.value }))} />
                </div>
                <div>
                  <label className="field-label">To</label>
                  <input className="field-input" value={leaveForm.toDate} onChange={(e) => setLeaveForm((p) => ({ ...p, toDate: e.target.value }))} />
                </div>
              </div>
              <div>
                <label className="field-label">Reason</label>
                <input className="field-input" value={leaveForm.reason} onChange={(e) => setLeaveForm((p) => ({ ...p, reason: e.target.value }))} />
              </div>
              <div className="dialog-footer">
                <button type="button" className="btn btn-secondary glass-interactive" onClick={closeModal}>Cancel</button>
                <button type="submit" className="btn btn-primary glass-interactive">Save leave</button>
              </div>
            </form>
          )}

          {activeModal === "claim" && (
            <form onSubmit={handleSaveClaim} className="stack-4">
              <div className="grid-2">
                <div>
                  <label className="field-label">Employee</label>
                  <select className="field-input" value={claimForm.empId} onChange={(e) => setClaimForm((p) => ({ ...p, empId: e.target.value }))}>
                    {visibleEmployees.filter((e) => !e.isLeft).map((emp) => (
                      <option key={emp.id} value={emp.id}>{emp.name} ({emp.siteId})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="field-label">Type</label>
                  <select className="field-input" value={claimForm.kind} onChange={(e) => setClaimForm((p) => ({ ...p, kind: e.target.value as AdvanceClaim["kind"] }))}>
                    <option value="EXPENSE">Site expense claim (+)</option>
                    <option value="ADVANCE">Salary advance (-)</option>
                  </select>
                </div>
              </div>
              <div className="grid-2">
                <div>
                  <label className="field-label">Amount</label>
                  <input type="number" min="1" className="field-input mono" value={claimForm.amount} onChange={(e) => setClaimForm((p) => ({ ...p, amount: e.target.value }))} />
                </div>
                <div>
                  <label className="field-label">Note</label>
                  <input className="field-input" value={claimForm.note} onChange={(e) => setClaimForm((p) => ({ ...p, note: e.target.value }))} />
                </div>
              </div>
              <div className="dialog-footer">
                <button type="button" className="btn btn-secondary glass-interactive" onClick={closeModal}>Cancel</button>
                <button type="submit" className="btn btn-primary glass-interactive">Save entry</button>
              </div>
            </form>
          )}

          {activeModal === "transfer" && (
            <form onSubmit={handleSaveTransfer} className="stack-4">
              <div>
                <label className="field-label">SKU to transfer</label>
                <select
                  className="field-input"
                  value={`${transferForm.sku}::${transferForm.fromSiteId}`}
                  onChange={(e) => {
                    const [sku, fromSiteId] = e.target.value.split("::");
                    const nextDest = sites.find((s) => s.id !== fromSiteId)?.id || "";
                    setTransferForm((p) => ({ ...p, sku, fromSiteId, toSiteId: p.toSiteId === fromSiteId ? nextDest : p.toSiteId }));
                  }}
                >
                  {visibleStock.map((s) => {
                    const sName = sites.find((st) => st.id === s.siteId)?.name || s.siteId;
                    return (
                      <option key={`${s.sku}-${s.siteId}`} value={`${s.sku}::${s.siteId}`}>
                        {s.sku} — {s.name} ({sName}: {s.onHand} {s.unit})
                      </option>
                    );
                  })}
                </select>
              </div>
              <div className="grid-2">
                <div>
                  <label className="field-label">Destination site</label>
                  <select
                    className="field-input"
                    value={transferForm.toSiteId}
                    onChange={(e) => setTransferForm((p) => ({ ...p, toSiteId: e.target.value }))}
                  >
                    {sites.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="field-label">Quantity</label>
                  <input
                    type="number"
                    min="1"
                    className="field-input mono"
                    value={transferForm.qty}
                    onChange={(e) => setTransferForm((p) => ({ ...p, qty: e.target.value }))}
                  />
                </div>
              </div>
              <div className="dialog-footer">
                <button type="button" className="btn btn-secondary glass-interactive" onClick={closeModal}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary glass-interactive">
                  Confirm transfer
                </button>
              </div>
            </form>
          )}

          
          {activeModal === "invite" && (
            <form onSubmit={handleCreateInvite} className="stack-4">
              <div>
                <label className="field-label">Full name (optional)</label>
                <input className="field-input" placeholder="e.g., Amit Verma" value={inviteForm.name} onChange={(e) => setInviteForm((p) => ({ ...p, name: e.target.value }))} />
              </div>
              <div>
                <label className="field-label">Invitee work email</label>
                <input type="email" required className="field-input" placeholder="name@company.in" value={inviteForm.email} onChange={(e) => setInviteForm((p) => ({ ...p, email: e.target.value }))} />
              </div>
              <div className="grid-2">
                <div>
                  <label className="field-label">Assign role</label>
                  <select className="field-input" value={inviteForm.roleId} onChange={(e) => setInviteForm((p) => ({ ...p, roleId: e.target.value }))}>
                    {roles.filter((r) => r.id !== "role-super-admin").map((r) => (
                      <option key={r.id} value={r.id}>{r.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="field-label">Team</label>
                  <input className="field-input" value={inviteForm.team} onChange={(e) => setInviteForm((p) => ({ ...p, team: e.target.value }))} />
                </div>
              </div>
              <div className="grid-2">
                <div>
                  <label className="field-label">Reports to (Manager)</label>
                  <select className="field-input" value={inviteForm.managerId} onChange={(e) => setInviteForm((p) => ({ ...p, managerId: e.target.value }))}>
                    {users.map((u) => (
                      <option key={u.id} value={u.id}>{u.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="field-label">Primary site</label>
                  <select className="field-input" value={inviteForm.siteId} onChange={(e) => setInviteForm((p) => ({ ...p, siteId: e.target.value }))}>
                    {sites.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="dialog-footer">
                <button type="button" className="btn btn-secondary glass-interactive" onClick={closeModal}>Cancel</button>
                <button type="submit" className="btn btn-primary glass-interactive">Generate invite link</button>
              </div>
            </form>
          )}

          {activeModal === "editUser" && (
            <form onSubmit={handleSaveEditUser} className="stack-4">
              <div className="grid-2">
                <div>
                  <label className="field-label">Role</label>
                  <select className="field-input" value={editUserForm.roleId} onChange={(e) => setEditUserForm((p) => ({ ...p, roleId: e.target.value }))}>
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>{r.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="field-label">Team</label>
                  <input className="field-input" value={editUserForm.team} onChange={(e) => setEditUserForm((p) => ({ ...p, team: e.target.value }))} />
                </div>
              </div>
              <div>
                <label className="field-label">Reports to (Manager)</label>
                <select className="field-input" value={editUserForm.managerId} onChange={(e) => setEditUserForm((p) => ({ ...p, managerId: e.target.value }))}>
                  <option value="">Top level (No manager)</option>
                  {users.filter((u) => u.id !== editUserId).map((u) => (
                    <option key={u.id} value={u.id}>{u.name}</option>
                  ))}
                </select>
              </div>
              {!users.find((u) => u.id === editUserId)?.isSuperAdmin && sites.length > 0 && (
                <div>
                  <label className="field-label">Assigned sites</label>
                  <div className="row-gap-2" style={{ flexWrap: "wrap" }}>
                    {sites.map((s) => {
                      const assigned = editUserForm.assignedSites.includes(s.id);
                      return (
                        <button
                          key={s.id}
                          type="button"
                          className={`perm-chip ${assigned ? "on" : ""}`}
                          onClick={() =>
                            setEditUserForm((p) => ({
                              ...p,
                              assignedSites: assigned
                                ? p.assignedSites.filter((id) => id !== s.id)
                                : [...p.assignedSites, s.id],
                            }))
                          }
                        >
                          {s.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              <div className="dialog-footer">
                <button type="button" className="btn btn-secondary glass-interactive" onClick={closeModal}>Cancel</button>
                <button type="submit" className="btn btn-primary glass-interactive">Save changes</button>
              </div>
            </form>
          )}

          {activeModal === "role" && (
            <form onSubmit={handleSaveRole} className="stack-4">
              <div>
                <label className="field-label">Role name</label>
                <input
                  className="field-input"
                  required
                  placeholder="e.g. Regional Auditor"
                  value={roleForm.name}
                  onChange={(e) => setRoleForm((p) => ({ ...p, name: e.target.value }))}
                />
              </div>
              <div>
                <label className="field-label">Site scope</label>
                <select
                  className="field-input"
                  value={roleForm.scopeMode}
                  onChange={(e) =>
                    setRoleForm((p) => ({ ...p, scopeMode: e.target.value as "ALL" | "ASSIGNED" }))
                  }
                >
                  <option value="ASSIGNED">Assigned sites only</option>
                  <option value="ALL">All sites</option>
                </select>
              </div>
              <div className="dialog-footer">
                <button type="button" className="btn btn-secondary glass-interactive" onClick={closeModal}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary glass-interactive">
                  Create role
                </button>
              </div>
            </form>
          )}

          {activeModal === "lock" && (
            <div className="stack-4">
              <p className="secondary">
                Locking <strong>{selectedRunId}</strong> freezes wage rules and net payable amounts
                for payout. Are you sure?
              </p>
              <div className="dialog-footer">
                <button type="button" className="btn btn-secondary glass-interactive" onClick={closeModal}>
                  Cancel
                </button>
                <button type="button" className="btn btn-primary glass-interactive" onClick={handleLockRun}>
                  Lock payroll run
                </button>
              </div>
            </div>
          )}

        </div>
      </dialog>

      <FaceCameraModal
        open={Boolean(faceEnrollTarget)}
        mode="enroll"
        title={
          faceEnrollTarget?.mode === "existing"
            ? `Re-enroll Face · ${faceEnrollTarget.empName}`
            : `Capture Worker Face${empForm.name ? ` · ${empForm.name}` : ""}`
        }
        subtitle="Position a single face clearly in the viewfinder to extract a 128-D AI face descriptor."
        employeeName={
          faceEnrollTarget?.mode === "existing" ? faceEnrollTarget.empName : empForm.name
        }
        onClose={() => setFaceEnrollTarget(null)}
        onCaptureEnroll={handleCompleteFaceEnroll}
      />



      {showWelcomeWizard && liveUser && (
        <WelcomeWizard
          user={liveUser}
          apiConnected={apiConnected}
          onApplyOrgProfile={({ orgName, accent, terminology }) => {
            setBranding((prev) => ({
              ...prev,
              org_name: orgName,
              accent_hex: accent,
              terminology: { ...prev.terminology, ...terminology },
            }));
          }}
          onSiteCreated={(st) => {
            setSites((prev) => [...prev, { ...st, active: true }]);
            if (st.warehouseId) {
              setWarehouses((prev) => [...prev, { id: st.warehouseId!, code: st.code || "", name: st.name, site_id: st.id }]);
            }
            setSelectedSiteId(st.id);
          }}
          onInviteCreated={(inv) => {
            setInvites((prev) => [
              {
                id: inv.id,
                token: inv.token,
                url: inv.url,
                email: inv.email,
                roleId: "role-supervisor",
                team: inv.team,
                managerId: null,
                assignedSites: [],
                status: "PENDING",
                expiresAt: "7 days",
              },
              ...prev,
            ]);
          }}
          onComplete={(startTour) => {
            try { localStorage.setItem(`warden_fre_done_${liveUser.id}`, "1"); } catch {}
            setShowWelcomeWizard(false);
            if (apiConnected) {
              wardenApi.completeFre().catch(() => undefined);
            }
            if (startTour) setShowTour(true);
          }}
        />
      )}

      {showTour && (
        <GuidedTour
          onNavigate={(target) => setPage(target)}
          onClose={() => {
            setShowTour(false);
            setPage("hub");
          }}
        />
      )}

      {onboardingState && (
        <OnboardingFlow
          mode={onboardingState.mode}
          invite={onboardingState.invite}
          roles={roles}
          sites={sites}
          onClose={() => setOnboardingState(null)}
          onCompleteFirstSignup={({ orgName, fullName, email, firstSite }) => {
            setBranding((prev) => ({ ...prev, org_name: orgName }));
            setUsers((prev) =>
              prev.map((u) => (u.isSuperAdmin ? { ...u, name: fullName, email } : u))
            );
            setActiveRoleId("role-super-admin");
            setOnboardingState(null);
            pushToast(`Super Admin ready for ${orgName} (${firstSite})`);
            logAudit(`Created Super Admin ${fullName}`);
          }}
          onCompleteInviteSignup={({ invite, fullName, chosenRoleId }) => {
            const newUser: UserAccount = {
              id: `USR-${101 + users.length}`,
              name: fullName,
              email: invite.email,
              roleId: chosenRoleId,
              isSuperAdmin: false,
              team: invite.team,
              managerId: invite.managerId,
              assignedSites: invite.assignedSites,
              status: "ACTIVE",
            };
            setUsers((prev) => [...prev, newUser]);
            setInvites((prev) =>
              prev.map((i) => (i.id === invite.id ? { ...i, status: "ACCEPTED" } : i))
            );
            setActiveRoleId(chosenRoleId);
            setOnboardingState(null);
            pushToast(`Onboarded ${fullName} into ${invite.team}`);
            logAudit(`Accepted invite for ${fullName}`);
          }}
        />
      )}

      <div className="scroll-edge-bottom" aria-hidden="true" />
      <nav className="bottom-dock" aria-label="Portrait quick navigation">
        {navItems.map((item) => {
          const active = page === item.id;
          return (
            <button
              key={item.id}
              type="button"
              className="dock-btn glass-interactive"
              aria-current={active ? "page" : undefined}
              onClick={() => setPage(item.id)}
            >
              {active && (
                <motion.span
                  layoutId="mobile-dock-lens"
                  className="dock-lens"
                  transition={{ type: "spring", stiffness: 460, damping: 34, mass: 0.7 }}
                  aria-hidden="true"
                />
              )}
              <span className="dock-content">
                {item.icon}
                <span className="truncate">{item.shortLabel}</span>
              </span>
            </button>
          );
        })}
      </nav>

      <div className="toast-region" aria-live="polite" aria-atomic="true">
        {toasts.map((toast) => (
          <div key={toast.id} className="surface-panel toast-item">
            <span>{toast.message}</span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              aria-label="Dismiss"
              onClick={() => setToasts((prev) => prev.filter((x) => x.id !== toast.id))}
            >
              <X size={13} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <AppShell />
    </ThemeProvider>
  );
}
