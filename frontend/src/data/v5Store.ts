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
  name: string;
  lat: number;
  lng: number;
  radiusM: number;
  active: boolean;
}

export interface RoleDef {
  id: string;
  name: string;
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
  statusToday: "PRESENT" | "HALF_DAY" | "ABSENT" | "PENDING";
  punchTime: string | null;
  gps: string | null;
  distM: number | null;
  otHours: number;
  allowances: number;
  deductions: number;
  isLeft: boolean;
  leftAt: string | null;
}

export interface ItemMaster {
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

export const INITIAL_SITES: WorkSite[] = [
  { id: "WH-KOL", name: "Howrah Central Depot", lat: 22.5851, lng: 88.3426, radiusM: 180, active: true },
  { id: "WH-SIL", name: "Siliguri Transit Hub", lat: 26.7271, lng: 88.3953, radiusM: 220, active: true },
  { id: "WH-HAL", name: "Haldia Port Yard", lat: 22.0667, lng: 88.0698, radiusM: 250, active: true },
];

export const INITIAL_ROLES: RoleDef[] = [
  { id: "role-super-admin", name: "Super Admin", scopeMode: "ALL", assignedSites: [], permissions: ALL_PERMISSIONS.map((p) => p.id) },
  { id: "role-exec", name: "Executive (Read-Only)", scopeMode: "ALL", assignedSites: [], permissions: ["sites:view", "employees:view", "payroll:view"] },
  { id: "role-supervisor", name: "Site Supervisor", scopeMode: "ASSIGNED", assignedSites: ["WH-KOL"], permissions: ["sites:view", "employees:view", "employees:crud", "attendance:take", "inventory:view", "inventory:move", "payroll:view"] },
  { id: "role-storekeeper", name: "Storekeeper", scopeMode: "ASSIGNED", assignedSites: ["WH-KOL", "WH-SIL"], permissions: ["inventory:view", "inventory:move"] },
];

export const INITIAL_RULES: WageRule[] = [
  { id: "rule-ot", name: "Standard Overtime", ruleType: "OVERTIME", calcMode: "MULTIPLIER", value: 1.5, active: true },
  { id: "rule-att", name: "Punctuality Bonus", ruleType: "BONUS", calcMode: "FIXED", value: 500, active: true },
  { id: "rule-pf", name: "Statutory PF", ruleType: "DEDUCTION", calcMode: "PERCENT", value: 8, active: true },
];

export const INITIAL_SHIFTS: ShiftDef[] = [
  { id: "SHF-MOR", name: "Morning", startTime: "06:00", endTime: "14:00", graceMin: 15, allowance: 0, active: true },
  { id: "SHF-GEN", name: "General", startTime: "09:00", endTime: "18:00", graceMin: 15, allowance: 0, active: true },
  { id: "SHF-NGT", name: "Night", startTime: "21:00", endTime: "05:00", graceMin: 10, allowance: 120, active: true },
];

export const INITIAL_EMPLOYEES: EmployeeItem[] = [
  { id: "EMP-101", name: "Arjun Mondal", phone: "+91 98301 44120", joinedAt: "12 Mar 2024", photoDataUrl: "", aadhaarNo: "4821 7734 9012", panNo: "ABCDE1234F", voterIdNo: "WB/14/102/448120", dept: "Dispatch", siteId: "WH-KOL", shift: "Morning (06:00)", payType: "DAILY", rate: 820, faceEnrolled: true, statusToday: "PRESENT", punchTime: "16 Dec 2026, 06:02 IST", gps: "22.5852, 88.3428", distM: 24, otHours: 6, allowances: 1200, deductions: 450, isLeft: false, leftAt: null },
  { id: "EMP-102", name: "Piyali Ghosh", phone: "+91 98312 55218", joinedAt: "04 Jan 2025", photoDataUrl: "", aadhaarNo: "6192 4401 8832", panNo: "BKMPG4821K", voterIdNo: "WB/14/089/221904", dept: "Quality", siteId: "WH-KOL", shift: "Morning (06:00)", payType: "MONTHLY", rate: 28500, faceEnrolled: true, statusToday: "PENDING", punchTime: null, gps: null, distM: null, otHours: 4, allowances: 2000, deductions: 1800, isLeft: false, leftAt: null },
  { id: "EMP-103", name: "Debashis Roy", phone: "+91 94330 11892", joinedAt: "19 Aug 2023", photoDataUrl: "", aadhaarNo: "7740 3190 5541", panNo: "CDLPR9012M", voterIdNo: "", dept: "Packing", siteId: "WH-KOL", shift: "Morning (06:00)", payType: "DAILY", rate: 760, faceEnrolled: true, statusToday: "PRESENT", punchTime: "16 Dec 2026, 06:05 IST", gps: "22.5849, 88.3424", distM: 31, otHours: 8, allowances: 800, deductions: 300, isLeft: true, leftAt: "14 Dec 2026" },
  { id: "EMP-104", name: "Suman Das", phone: "+91 97320 66241", joinedAt: "01 Jun 2025", photoDataUrl: "", aadhaarNo: "3391 8204 7129", panNo: "DNJPD3318Q", voterIdNo: "WB/02/044/889123", dept: "Cold Storage", siteId: "WH-SIL", shift: "General (09:00)", payType: "DAILY", rate: 840, faceEnrolled: true, statusToday: "PENDING", punchTime: null, gps: null, distM: null, otHours: 2, allowances: 950, deductions: 400, isLeft: false, leftAt: null },
  { id: "EMP-105", name: "Ananya Sen", phone: "+91 98001 77319", joinedAt: "15 Nov 2024", photoDataUrl: "", aadhaarNo: "5510 6629 1140", panNo: "EFTPS7721A", voterIdNo: "WB/02/051/332018", dept: "Dispatch", siteId: "WH-SIL", shift: "General (09:00)", payType: "MONTHLY", rate: 31000, faceEnrolled: true, statusToday: "PRESENT", punchTime: "16 Dec 2026, 08:57 IST", gps: "26.7273, 88.3951", distM: 29, otHours: 0, allowances: 2400, deductions: 2100, isLeft: false, leftAt: null },
  { id: "EMP-106", name: "Bikram Mahato", phone: "+91 96741 39014", joinedAt: "22 Feb 2026", photoDataUrl: "", aadhaarNo: "9044 1283 6671", panNo: "", voterIdNo: "WB/19/112/619044", dept: "Packing", siteId: "WH-HAL", shift: "Night (21:00)", payType: "DAILY", rate: 790, faceEnrolled: false, statusToday: "ABSENT", punchTime: null, gps: null, distM: null, otHours: 5, allowances: 600, deductions: 250, isLeft: false, leftAt: null },
];

export const INITIAL_ITEMS: ItemMaster[] = [
  { sku: "SKU-401", name: "HDPE Storage Crates 60L", group: "Packaging", baseUnit: "pcs", packUnit: "stack", packFactor: 10, defaultReorder: 40, unitCost: 620, barcode: "8901401001", active: true },
  { sku: "SKU-408", name: "Corrugated Export Cartons", group: "Packaging", baseUnit: "pcs", packUnit: "bundle", packFactor: 25, defaultReorder: 150, unitCost: 48, barcode: "8901408002", active: true },
  { sku: "SKU-512", name: "Cold-Chain Gel Packs 1kg", group: "Cold Chain", baseUnit: "packs", packUnit: "box", packFactor: 12, defaultReorder: 60, unitCost: 115, barcode: "8901512003", active: true },
  { sku: "SKU-519", name: "Tamper-Evident Pallet Seals", group: "Safety", baseUnit: "boxes", packUnit: "case", packFactor: 20, defaultReorder: 120, unitCost: 290, barcode: "8901519004", active: true },
  { sku: "SKU-604", name: "Thermal Barcode Rolls 4x6", group: "Consumables", baseUnit: "rolls", packUnit: "carton", packFactor: 16, defaultReorder: 50, unitCost: 185, barcode: "8901604005", active: true },
  { sku: "SKU-615", name: "Industrial Stretch Film 23m", group: "Packaging", baseUnit: "rolls", packUnit: "box", packFactor: 6, defaultReorder: 45, unitCost: 410, barcode: "8901615006", active: true },
];

export const INITIAL_STOCK: StockItem[] = [
  { sku: "SKU-401", name: "HDPE Storage Crates 60L", siteId: "WH-KOL", binLocation: "Store > Bay A", batchNo: "B-2611", expiryDate: null, onHand: 18, reorderAt: 40, unit: "pcs", unitCost: 620 },
  { sku: "SKU-408", name: "Corrugated Export Cartons", siteId: "WH-KOL", binLocation: "Store > Bay B", batchNo: "B-2612", expiryDate: null, onHand: 340, reorderAt: 150, unit: "pcs", unitCost: 48 },
  { sku: "SKU-512", name: "Cold-Chain Gel Packs 1kg", siteId: "WH-SIL", binLocation: "Cold > Rack 2", batchNo: "CG-094", expiryDate: "28 Feb 2027", onHand: 22, reorderAt: 60, unit: "packs", unitCost: 115 },
  { sku: "SKU-519", name: "Tamper-Evident Pallet Seals", siteId: "WH-HAL", binLocation: "Gate > Locker 1", batchNo: "PS-410", expiryDate: null, onHand: 95, reorderAt: 120, unit: "boxes", unitCost: 290 },
  { sku: "SKU-604", name: "Thermal Barcode Rolls 4x6", siteId: "WH-KOL", binLocation: "Office > Shelf 3", batchNo: "TB-118", expiryDate: null, onHand: 128, reorderAt: 50, unit: "rolls", unitCost: 185 },
  { sku: "SKU-615", name: "Industrial Stretch Film 23m", siteId: "WH-SIL", binLocation: "Dispatch > Row 1", batchNo: "SF-302", expiryDate: null, onHand: 64, reorderAt: 45, unit: "rolls", unitCost: 410 },
];

export const INITIAL_LEDGER: LedgerEntry[] = [
  { id: "LDG-9084", time: "16 Dec, 10:42 IST", type: "OUT", purpose: "SITE_USE", sku: "SKU-401", siteId: "WH-KOL", delta: -14, balance: 18, note: "Issued to Dispatch bay #CH-8821" },
  { id: "LDG-9083", time: "16 Dec, 09:18 IST", type: "IN", purpose: "RECEIPT", sku: "SKU-408", siteId: "WH-KOL", delta: 120, balance: 340, note: "Vendor receipt GRN-2026-409" },
  { id: "LDG-9082", time: "16 Dec, 08:50 IST", type: "OUT", purpose: "SITE_USE", sku: "SKU-512", siteId: "WH-SIL", delta: -30, balance: 22, note: "Used for cold van #WB-74-9012" },
  { id: "LDG-9081", time: "15 Dec, 17:10 IST", type: "ADJUST", purpose: "RECONCILE", sku: "SKU-519", siteId: "WH-HAL", delta: -5, balance: 95, note: "Physical count check" },
];

export const INITIAL_LEAVES: LeaveRequest[] = [
  { id: "LV-301", empId: "EMP-102", siteId: "WH-KOL", leaveType: "CASUAL", days: 1, fromDate: "16 Dec 2026", toDate: "16 Dec 2026", reason: "Family medical visit", status: "PENDING" },
  { id: "LV-300", empId: "EMP-106", siteId: "WH-HAL", leaveType: "LOP", days: 2, fromDate: "14 Dec 2026", toDate: "15 Dec 2026", reason: "Unplanned absence", status: "APPROVED" },
];

export const INITIAL_ADVANCES: AdvanceClaim[] = [
  { id: "AC-201", empId: "EMP-101", siteId: "WH-KOL", kind: "EXPENSE", amount: 420, note: "Fuel for local crate pickup", date: "15 Dec 2026", status: "APPROVED" },
  { id: "AC-202", empId: "EMP-104", siteId: "WH-SIL", kind: "ADVANCE", amount: 1500, note: "Mid-month salary advance", date: "10 Dec 2026", status: "APPROVED" },
];

export const INITIAL_RUNS: PayrollRun[] = [
  { id: "PR-2026-12", label: "Dec 2026 (Current)", period: "01 Dec – 31 Dec 2026", status: "DRAFT", workingDays: 26 },
  { id: "PR-2026-11", label: "Nov 2026", period: "01 Nov – 30 Nov 2026", status: "LOCKED", workingDays: 25 },
];

export const SERIES_14D = [
  { day: "03 Dec", attendancePct: 91, stockMoves: 42 }, { day: "04 Dec", attendancePct: 94, stockMoves: 56 },
  { day: "05 Dec", attendancePct: 89, stockMoves: 49 }, { day: "06 Dec", attendancePct: 93, stockMoves: 64 },
  { day: "07 Dec", attendancePct: 86, stockMoves: 38 }, { day: "08 Dec", attendancePct: 92, stockMoves: 58 },
  { day: "09 Dec", attendancePct: 95, stockMoves: 71 }, { day: "10 Dec", attendancePct: 94, stockMoves: 67 },
  { day: "11 Dec", attendancePct: 90, stockMoves: 53 }, { day: "12 Dec", attendancePct: 96, stockMoves: 79 },
  { day: "13 Dec", attendancePct: 93, stockMoves: 62 }, { day: "14 Dec", attendancePct: 88, stockMoves: 45 },
  { day: "15 Dec", attendancePct: 95, stockMoves: 74 }, { day: "16 Dec", attendancePct: 94, stockMoves: 68 },
];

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

export const INITIAL_USERS: UserAccount[] = [
  { id: "USR-101", name: "Affan Shazer", email: "owner@bengallogistics.in", roleId: "role-super-admin", isSuperAdmin: true, team: "Executive", managerId: null, assignedSites: [], status: "ACTIVE" },
  { id: "USR-102", name: "Meera Nair", email: "meera@bengallogistics.in", roleId: "role-exec", isSuperAdmin: false, team: "Executive", managerId: "USR-101", assignedSites: [], status: "ACTIVE" },
  { id: "USR-103", name: "Subhajit Sen", email: "subhajit@bengallogistics.in", roleId: "role-supervisor", isSuperAdmin: false, team: "Howrah Ops", managerId: "USR-102", assignedSites: ["WH-KOL"], status: "ACTIVE" },
  { id: "USR-104", name: "Tapan Paul", email: "tapan@bengallogistics.in", roleId: "role-storekeeper", isSuperAdmin: false, team: "Howrah Ops", managerId: "USR-103", assignedSites: ["WH-KOL", "WH-SIL"], status: "ACTIVE" },
  { id: "USR-105", name: "Nandini Bose", email: "nandini@bengallogistics.in", roleId: "role-supervisor", isSuperAdmin: false, team: "North Bengal", managerId: "USR-102", assignedSites: ["WH-SIL"], status: "ACTIVE" },
];

export const INITIAL_INVITES: InviteLink[] = [
  { id: "INV-201", token: "wd-haldia-9k2a", url: "https://warden.app/invite/wd-haldia-9k2a", email: "rohan@bengallogistics.in", roleId: "role-supervisor", team: "Haldia Yard", managerId: "USR-102", assignedSites: ["WH-HAL"], status: "PENDING", expiresAt: "23 Dec 2026" },
  { id: "INV-202", token: "wd-store-4m8x", url: "https://warden.app/invite/wd-store-4m8x", email: "kunal@bengallogistics.in", roleId: "role-storekeeper", team: "North Bengal", managerId: "USR-105", assignedSites: ["WH-SIL"], status: "PENDING", expiresAt: "23 Dec 2026" },
];
