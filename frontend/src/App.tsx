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
  Sun,
  UploadSimple,
  UserPlus,
  UsersThree,
  X,
} from "@phosphor-icons/react";
import { ThemeProvider, useTheme } from "./context/ThemeContext";
import {
  AdvanceClaim,
  AuditItem,
  computeBreakdown,
  EmployeeItem,
  INITIAL_ADVANCES,
  INITIAL_EMPLOYEES,
  INITIAL_INVITES,
  INITIAL_ITEMS,
  INITIAL_LEAVES,
  INITIAL_USERS,
  INITIAL_LEDGER,
  INITIAL_ROLES,
  INITIAL_RULES,
  INITIAL_SHIFTS,
  INITIAL_SITES,
  INITIAL_STOCK,
  INITIAL_RUNS,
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
import { tokenStore, wardenApi } from "./api/client";
import { AuthGate, LiveAuthUser } from "./components/AuthGate";
import { getOfflineQueueCount, registerAutoOfflineSync } from "./utils/offlineQueue";

const PERSIST_KEY = "warden_v5_persisted_state";

function loadPersisted<T>(key: string, fallback: T): T {
  try {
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
  const { branding, setBranding, cycleThemeMode, t, formatMoney } = useTheme();
  const [page, setPage] = useState<PageId>("hub");
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  const [sites, setSites] = useState<WorkSite[]>(() => loadPersisted("sites", INITIAL_SITES));
  const [selectedSiteId, setSelectedSiteId] = useState<string>(INITIAL_SITES[0].id);
  const [roles, setRoles] = useState<RoleDef[]>(() => loadPersisted("roles", INITIAL_ROLES));
  const [activeRoleId, setActiveRoleId] = useState<string>(INITIAL_ROLES[0].id);
  const [employees, setEmployees] = useState<EmployeeItem[]>(() => loadPersisted("employees", INITIAL_EMPLOYEES));
  const [shifts, setShifts] = useState<ShiftDef[]>(() => loadPersisted("shifts", INITIAL_SHIFTS));
  const [items, setItems] = useState<ItemMaster[]>(() => loadPersisted("items", INITIAL_ITEMS));
  const [stock, setStock] = useState<StockItem[]>(() => loadPersisted("stock", INITIAL_STOCK));
  const [ledger, setLedger] = useState<LedgerEntry[]>(() => loadPersisted("ledger", INITIAL_LEDGER));
  const [leaves, setLeaves] = useState<LeaveRequest[]>(() => loadPersisted("leaves", INITIAL_LEAVES));
  const [advances, setAdvances] = useState<AdvanceClaim[]>(() => loadPersisted("advances", INITIAL_ADVANCES));
  const [users, setUsers] = useState<UserAccount[]>(() => loadPersisted("users", INITIAL_USERS));
  const [invites, setInvites] = useState<InviteLink[]>(() => loadPersisted("invites", INITIAL_INVITES));
  const [apiConnected, setApiConnected] = useState<boolean>(false);
  const [authChecked, setAuthChecked] = useState<boolean>(false);
  const [liveUser, setLiveUser] = useState<LiveAuthUser | null>(null);
  const [needsSuperAdmin, setNeedsSuperAdmin] = useState<boolean>(false);
  const [showAuthScreen, setShowAuthScreen] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    const path = window.location.pathname;
    return path.startsWith("/signup") || path.startsWith("/login") || path.startsWith("/invite/");
  });
  const [onboardingState, setOnboardingState] = useState<null | { mode: "first-signup" | "invite"; invite: InviteLink | null }>(null);
  const [wageRules, setWageRules] = useState<WageRule[]>(INITIAL_RULES);
  const [runs, setRuns] = useState<PayrollRun[]>(INITIAL_RUNS);
  const [selectedRunId, setSelectedRunId] = useState<string>(INITIAL_RUNS[0].id);
  const [audit, setAudit] = useState<AuditItem[]>([
    { time: "10:42 IST", actor: "Site Supervisor", action: "Posted OUT 14 × SKU-401 at Howrah Central" },
    { time: "09:18 IST", actor: "Storekeeper", action: "Received 120 × SKU-408 (GRN-2026-409)" },
    { time: "06:05 IST", actor: "On-site GPS", action: "Verified Arjun Mondal & Debashis Roy (≤31m)" },
  ]);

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

  // Check Neon/FastAPI backend readiness, authenticate if live, and register online auto-sync
  useEffect(() => {
    let active = true;
    wardenApi.checkReady().then(async (ok) => {
      if (!active) return;
      setApiConnected(ok);
      if (!ok) {
        setAuthChecked(true);
        return;
      }
      try {
        const me = await wardenApi.me();
        if (active) setLiveUser(me);
      } catch {
        try {
          const boot = await wardenApi.bootstrapStatus();
          if (active) setNeedsSuperAdmin(boot.needs_super_admin);
        } catch {
          /* ignore */
        }
      } finally {
        if (active) setAuthChecked(true);
      }
    });
    const unsubscribe = registerAutoOfflineSync((res) => {
      setOfflineQueueCount(res.remaining);
      if (res.accepted > 0) {
        pushToast(`Synced ${res.accepted} queued punch(es) to Neon`);
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  // Modal state via native <dialog>
  const [activeModal, setActiveModal] = useState<
    null | "site" | "employee" | "shift" | "rule" | "stock" | "transfer" | "item" | "reconcile" | "leave" | "claim" | "invite" | "editUser" | "role" | "lock" | "csv"
  >(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  // Form states
  const [siteForm, setSiteForm] = useState({ name: "", lat: "22.5726", lng: "88.3639", radiusM: "200" });
  const [editingEmpId, setEditingEmpId] = useState<string | null>(null);
  const [empForm, setEmpForm] = useState({
    name: "",
    phone: "+91 98300 00000",
    joinedAt: "16 Dec 2026",
    photoDataUrl: "",
    aadhaarNo: "",
    panNo: "",
    voterIdNo: "",
    dept: "Dispatch",
    siteId: INITIAL_SITES[0].id,
    shift: "Morning (06:00)",
    payType: "DAILY" as "DAILY" | "MONTHLY",
    rate: "820",
    otHours: "0",
    allowances: "800",
    deductions: "200",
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
    sku: INITIAL_STOCK[0].sku,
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
    sku: INITIAL_STOCK[0].sku,
    siteId: INITIAL_STOCK[0].siteId,
    countedQty: String(INITIAL_STOCK[0].onHand),
    note: "Physical bin count",
  });
  const [leaveForm, setLeaveForm] = useState({
    empId: INITIAL_EMPLOYEES[0].id,
    siteId: INITIAL_SITES[0].id,
    leaveType: "CASUAL" as LeaveRequest["leaveType"],
    days: "1",
    fromDate: "16 Dec 2026",
    toDate: "16 Dec 2026",
    reason: "Personal work",
  });
  const [claimForm, setClaimForm] = useState({
    empId: INITIAL_EMPLOYEES[0].id,
    siteId: INITIAL_SITES[0].id,
    kind: "EXPENSE" as AdvanceClaim["kind"],
    amount: "350",
    note: "Site transport",
  });
  const [transferForm, setTransferForm] = useState({
    sku: INITIAL_STOCK[0].sku,
    toSiteId: INITIAL_SITES[1].id,
    qty: "10",
    note: "Inter-site rebalance",
  });
  const [roleForm, setRoleForm] = useState({ name: "", scopeMode: "ASSIGNED" as "ALL" | "ASSIGNED" });
  const [inviteForm, setInviteForm] = useState({
    email: "",
    roleId: "role-supervisor",
    team: "Howrah Ops",
    managerId: "USR-102",
    siteId: INITIAL_SITES[0].id,
  });
  const [editUserId, setEditUserId] = useState<string | null>(null);
  const [editUserForm, setEditUserForm] = useState({
    roleId: "role-supervisor",
    team: "Howrah Ops",
    managerId: "USR-101",
  });
  const [csvText, setCsvText] = useState("EMP-102,PRESENT,09:04 IST\nEMP-104,HALF_DAY,09:15 IST");

  const activeRole = roles.find((r) => r.id === activeRoleId) || roles[0];
  const hasPerm = (p: PermissionId) => activeRole.permissions.includes(p);

  const visibleSites = useMemo(() => {
    if (activeRole.scopeMode === "ALL") return sites;
    return sites.filter((s) => activeRole.assignedSites.includes(s.id));
  }, [sites, activeRole]);

  const visibleSiteIds = useMemo(() => new Set(visibleSites.map((s) => s.id)), [visibleSites]);
  const visibleEmployees = useMemo(
    () => employees.filter((e) => visibleSiteIds.has(e.siteId)),
    [employees, visibleSiteIds]
  );
  const visibleStock = useMemo(
    () => stock.filter((s) => visibleSiteIds.has(s.siteId)),
    [stock, visibleSiteIds]
  );
  const visibleLedger = useMemo(
    () => ledger.filter((l) => visibleSiteIds.has(l.siteId)),
    [ledger, visibleSiteIds]
  );

  useEffect(() => {
    if (visibleSites.length > 0 && !visibleSiteIds.has(selectedSiteId)) {
      setSelectedSiteId(visibleSites[0].id);
    }
  }, [visibleSites, visibleSiteIds, selectedSiteId]);

  const navItems = useMemo(() => {
    const items: { id: PageId; label: string; shortLabel: string; icon: React.ReactNode; visible: boolean }[] = [
      { id: "hub", label: "Hub", shortLabel: "Hub", icon: <SquaresFour size={18} weight="duotone" className="nav-icon" />, visible: true },
      { id: "sites", label: t("warehouses", "Sites"), shortLabel: t("warehouses", "Sites"), icon: <Buildings size={18} weight="duotone" className="nav-icon" />, visible: hasPerm("sites:view") },
      { id: "employees", label: t("employees", "Employees"), shortLabel: "Staff", icon: <IdentificationCard size={18} weight="duotone" className="nav-icon" />, visible: hasPerm("employees:view") },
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
  }, [activeRole, branding.terminology]);

  useEffect(() => {
    if (!navItems.some((n) => n.id === page)) {
      setPage(navItems[0]?.id || "hub");
    }
  }, [navItems, page]);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (activeModal && !dlg.open) dlg.showModal();
    if (!activeModal && dlg.open) dlg.close();
  }, [activeModal]);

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

  const handleMarkAttendance = (
    empId: string,
    status: EmployeeItem["statusToday"],
    method: string,
    siteId: string
  ) => {
    const site = sites.find((s) => s.id === siteId);
    const nowStr = new Date().toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false });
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

  const handleSaveSite = (e: React.FormEvent) => {
    e.preventDefault();
    if (!siteForm.name.trim()) return;
    const id = `WH-${siteForm.name.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase() || "NEW"}`;
    const newSite: WorkSite = {
      id,
      name: siteForm.name.trim(),
      lat: Number(siteForm.lat) || 22.5726,
      lng: Number(siteForm.lng) || 88.3639,
      radiusM: Number(siteForm.radiusM) || 200,
      active: true,
    };
    setSites((prev) => [...prev, newSite]);
    setSelectedSiteId(id);
    setActiveModal(null);
    setSiteForm({ name: "", lat: "22.5726", lng: "88.3639", radiusM: "200" });
    pushToast(`Created site ${newSite.name} (${id})`);
    logAudit(`Created work site ${newSite.name}`);
  };

  const handleOpenEmployeeModal = (editId: string | null, defaultSiteId: string) => {
    setEditingEmpId(editId);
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
        phone: "+91 98300 00000",
        joinedAt: "16 Dec 2026",
        photoDataUrl: "",
        aadhaarNo: "",
        panNo: "",
        voterIdNo: "",
        dept: "Dispatch",
        siteId: defaultSiteId,
        shift: shifts[0] ? `${shifts[0].name} (${shifts[0].startTime})` : "Morning (06:00)",
        payType: "DAILY",
        rate: "820",
        otHours: "0",
        allowances: "800",
        deductions: "200",
      });
    }
    setActiveModal("employee");
  };

  const handleSaveEmployee = (e: React.FormEvent) => {
    e.preventDefault();
    if (!empForm.name.trim()) return;
    if (editingEmpId) {
      setEmployees((prev) =>
        prev.map((emp) =>
          emp.id === editingEmpId
            ? {
                ...emp,
                name: empForm.name.trim(),
                phone: empForm.phone.trim(),
                joinedAt: empForm.joinedAt.trim(),
                photoDataUrl: empForm.photoDataUrl,
                aadhaarNo: empForm.aadhaarNo.trim(),
                panNo: empForm.panNo.trim().toUpperCase(),
                voterIdNo: empForm.voterIdNo.trim().toUpperCase(),
                dept: empForm.dept.trim(),
                siteId: empForm.siteId,
                shift: empForm.shift,
                payType: empForm.payType,
                rate: Number(empForm.rate) || 0,
                otHours: Number(empForm.otHours) || 0,
                allowances: Number(empForm.allowances) || 0,
                deductions: Number(empForm.deductions) || 0,
              }
            : emp
        )
      );
      pushToast(`Updated ${empForm.name}`);
      logAudit(`Updated employee ${editingEmpId}`);
    } else {
      const newId = `EMP-${101 + employees.length}`;
      const created: EmployeeItem = {
        id: newId,
        name: empForm.name.trim(),
        phone: empForm.phone.trim() || "+91 98300 00000",
        joinedAt: empForm.joinedAt.trim() || "16 Dec 2026",
        photoDataUrl: empForm.photoDataUrl,
        aadhaarNo: empForm.aadhaarNo.trim(),
        panNo: empForm.panNo.trim().toUpperCase(),
        voterIdNo: empForm.voterIdNo.trim().toUpperCase(),
        dept: empForm.dept.trim(),
        siteId: empForm.siteId,
        shift: empForm.shift,
        payType: empForm.payType,
        rate: Number(empForm.rate) || 0,
        faceEnrolled: false,
        statusToday: "PENDING",
        punchTime: null,
        gps: null,
        distM: null,
        otHours: Number(empForm.otHours) || 0,
        allowances: Number(empForm.allowances) || 0,
        deductions: Number(empForm.deductions) || 0,
        isLeft: false,
        leftAt: null,
      };
      setEmployees((prev) => [created, ...prev]);
      pushToast(`Added ${created.name} (${newId})`);
      logAudit(`Added employee ${created.name}`);
    }
    setActiveModal(null);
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

  const handleSaveShift = (e: React.FormEvent) => {
    e.preventDefault();
    if (!shiftForm.name.trim()) return;
    if (editingShiftId) {
      setShifts((prev) =>
        prev.map((s) =>
          s.id === editingShiftId
            ? {
                ...s,
                name: shiftForm.name.trim(),
                startTime: shiftForm.startTime,
                endTime: shiftForm.endTime,
                graceMin: Math.max(0, Number(shiftForm.graceMin) || 0),
                allowance: Math.max(0, Number(shiftForm.allowance) || 0),
              }
            : s
        )
      );
      pushToast(`Updated shift ${shiftForm.name}`);
    } else {
      const created: ShiftDef = {
        id: `SHF-${Date.now().toString().slice(-3)}`,
        name: shiftForm.name.trim(),
        startTime: shiftForm.startTime,
        endTime: shiftForm.endTime,
        graceMin: Math.max(0, Number(shiftForm.graceMin) || 0),
        allowance: Math.max(0, Number(shiftForm.allowance) || 0),
        active: true,
      };
      setShifts((prev) => [...prev, created]);
      pushToast(`Created shift ${created.name}`);
    }
    setActiveModal(null);
  };

  const handleSaveRule = (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleForm.name.trim()) return;
    const created: WageRule = {
      id: `rule-${Date.now()}`,
      name: ruleForm.name.trim(),
      ruleType: ruleForm.ruleType,
      calcMode: ruleForm.calcMode,
      value: Number(ruleForm.value) || 0,
      active: true,
    };
    setWageRules((prev) => [...prev, created]);
    setActiveModal(null);
    setRuleForm({ name: "", ruleType: "BONUS", calcMode: "FIXED", value: "500" });
    pushToast(`Added wage rule "${created.name}"`);
    logAudit(`Created wage rule ${created.name}`);
  };

  const handleSaveStockMove = (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Math.max(1, Number(stockForm.qty) || 0);
    const item = stock.find((s) => s.sku === stockForm.sku);
    if (!item) return;
    const isOut = stockForm.purpose === "SITE_USE";
    const delta = isOut ? -qty : qty;
    const nextBal = Math.max(0, item.onHand + delta);
    const entryType: LedgerEntry["type"] = isOut ? "OUT" : "IN";
    setStock((prev) => prev.map((s) => (s.sku === item.sku && s.siteId === item.siteId ? { ...s, onHand: nextBal } : s)));
    setLedger((prev) => [
      {
        id: `LDG-${9085 + prev.length}`,
        time: "Just now",
        type: entryType,
        purpose: stockForm.purpose,
        sku: item.sku,
        siteId: item.siteId,
        delta,
        balance: nextBal,
        note: stockForm.note || "Site stock move",
      },
      ...prev,
    ]);
    setActiveModal(null);
    pushToast(`Posted ${stockForm.purpose.replace("_", " ")} ${qty} × ${item.sku}`);
    logAudit(`${stockForm.purpose} ${qty} × ${item.sku}`);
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

  const handleSaveItem = (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemForm.sku.trim() || !itemForm.name.trim()) return;
    const payload: ItemMaster = {
      sku: itemForm.sku.trim().toUpperCase(),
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
      setItems((prev) => [payload, ...prev]);
      if (visibleSites[0]) {
        setStock((prev) => [
          {
            sku: payload.sku,
            name: payload.name,
            siteId: visibleSites[0].id,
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
    setActiveModal(null);
  };

  const handleSaveReconcile = (e: React.FormEvent) => {
    e.preventDefault();
    const row = stock.find((s) => s.sku === reconcileForm.sku && s.siteId === reconcileForm.siteId);
    if (!row) return;
    const counted = Math.max(0, Number(reconcileForm.countedQty) || 0);
    const delta = counted - row.onHand;
    setStock((prev) => prev.map((s) => (s.sku === row.sku && s.siteId === row.siteId ? { ...s, onHand: counted } : s)));
    setLedger((prev) => [
      {
        id: `LDG-${9085 + prev.length}`,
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
    setActiveModal(null);
    pushToast(`Reconciled ${row.sku} to ${counted} ${row.unit}`);
    logAudit(`Reconciled ${row.sku} (${delta >= 0 ? "+" : ""}${delta})`);
  };

  const handleReverseLedger = (entryId: string) => {
    const orig = ledger.find((l) => l.id === entryId);
    if (!orig || orig.reversed) return;
    const revDelta = -orig.delta;
    const st = stock.find((s) => s.sku === orig.sku && s.siteId === orig.siteId);
    const nextBal = Math.max(0, (st?.onHand ?? orig.balance) + revDelta);
    setStock((prev) => prev.map((s) => (s.sku === orig.sku && s.siteId === orig.siteId ? { ...s, onHand: nextBal } : s)));
    setLedger((prev) => [
      {
        id: `LDG-${9085 + prev.length}`,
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

  const handleSaveLeave = (e: React.FormEvent) => {
    e.preventDefault();
    const newLeave: LeaveRequest = {
      id: `LV-${302 + leaves.length}`,
      empId: leaveForm.empId,
      siteId: leaveForm.siteId,
      leaveType: leaveForm.leaveType,
      days: Math.max(0.5, Number(leaveForm.days) || 1),
      fromDate: leaveForm.fromDate,
      toDate: leaveForm.toDate,
      reason: leaveForm.reason || "Leave request",
      status: "APPROVED",
    };
    setLeaves((prev) => [newLeave, ...prev]);
    setActiveModal(null);
    pushToast(`Recorded ${newLeave.leaveType} leave for ${newLeave.empId}`);
    logAudit(`Added ${newLeave.leaveType} leave for ${newLeave.empId}`);
  };

  const handleSaveClaim = (e: React.FormEvent) => {
    e.preventDefault();
    const newClaim: AdvanceClaim = {
      id: `AC-${203 + advances.length}`,
      empId: claimForm.empId,
      siteId: claimForm.siteId,
      kind: claimForm.kind,
      amount: Math.max(1, Number(claimForm.amount) || 0),
      note: claimForm.note || claimForm.kind,
      date: "16 Dec 2026",
      status: "APPROVED",
    };
    setAdvances((prev) => [newClaim, ...prev]);
    setActiveModal(null);
    pushToast(`Added ${newClaim.kind} (${formatMoney(newClaim.amount)})`);
    logAudit(`Recorded ${newClaim.kind} for ${newClaim.empId}`);
  };

  const handleSaveTransfer = (e: React.FormEvent) => {
    e.preventDefault();
    const qty = Math.max(1, Number(transferForm.qty) || 0);
    const src = stock.find((s) => s.sku === transferForm.sku);
    if (!src) return;
    const nextBal = Math.max(0, src.onHand - qty);
    setStock((prev) => prev.map((s) => (s.sku === src.sku ? { ...s, onHand: nextBal } : s)));
    setLedger((prev) => [
      {
        id: `LDG-${9085 + prev.length}`,
        time: "Just now",
        type: "TRANSFER",
        purpose: "TRANSFER",
        sku: src.sku,
        siteId: transferForm.toSiteId,
        delta: qty,
        balance: nextBal,
        note: `From ${src.siteId}: ${transferForm.note}`,
      },
      ...prev,
    ]);
    setActiveModal(null);
    pushToast(`Transferred ${qty} × ${src.sku} to ${transferForm.toSiteId}`);
    logAudit(`Transferred ${qty} × ${src.sku} → ${transferForm.toSiteId}`);
  };

  const handleCreateInvite = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteForm.email.trim()) return;
    const token = `wd-${Math.random().toString(36).slice(2, 10)}`;
    const targetRole = roles.find((r) => r.id === inviteForm.roleId);
    const created: InviteLink = {
      id: `INV-${203 + invites.length}`,
      token,
      url: `https://warden.app/invite/${token}`,
      email: inviteForm.email.trim(),
      roleId: inviteForm.roleId,
      team: inviteForm.team.trim() || "Operations",
      managerId: inviteForm.managerId || null,
      assignedSites: targetRole?.scopeMode === "ALL" ? [] : [inviteForm.siteId],
      status: "PENDING",
      expiresAt: "23 Dec 2026",
    };
    setInvites((prev) => [created, ...prev]);
    setActiveModal(null);
    setInviteForm((p) => ({ ...p, email: "" }));
    pushToast(`Created invite link for ${created.email}`);
    logAudit(`Sent invite link to ${created.email}`);
  };

  const handleOpenEditUserModal = (userId: string) => {
    const u = users.find((x) => x.id === userId);
    if (!u) return;
    setEditUserId(userId);
    setEditUserForm({ roleId: u.roleId, team: u.team, managerId: u.managerId || "" });
    setActiveModal("editUser");
  };

  const handleSaveEditUser = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editUserId) return;
    setUsers((prev) =>
      prev.map((u) =>
        u.id === editUserId
          ? {
              ...u,
              roleId: u.isSuperAdmin ? u.roleId : editUserForm.roleId,
              team: editUserForm.team.trim() || u.team,
              managerId: u.isSuperAdmin ? null : editUserForm.managerId || null,
            }
          : u
      )
    );
    setActiveModal(null);
    pushToast("Updated user role and reporting line");
    logAudit(`Updated user ${editUserId} hierarchy`);
  };

  const handleSaveRole = (e: React.FormEvent) => {
    e.preventDefault();
    if (!roleForm.name.trim()) return;
    const newRole: RoleDef = {
      id: `role-${Date.now()}`,
      name: roleForm.name.trim(),
      scopeMode: roleForm.scopeMode,
      assignedSites: roleForm.scopeMode === "ASSIGNED" && sites[0] ? [sites[0].id] : [],
      permissions: ["sites:view", "employees:view", "inventory:view"],
    };
    setRoles((prev) => [...prev, newRole]);
    setActiveModal(null);
    setRoleForm({ name: "", scopeMode: "ASSIGNED" });
    pushToast(`Created role "${newRole.name}"`);
  };

  const handleLockRun = () => {
    setRuns((prev) =>
      prev.map((r) => (r.id === selectedRunId ? { ...r, status: "LOCKED" } : r))
    );
    setActiveModal(null);
    pushToast("Payroll run locked");
    logAudit(`Locked payroll run ${selectedRunId}`);
  };

  const handleCsvImport = (e: React.FormEvent) => {
    e.preventDefault();
    const lines = csvText.split("\n").map((l) => l.trim()).filter(Boolean);
    let count = 0;
    lines.forEach((line) => {
      const [id, st] = line.split(",").map((s) => s.trim());
      if (id && (st === "PRESENT" || st === "HALF_DAY" || st === "ABSENT")) {
        setEmployees((prev) =>
          prev.map((emp) =>
            emp.id === id ? { ...emp, statusToday: st, punchTime: "CSV Import IST" } : emp
          )
        );
        count += 1;
      }
    });
    setActiveModal(null);
    pushToast(`Imported ${count} biometric attendance rows`);
    logAudit(`Imported ${count} biometric CSV records`);
  };

  const handleExportCsv = () => {
    const run = runs.find((r) => r.id === selectedRunId) || runs[0];
    const header = "ID,Name,Site,PayType,Gross,Deductions,Net,Status";
    const body = visibleEmployees
      .map((emp) => {
        const c = computeBreakdown(emp, run, wageRules, formatMoney);
        return `${emp.id},"${emp.name}",${emp.siteId},${emp.payType},${c.gross},${c.deductions},${c.net},${emp.isLeft ? "EXIT" : "ACTIVE"}`;
      })
      .join("\n");
    const blob = new Blob([`${header}\n${body}`], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `payroll-${run.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast(`Exported payroll-${run.id}.csv`);
  };

  const initials = branding.org_name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("");

  const pageMeta: Record<PageId, { title: string; sub: string }> = {
    hub: { title: "Hub", sub: `${visibleSites.length} active ${t("warehouses", "sites").toLowerCase()} in your scope` },
    sites: { title: t("warehouses", "Sites"), sub: "Record on-site attendance, manage staff, and view roles" },
    employees: { title: t("employees", "Employees"), sub: "Manage employee records, KYC IDs, photos, and work shifts" },
    inventory: { title: "Site stock", sub: "Track stock sent to sites for use and view all moves" },
    payroll: { title: "Wages", sub: "Calculate pay runs, custom rules, and exit settlements" },
    users: { title: "Users", sub: "Manage user accounts, teams, reporting tree, and invite links" },
    studio: { title: "Studio", sub: "Set role access, site scopes, and org branding" },
  };

  // Extract invite token or route mode (/signup, /login, /invite/<token>)
  const pathname = typeof window !== "undefined" ? window.location.pathname : "/";
  const urlInviteMatch = pathname.match(/^\/invite\/([^/]+)/);
  const urlInviteToken = urlInviteMatch ? decodeURIComponent(urlInviteMatch[1]) : undefined;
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
        <section className="auth-panel" aria-busy="true" aria-live="polite" style={{ textAlign: "center" }}>
          <div className="auth-brand-badge" style={{ margin: "0 auto 12px" }} aria-hidden="true">
            <span className="mono" style={{ fontWeight: 600, fontSize: 14 }}>WD</span>
          </div>
          <h1 className="auth-title">Warden</h1>
          <p className="auth-subtitle">Connecting to workspace...</p>
        </section>
      </main>
    );
  }

  if ((apiConnected && !liveUser) || showAuthScreen) {
    return (
      <AuthGate
        apiConnected={apiConnected}
        needsSuperAdmin={needsSuperAdmin}
        initialMode={initialAuthMode}
        inviteToken={urlInviteToken}
        onCancelPreview={!apiConnected || Boolean(liveUser) ? () => setShowAuthScreen(false) : undefined}
        onAuthenticated={(u) => {
          setLiveUser(u);
          setNeedsSuperAdmin(false);
          setShowAuthScreen(false);
          if (u.org_name) setBranding({ ...branding, org_name: u.org_name });
          pushToast(`Signed in as ${u.full_name}${apiConnected ? " (Neon Live)" : ""}`);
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
                {branding.logo_data_url ? (
                  <img src={branding.logo_data_url} alt={branding.org_name} />
                ) : (
                  initials || "WD"
                )}
              </div>
              <div style={{ minWidth: 0 }}>
                <div className="brand-title truncate">{branding.app_title}</div>
                <div className="brand-sub truncate">{branding.org_name}</div>
              </div>
            </div>
          </div>

          <nav className="nav-list" aria-label="Main navigation">
            {navItems.map((item, idx) => (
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
                <span className="keycap">{idx + 1}</span>
              </button>
            ))}
          </nav>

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
        </div>

        <div className="sidebar-footer">
          <button
            type="button"
            className="btn btn-secondary btn-sm glass-interactive"
            style={{ width: "100%", justifyContent: "center" }}
            onClick={() => setOnboardingState({ mode: "first-signup", invite: null })}
          >
            <UserPlus size={14} weight="duotone" /> Signup &amp; onboarding
          </button>
          <div className="telemetry-chip">
            <span className="row-gap-2">
              <span className="live-dot" />
              <span>IST Sync</span>
            </span>
            <span className="mono muted">
              {activeRole.scopeMode === "ALL" ? "All sites" : `${visibleSites.length} site(s)`}
            </span>
          </div>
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
            {page === "sites" && hasPerm("attendance:take") && (
              <button
                type="button"
                className="btn btn-secondary glass-interactive"
                onClick={() => setActiveModal("csv")}
              >
                <UploadSimple size={15} /> Import CSV
              </button>
            )}
            {page === "inventory" && hasPerm("inventory:move") && (
              <>
                <button
                  type="button"
                  className="btn btn-secondary glass-interactive"
                  onClick={() => setActiveModal("reconcile")}
                >
                  Reconcile
                </button>
                <button
                  type="button"
                  className="btn btn-secondary glass-interactive"
                  onClick={() => setActiveModal("transfer")}
                >
                  <ArrowsLeftRight size={15} /> Transfer
                </button>
                <button
                  type="button"
                  className="btn btn-primary glass-interactive"
                  onClick={() => setActiveModal("stock")}
                >
                  <Plus size={15} weight="bold" /> Issue / Move
                </button>
              </>
            )}

            <button
              type="button"
              className="btn btn-secondary glass-interactive"
              onClick={() => setShowAuthScreen(true)}
              title="Open Sign up and Sign in"
            >
              <UserPlus size={15} weight="duotone" aria-hidden="true" /> {liveUser ? liveUser.full_name.split(" ")[0] : "Sign up"}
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
          {page === "hub" && (
            <HubPage
              sites={visibleSites}
              employees={visibleEmployees}
              stock={visibleStock}
              wageRules={wageRules}
              leaves={leaves}
              advances={advances}
              currentRun={runs.find((r) => r.id === selectedRunId) || runs[0]}
              auditLog={audit}
              canViewInventory={hasPerm("inventory:view")}
              canMoveInventory={hasPerm("inventory:move")}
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
              offlineMode={offlineMode}
              offlineQueueCount={offlineQueueCount}
              onToggleOffline={setOfflineMode}
              onSyncOffline={() => {
                pushToast(`Synced ${offlineQueueCount} queued attendance punches`);
                setOfflineQueueCount(0);
              }}
              onMarkAttendance={handleMarkAttendance}
              onOpenEmployeeModal={handleOpenEmployeeModal}
              onEnrollFace={(empId) => {
                setEmployees((prev) =>
                  prev.map((e) => (e.id === empId ? { ...e, faceEnrolled: true } : e))
                );
                pushToast(`Enrolled 128-D face descriptor for ${empId}`);
              }}
              onOffboardEmployee={(empId) => {
                setEmployees((prev) =>
                  prev.map((e) =>
                    e.id === empId ? { ...e, isLeft: true, leftAt: "16 Dec 2026" } : e
                  )
                );
                pushToast(`Marked ${empId} as left for exit settlement`);
              }}
              onOpenLeaveModal={(siteId) => {
                const firstEmp = visibleEmployees.find((e) => e.siteId === siteId) || visibleEmployees[0];
                setLeaveForm((p) => ({ ...p, siteId, empId: firstEmp?.id || p.empId }));
                setActiveModal("leave");
              }}
              onUpdateLeaveStatus={(leaveId, status) => {
                setLeaves((prev) => prev.map((l) => (l.id === leaveId ? { ...l, status } : l)));
                pushToast(`Leave ${leaveId} ${status.toLowerCase()}`);
              }}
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
              onDeleteEmployee={(empId) => {
                setEmployees((prev) => prev.filter((e) => e.id !== empId));
                pushToast(`Removed employee ${empId}`);
                logAudit(`Deleted employee ${empId}`);
              }}
              onOffboardEmployee={(empId) => {
                setEmployees((prev) =>
                  prev.map((e) => (e.id === empId ? { ...e, isLeft: true, leftAt: "16 Dec 2026" } : e))
                );
                pushToast(`Marked ${empId} as left for exit settlement`);
              }}
              onEnrollFace={(empId) => {
                setEmployees((prev) => prev.map((e) => (e.id === empId ? { ...e, faceEnrolled: true } : e)));
                pushToast(`Enrolled 128-D face descriptor for ${empId}`);
              }}
              onUploadPhoto={(empId, dataUrl) => {
                setEmployees((prev) => prev.map((e) => (e.id === empId ? { ...e, photoDataUrl: dataUrl } : e)));
                pushToast(`Updated photo for ${empId}`);
              }}
              onOpenShiftModal={handleOpenShiftModal}
              onToggleShiftActive={(shiftId) => {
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
              onToggleItemActive={(sku: string) => {
                setItems((prev) => prev.map((it) => (it.sku === sku ? { ...it, active: !it.active } : it)));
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
              onToggleRule={(id) => {
                setWageRules((prev) =>
                  prev.map((r) => (r.id === id ? { ...r, active: !r.active } : r))
                );
                pushToast("Updated wage rule status");
              }}
              onOpenRuleModal={() => setActiveModal("rule")}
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
              onToggleUserStatus={(userId) => {
                setUsers((prev) =>
                  prev.map((u) =>
                    u.id === userId ? { ...u, status: u.status === "ACTIVE" ? "SUSPENDED" : "ACTIVE" } : u
                  )
                );
                pushToast("Updated user status");
              }}
              onCopyInviteLink={(url) => {
                if (navigator.clipboard) navigator.clipboard.writeText(url).catch(() => {});
                pushToast("Copied invite link");
              }}
              onTestInviteOnboarding={(inv) => setOnboardingState({ mode: "invite", invite: inv })}
              onRevokeInvite={(inviteId) => {
                setInvites((prev) => prev.map((i) => (i.id === inviteId ? { ...i, status: "REVOKED" } : i)));
                pushToast(`Revoked invite ${inviteId}`);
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
              onToggleScopeMode={(roleId) =>
                setRoles((prev) =>
                  prev.map((r) =>
                    r.id === roleId
                      ? { ...r, scopeMode: r.scopeMode === "ALL" ? "ASSIGNED" : "ALL" }
                      : r
                  )
                )
              }
              onToggleSiteAssignment={(roleId, siteId) =>
                setRoles((prev) =>
                  prev.map((r) => {
                    if (r.id !== roleId) return r;
                    const exists = r.assignedSites.includes(siteId);
                    return {
                      ...r,
                      assignedSites: exists
                        ? r.assignedSites.filter((s) => s !== siteId)
                        : [...r.assignedSites, siteId],
                    };
                  })
                )
              }
              onTogglePermission={(roleId, perm) =>
                setRoles((prev) =>
                  prev.map((r) => {
                    if (r.id !== roleId) return r;
                    const exists = r.permissions.includes(perm);
                    return {
                      ...r,
                      permissions: exists
                        ? r.permissions.filter((p) => p !== perm)
                        : [...r.permissions, perm],
                    };
                  })
                )
              }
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
              {activeModal === "employee" && (editingEmpId ? "Edit employee" : "Add employee")}
              {activeModal === "rule" && "New custom wage rule"}
              {activeModal === "stock" && "Post stock movement"}
              {activeModal === "transfer" && "Inter-site stock transfer"}
              {activeModal === "role" && "Create custom role"}
              {activeModal === "lock" && "Lock payroll run"}
              {activeModal === "csv" && "Import biometric CSV"}
            </h2>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              aria-label="Close modal"
              onClick={() => setActiveModal(null)}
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
                  <label className="field-label">Radius (m)</label>
                  <input
                    type="number"
                    className="field-input mono"
                    value={siteForm.radiusM}
                    onChange={(e) => setSiteForm((p) => ({ ...p, radiusM: e.target.value }))}
                  />
                </div>
              </div>
              <div className="dialog-footer">
                <button type="button" className="btn btn-secondary glass-interactive" onClick={() => setActiveModal(null)}>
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
                  <label className="field-label">{t("department", "Department")}</label>
                  <input
                    className="field-input"
                    value={empForm.dept}
                    onChange={(e) => setEmpForm((p) => ({ ...p, dept: e.target.value }))}
                  />
                </div>
              </div>
              <div className="grid-2">
                <div>
                  <label className="field-label">{t("warehouse", "Site")}</label>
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
              <div className="dialog-footer">
                <button type="button" className="btn btn-secondary glass-interactive" onClick={() => setActiveModal(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary glass-interactive">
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
                <button type="button" className="btn btn-secondary glass-interactive" onClick={() => setActiveModal(null)}>Cancel</button>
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
                <button type="button" className="btn btn-secondary glass-interactive" onClick={() => setActiveModal(null)}>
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
                  {visibleStock.map((s) => (
                    <option key={s.sku} value={s.sku}>
                      {s.sku} — {s.name} ({s.onHand} {s.unit})
                    </option>
                  ))}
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
                <button type="button" className="btn btn-secondary glass-interactive" onClick={() => setActiveModal(null)}>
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
                <button type="button" className="btn btn-secondary glass-interactive" onClick={() => setActiveModal(null)}>Cancel</button>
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
                  {visibleStock.map((s) => (
                    <option key={`${s.sku}-${s.siteId}`} value={`${s.sku}::${s.siteId}`}>
                      {s.sku} — {s.name} ({s.siteId}: {s.onHand} {s.unit})
                    </option>
                  ))}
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
                <button type="button" className="btn btn-secondary glass-interactive" onClick={() => setActiveModal(null)}>Cancel</button>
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
                <button type="button" className="btn btn-secondary glass-interactive" onClick={() => setActiveModal(null)}>Cancel</button>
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
                <button type="button" className="btn btn-secondary glass-interactive" onClick={() => setActiveModal(null)}>Cancel</button>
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
                  value={transferForm.sku}
                  onChange={(e) => setTransferForm((p) => ({ ...p, sku: e.target.value }))}
                >
                  {visibleStock.map((s) => (
                    <option key={s.sku} value={s.sku}>
                      {s.sku} — {s.name} ({s.siteId})
                    </option>
                  ))}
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
                <button type="button" className="btn btn-secondary glass-interactive" onClick={() => setActiveModal(null)}>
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
                <button type="button" className="btn btn-secondary glass-interactive" onClick={() => setActiveModal(null)}>Cancel</button>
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
              <div className="dialog-footer">
                <button type="button" className="btn btn-secondary glass-interactive" onClick={() => setActiveModal(null)}>Cancel</button>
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
                <button type="button" className="btn btn-secondary glass-interactive" onClick={() => setActiveModal(null)}>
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
                <button type="button" className="btn btn-secondary glass-interactive" onClick={() => setActiveModal(null)}>
                  Cancel
                </button>
                <button type="button" className="btn btn-primary glass-interactive" onClick={handleLockRun}>
                  Lock payroll run
                </button>
              </div>
            </div>
          )}

          {activeModal === "csv" && (
            <form onSubmit={handleCsvImport} className="stack-4">
              <div>
                <label className="field-label">Biometric CSV rows (EMP-ID, STATUS, TIME)</label>
                <textarea
                  className="field-input mono"
                  rows={4}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                />
              </div>
              <div className="dialog-footer">
                <button type="button" className="btn btn-secondary glass-interactive" onClick={() => setActiveModal(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary glass-interactive">
                  Import punches
                </button>
              </div>
            </form>
          )}
        </div>
      </dialog>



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
