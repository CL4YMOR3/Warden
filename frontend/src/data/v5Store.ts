export type PermissionId =
  | "sites:view"
  | "sites:create"
  | "employees:view"
  | "employees:crud"
  | "attendance:take"
  | "inventory:view"
  | "inventory:move"
  | "payroll:view"
  | "payroll:rules"
  | "users:manage"
  | "rbac:manage"
  | "branding:edit";

export const ALL_PERMISSIONS: { id: PermissionId; label: string }[] = [
  { id: "sites:view", label: "View sites and attendance" },
  { id: "sites:create", label: "Create and edit sites" },
  { id: "employees:view", label: "View staff and wages" },
  { id: "employees:crud", label: "Manage staff, leaves, and exits" },
  { id: "attendance:take", label: "Record on-site attendance" },
  { id: "inventory:view", label: "View site stock and items" },
  { id: "inventory:move", label: "Issue, transfer, and reconcile stock" },
  { id: "payroll:view", label: "View pay runs and settlements" },
  { id: "payroll:rules", label: "Edit wage rules and lock runs" },
  { id: "users:manage", label: "Manage users, teams, and invite links" },
  { id: "rbac:manage", label: "Manage roles and site scope" },
  { id: "branding:edit", label: "Edit org name, logo, and theme" },
];

export interface WorkSite {
  id: string;
  code?: string;
  warehouseId?: string;
  name: string;
  lat: number;
  lng: number;
  radiusM: number;
  geofenceEnabled?: boolean;
  active: boolean;
}

export interface RoleDef {
  id: string;
  name: string;
  backendId?: string;
  backendName?: string;
  isSystem?: boolean;
  scopeMode: "ALL" | "ASSIGNED";
  assignedSites: string[];
  permissions: PermissionId[];
}

export interface WageRule {
  id: string;
  name: string;
  ruleType: "OVERTIME" | "BONUS" | "DEDUCTION" | "SHIFT_DIFF";
  calcMode: "MULTIPLIER" | "FIXED" | "PERCENT";
  value: number;
  active: boolean;
}

export interface ShiftDef {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  graceMin: number;
  allowance: number;
  active: boolean;
}

export interface EmployeeItem {
  id: string;
  name: string;
  phone: string;
  joinedAt: string;
  photoDataUrl: string;
  aadhaarNo: string;
  panNo: string;
  voterIdNo: string;
  dept: string;
  siteId: string;
  shift: string;
  payType: "DAILY" | "MONTHLY";
  rate: number;
  faceEnrolled: boolean;
  statusToday: "PRESENT" | "CHECKED_IN" | "HALF_DAY" | "ABSENT" | "PENDING";
  punchTime: string | null;
  punchInTime?: string | null;
  punchOutTime?: string | null;
  workedMinutes?: number;
  missedPunchOut?: boolean;
  gps: string | null;
  distM: number | null;
  otHours: number;
  allowances: number;
  deductions: number;
  isLeft: boolean;
  leftAt: string | null;
}

export interface ItemMaster {
  id?: string;
  sku: string;
  name: string;
  group: "Packaging" | "Cold Chain" | "Safety" | "Consumables";
  baseUnit: string;
  packUnit: string;
  packFactor: number;
  defaultReorder: number;
  unitCost: number;
  barcode: string;
  active: boolean;
}

export interface StockItem {
  sku: string;
  name: string;
  siteId: string;
  binLocation: string;
  batchNo: string;
  expiryDate: string | null;
  onHand: number;
  reorderAt: number;
  unit: string;
  unitCost: number;
}

export interface LedgerEntry {
  id: string;
  time: string;
  type: "IN" | "OUT" | "ADJUST" | "TRANSFER" | "REVERSAL";
  purpose: "RECEIPT" | "SITE_USE" | "RETURN" | "RECONCILE" | "TRANSFER" | "REVERSAL";
  sku: string;
  siteId: string;
  delta: number;
  balance: number;
  note: string;
  reversed?: boolean;
}

export interface LeaveRequest {
  id: string;
  empId: string;
  siteId: string;
  leaveType: "CASUAL" | "SICK" | "EARNED" | "LOP";
  days: number;
  fromDate: string;
  toDate: string;
  reason: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
}

export interface AdvanceClaim {
  id: string;
  empId: string;
  siteId: string;
  kind: "ADVANCE" | "EXPENSE";
  amount: number;
  note: string;
  date: string;
  status: "APPROVED" | "SETTLED";
}

export interface PayrollRun {
  id: string;
  label: string;
  period: string;
  status: "DRAFT" | "LOCKED";
  workingDays: number;
}

export interface AuditItem {
  time: string;
  actor: string;
  action: string;
}

export const INITIAL_SITES: WorkSite[] = [];

export const INITIAL_ROLES: RoleDef[] = [
  { id: "role-super-admin", name: "Super Admin", backendName: "SuperAdmin", isSystem: true, scopeMode: "ALL", assignedSites: [], permissions: ALL_PERMISSIONS.map((p) => p.id) },
  { id: "role-hr", name: "HR Manager", backendName: "HRManager", scopeMode: "ALL", assignedSites: [], permissions: ["sites:view", "employees:view", "employees:crud", "attendance:take", "payroll:view", "payroll:rules", "users:manage"] },
  { id: "role-exec", name: "Viewer", backendName: "Viewer", scopeMode: "ALL", assignedSites: [], permissions: ["sites:view", "employees:view", "inventory:view", "payroll:view"] },
  { id: "role-supervisor", name: "Site Supervisor", backendName: "SiteSupervisor", scopeMode: "ASSIGNED", assignedSites: [], permissions: ["sites:view", "employees:view", "employees:crud", "attendance:take", "inventory:view", "inventory:move", "payroll:view"] },
  { id: "role-storekeeper", name: "StoreKeeper", backendName: "StoreKeeper", scopeMode: "ASSIGNED", assignedSites: [], permissions: ["sites:view", "inventory:view", "inventory:move"] },
];

const UI_TO_BACKEND_PERMS: Record<PermissionId, string[]> = {
  "sites:view": ["attendance:read"],
  "sites:create": ["attendance:write", "inventory:adjust"],
  "employees:view": ["shifts:read"],
  "employees:crud": ["shifts:write", "employees:kyc_reveal"],
  "attendance:take": ["attendance:take", "attendance:write", "attendance:import"],
  "inventory:view": ["inventory:read"],
  "inventory:move": ["inventory:write", "inventory:adjust"],
  "payroll:view": ["payroll:read"],
  "payroll:rules": ["payroll:run"],
  "users:manage": ["rbac:read", "rbac:manage"],
  "rbac:manage": ["rbac:manage"],
  "branding:edit": ["branding:manage"],
};

export function toBackendPermissionCodes(perms: PermissionId[]): string[] {
  const out = new Set<string>();
  for (const p of perms) {
    for (const code of UI_TO_BACKEND_PERMS[p] || []) {
      out.add(code);
    }
  }
  return Array.from(out);
}

export function fromBackendPermissionCodes(codes: string[]): PermissionId[] {
  if (codes.includes("*")) {
    return ALL_PERMISSIONS.map((p) => p.id);
  }
  const codeSet = new Set(codes);
  const out: PermissionId[] = [];
  if (codeSet.has("attendance:read")) out.push("sites:view");
  if (codeSet.has("attendance:write") && codeSet.has("inventory:adjust")) out.push("sites:create");
  if (codeSet.has("shifts:read")) out.push("employees:view");
  if (codeSet.has("shifts:write")) out.push("employees:crud");
  if (codeSet.has("attendance:take")) out.push("attendance:take");
  if (codeSet.has("inventory:read")) out.push("inventory:view");
  if (codeSet.has("inventory:write") || codeSet.has("inventory:adjust")) out.push("inventory:move");
  if (codeSet.has("payroll:read")) out.push("payroll:view");
  if (codeSet.has("payroll:run")) out.push("payroll:rules");
  if (codeSet.has("rbac:read")) out.push("users:manage");
  if (codeSet.has("rbac:manage")) out.push("rbac:manage");
  if (codeSet.has("branding:manage")) out.push("branding:edit");
  return Array.from(new Set(out));
}

export const INITIAL_RULES: WageRule[] = [];

export const INITIAL_SHIFTS: ShiftDef[] = [];

export const INITIAL_EMPLOYEES: EmployeeItem[] = [];

export const INITIAL_ITEMS: ItemMaster[] = [];

export const INITIAL_STOCK: StockItem[] = [];

export const INITIAL_LEDGER: LedgerEntry[] = [];

export const INITIAL_LEAVES: LeaveRequest[] = [];

export const INITIAL_ADVANCES: AdvanceClaim[] = [];

const _now = new Date();
const _monthLabel = _now.toLocaleString("en-US", { month: "short", year: "numeric" });
const _runId = `PR-${_now.getFullYear()}-${String(_now.getMonth() + 1).padStart(2, "0")}`;

export const INITIAL_RUNS: PayrollRun[] = [
  { id: _runId, label: `${_monthLabel} (Current)`, period: _monthLabel, status: "DRAFT", workingDays: 26 },
];

export const SERIES_14D: { day: string; attendancePct: number; stockMoves: number }[] = [];

export function computeBreakdown(
  emp: EmployeeItem,
  run: PayrollRun,
  wageRules: WageRule[],
  formatMoney: (n: number) => string,
  leaves: LeaveRequest[] = [],
  advances: AdvanceClaim[] = []
) {
  const approvedLopDays = leaves
    .filter((l) => l.empId === emp.id && l.status === "APPROVED" && l.leaveType === "LOP")
    .reduce((sum, l) => sum + l.days, 0);

  const fullDays = emp.isLeft ? 12 : emp.statusToday === "ABSENT" ? run.workingDays - 2 : emp.statusToday === "PRESENT" ? run.workingDays : run.workingDays - 1;
  const halfDays = emp.statusToday === "HALF_DAY" ? 1 : 0;
  const payableDays = Math.max(0, fullDays - halfDays * 0.5 - approvedLopDays);
  const dailyRate = emp.payType === "DAILY" ? emp.rate : Math.round(emp.rate / run.workingDays);
  const hourlyRate = Math.round(dailyRate / 8);
  const basePay = Math.round(payableDays * dailyRate);

  const activeRules = wageRules.filter((r) => r.active);
  const otRule = activeRules.find((r) => r.ruleType === "OVERTIME" && r.calcMode === "MULTIPLIER");
  const otMult = otRule ? otRule.value : 1.5;
  const otPay = Math.round(emp.otHours * hourlyRate * otMult);

  const steps: { label: string; formula: string; amount: number }[] = [
    {
      label: emp.isLeft ? "Base pay (exit pro-rata)" : "Base pay",
      formula: approvedLopDays > 0
        ? `${payableDays} days (${approvedLopDays} LOP deducted) × ${formatMoney(dailyRate)}/day`
        : `${payableDays} days × ${formatMoney(dailyRate)}/day`,
      amount: basePay,
    },
    { label: `Overtime (${otMult}x)`, formula: `${emp.otHours} hrs × ${formatMoney(hourlyRate)}/hr × ${otMult}`, amount: otPay },
  ];
  if (emp.allowances > 0) steps.push({ label: "Fixed allowance", formula: "Employee profile", amount: emp.allowances });

  const expenseReimburse = advances
    .filter((a) => a.empId === emp.id && a.kind === "EXPENSE" && a.status === "APPROVED")
    .reduce((sum, a) => sum + a.amount, 0);
  if (expenseReimburse > 0) {
    steps.push({ label: "Site expense claim", formula: "Approved reimbursement", amount: expenseReimburse });
  }

  let bonusTotal = 0;
  let dedTotal = emp.deductions;
  if (emp.deductions > 0) steps.push({ label: "Base deductions", formula: "Employee profile", amount: -emp.deductions });

  const advanceRecovery = advances
    .filter((a) => a.empId === emp.id && a.kind === "ADVANCE" && a.status === "APPROVED")
    .reduce((sum, a) => sum + a.amount, 0);
  if (advanceRecovery > 0) {
    dedTotal += advanceRecovery;
    steps.push({ label: "Salary advance recovery", formula: "Approved advance", amount: -advanceRecovery });
  }

  activeRules.forEach((rule) => {
    if (rule.ruleType === "OVERTIME") return;
    const amt = rule.calcMode === "PERCENT" ? Math.round((basePay * rule.value) / 100) : Math.round(rule.value);
    if (rule.ruleType === "BONUS" || rule.ruleType === "SHIFT_DIFF") {
      bonusTotal += amt;
      steps.push({ label: rule.name, formula: rule.calcMode === "PERCENT" ? `${rule.value}% of base` : "Fixed rule", amount: amt });
    } else if (rule.ruleType === "DEDUCTION") {
      dedTotal += amt;
      steps.push({ label: rule.name, formula: rule.calcMode === "PERCENT" ? `${rule.value}% of base` : "Fixed deduction", amount: -amt });
    }
  });

  const gross = basePay + otPay + emp.allowances + expenseReimburse + bonusTotal;
  const net = Math.max(0, gross - dedTotal);
  return { payableDays, dailyRate, otPay, bonusTotal, gross, deductions: dedTotal, net, steps };
}


export interface UserAccount {
  id: string;
  name: string;
  email: string;
  roleId: string;
  isSuperAdmin: boolean;
  team: string;
  managerId: string | null;
  assignedSites: string[];
  status: "ACTIVE" | "SUSPENDED";
}

export interface InviteLink {
  id: string;
  token: string;
  url: string;
  email: string;
  inviteeName?: string;
  roleId: string;
  team: string;
  managerId: string | null;
  assignedSites: string[];
  status: "PENDING" | "ACCEPTED" | "REVOKED";
  expiresAt: string;
}

export const ROLE_ONBOARDING_STEPS: Record<string, string[]> = {
  "role-super-admin": [
    "Verify organization name, logo, and default currency",
    "Review work sites and geofence radii",
    "Generate invite links for executives, supervisors, and storekeepers",
  ],
  "role-exec": [
    "Review read-only access across all work sites",
    "Verify Hub KPIs, attendance logs, and wage summaries",
  ],
  "role-supervisor": [
    "Allow GPS location and camera access for 128-D face punches",
    "Verify assigned work site roster and shift timings",
    "Confirm leave, advance, and site stock issue rules",
  ],
  "role-storekeeper": [
    "Review Item Master SKUs, pack conversions, and bin locations",
    "Confirm site usage issue, return, and physical count rules",
  ],
  default: [
    "Verify assigned work sites and permissions",
    "Confirm daily reporting line and team channel",
  ],
};

export const INITIAL_USERS: UserAccount[] = [];

export const INITIAL_INVITES: InviteLink[] = [];
