import React, { useState } from "react";
import {
  CalendarCheck,
  Camera,
  Check,
  ClockCountdown,
  CurrencyInr,
  DownloadSimple,
  MapPin,
  Plus,
  SlidersHorizontal,
  UserPlus,
  X,
} from "@phosphor-icons/react";
import { useTheme } from "../context/ThemeContext";
import { LiquidSegmentedControl } from "../components/LiquidSegmentedControl";
import { FaceCameraModal, FaceCheckInResult } from "../components/FaceCameraModal";
import { AdvanceClaim, EmployeeItem, LeaveRequest, RoleDef, WorkSite } from "../data/v5Store";

interface SitesPageProps {
  sites: WorkSite[];
  selectedSiteId: string;
  onSelectSite: (id: string) => void;
  employees: EmployeeItem[];
  leaves: LeaveRequest[];
  advances: AdvanceClaim[];
  roles: RoleDef[];
  searchQuery: string;
  canTakeAttendance: boolean;
  canCrudEmployees: boolean;
  canEditSite?: boolean;
  offlineMode: boolean;
  offlineQueueCount: number;
  onToggleOffline: (v: boolean) => void;
  onSyncOffline: () => void;
  onMarkAttendance: (empId: string, status: EmployeeItem["statusToday"], method: string, siteId: string) => void;
  onOpenEmployeeModal: (editId: string | null, defaultSiteId: string) => void;
  onEnrollFace: (empId: string) => void;
  onOffboardEmployee: (empId: string) => void;
  onOpenLeaveModal: (siteId: string) => void;
  onUpdateLeaveStatus: (leaveId: string, status: "APPROVED" | "REJECTED") => void;
  onOpenClaimModal: (siteId: string) => void;
  onCreateSite?: () => void;
  onUpdateSiteGeofence?: (siteId: string, geofenceEnabled: boolean, radiusM: number) => Promise<void> | void;
  onFaceCheckInSuccess?: (res: FaceCheckInResult, siteId: string) => void;
  onForcePunchOut?: (empId: string, attendanceDate: string, punchOutIso: string, reason: string) => Promise<void> | void;
}

const RADIUS_PRESETS = [100, 150, 300, 500];

export const SitesPage: React.FC<SitesPageProps> = ({
  sites,
  selectedSiteId,
  onSelectSite,
  employees,
  leaves,
  advances,
  roles,
  searchQuery,
  canTakeAttendance,
  canCrudEmployees,
  canEditSite = false,
  offlineQueueCount,
  onSyncOffline,
  onOpenEmployeeModal,
  onEnrollFace,
  onOffboardEmployee,
  onOpenLeaveModal,
  onUpdateLeaveStatus,
  onOpenClaimModal,
  onCreateSite,
  onUpdateSiteGeofence,
  onFaceCheckInSuccess,
  onForcePunchOut,
}) => {
  const { formatMoney } = useTheme();
  const [tab, setTab] = useState<"attendance" | "employees" | "leaves" | "roles">("attendance");

  // Camera modal state for Kiosk Scan (mode="kiosk") and Roster Check-In (mode="roster")
  const [cameraModal, setCameraModal] = useState<{
    open: boolean;
    mode: "kiosk" | "roster";
    employeeCode?: string;
    employeeName?: string;
    punchType: "IN" | "OUT" | "AUTO";
  }>({ open: false, mode: "kiosk", punchType: "AUTO" });

  // Inline geofence editor popover
  const [geoOpen, setGeoOpen] = useState(false);
  const [geoEnabledDraft, setGeoEnabledDraft] = useState(true);
  const [geoRadiusDraft, setGeoRadiusDraft] = useState("150");
  const [geoSaving, setGeoSaving] = useState(false);

  // Force Punch Out modal
  const [forceOutEmp, setForceOutEmp] = useState<EmployeeItem | null>(null);
  const [forceOutTime, setForceOutTime] = useState("18:00");
  const [forceOutReason, setForceOutReason] = useState("");
  const [forceOutBusy, setForceOutBusy] = useState(false);

  const activeSite = sites.find((s) => s.id === selectedSiteId) || sites[0];
  if (!activeSite) {
    return (
      <div className="surface-panel p-6 stack-4" style={{ alignItems: "flex-start" }}>
        <div>
          <h2 className="section-title">No sites yet</h2>
          <p className="section-sub">
            Create your first work site to start tracking on-site attendance, staff assignments, and site stock.
          </p>
        </div>
        {onCreateSite && (
          <button type="button" className="btn btn-primary glass-interactive" onClick={onCreateSite}>
            <Plus size={15} weight="bold" aria-hidden="true" /> Create site
          </button>
        )}
      </div>
    );
  }

  const q = searchQuery.toLowerCase();
  const siteEmps = employees.filter(
    (e) =>
      e.siteId === activeSite.id &&
      (!q || e.name.toLowerCase().includes(q) || e.id.toLowerCase().includes(q) || e.dept.toLowerCase().includes(q))
  );
  const activeEmps = siteEmps.filter((e) => !e.isLeft);
  const enrolledCount = activeEmps.filter((e) => e.faceEnrolled).length;
  const assignedRoles = roles.filter((r) => r.scopeMode === "ALL" || r.assignedSites.includes(activeSite.id));
  const siteGeoOn = activeSite.geofenceEnabled !== false;

  const openGeoEditor = () => {
    setGeoEnabledDraft(siteGeoOn);
    setGeoRadiusDraft(String(activeSite.radiusM || 150));
    setGeoOpen((v) => !v);
  };

  const handleSaveGeo = async () => {
    if (!onUpdateSiteGeofence) return;
    const rad = Math.min(5000, Math.max(25, Number(geoRadiusDraft) || 150));
    setGeoSaving(true);
    try {
      await onUpdateSiteGeofence(activeSite.id, geoEnabledDraft, rad);
      setGeoOpen(false);
    } finally {
      setGeoSaving(false);
    }
  };

  const handleExportAttendanceCsv = () => {
    const today = new Date().toISOString().slice(0, 10);
    const headers = [
      "Date",
      "Employee Code",
      "Name",
      "Site",
      "Punch In",
      "Punch Out",
      "Worked Hours",
      "Geofence Distance (m)",
      "Status",
    ];
    const rows = siteEmps.map((emp) => [
      today,
      emp.id,
      emp.name,
      activeSite.name,
      emp.punchInTime || emp.punchTime || "",
      emp.punchOutTime || "",
      emp.workedMinutes ? (emp.workedMinutes / 60).toFixed(2) : "",
      emp.distM != null ? String(emp.distM) : "",
      emp.statusToday,
    ]);
    const csv =
      "\uFEFF" +
      [headers, ...rows]
        .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
        .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `warden-attendance-${(activeSite.code || activeSite.name).replace(/\s+/g, "-").toLowerCase()}-${today}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSubmitForceOut = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!forceOutEmp || !onForcePunchOut || forceOutReason.trim().length < 5) return;
    const today = new Date().toISOString().slice(0, 10);
    const iso = new Date(`${today}T${forceOutTime}:00`).toISOString();
    setForceOutBusy(true);
    try {
      await onForcePunchOut(forceOutEmp.id, today, iso, forceOutReason.trim());
      setForceOutEmp(null);
      setForceOutReason("");
    } finally {
      setForceOutBusy(false);
    }
  };

  return (
    <div className="stack-5">
      <section className="hub-hero row-between" aria-label="Sites overview" style={{ gap: 16 }}>
        <div>
          <div className="hub-hero-eyebrow">Field Sites</div>
          <h2 className="hub-hero-title">
            {sites.length} active {sites.length === 1 ? "site" : "sites"} in scope
          </h2>
          <p className="hub-hero-meta">
            {employees.filter((e) => !e.isLeft && (e.statusToday === "PRESENT" || e.statusToday === "CHECKED_IN")).length}/{employees.filter((e) => !e.isLeft).length} staff checked in today · {sites.filter((s) => s.geofenceEnabled !== false).length} geofences enforced
          </p>
        </div>
      </section>

      <section className="grid-3" aria-label="Work sites">
        {sites.map((s) => {
          const emps = employees.filter((e) => e.siteId === s.id && !e.isLeft);
          const pres = emps.filter((e) => e.statusToday === "PRESENT" || e.statusToday === "CHECKED_IN").length;
          const selected = s.id === activeSite.id;
          const geoOn = s.geofenceEnabled !== false;
          return (
            <button
              key={s.id}
              type="button"
              className={`surface-card site-card${selected ? " selected" : ""}`}
              style={{ borderColor: selected ? "var(--accent)" : undefined }}
              onClick={() => {
                onSelectSite(s.id);
                setGeoOpen(false);
              }}
            >
              <div className="row-between">
                <span className="mono tabular muted" style={{ fontSize: 11.5 }}>{s.code || s.id.slice(0, 8)}</span>
                <span className={`status-pill ${geoOn ? (selected ? "status-ok" : "status-neutral") : "status-warn"}`}>
                  {geoOn ? `Geofence: ${s.radiusM}m` : "Geofence: Off"}
                </span>
              </div>
              <div style={{ fontSize: 15, fontWeight: 600, marginTop: 6 }}>{s.name}</div>
              <div className="row-between muted" style={{ fontSize: 12, marginTop: 10 }}>
                <span>{pres}/{emps.length} active today</span>
                <span className="mono tabular">{s.lat.toFixed(3)}, {s.lng.toFixed(3)}</span>
              </div>
            </button>
          );
        })}
      </section>

      <div className="surface-panel p-5 stack-4">
        <div className="row-between" style={{ flexWrap: "wrap", gap: 12 }}>
          <div style={{ minWidth: 0 }}>
            <div className="row-gap-2" style={{ flexWrap: "wrap" }}>
              <h2 className="section-title" style={{ fontSize: 16 }}>{activeSite.name}</h2>
              <span className={`status-pill mono tabular ${siteGeoOn ? "status-ok" : "status-warn"}`}>
                <MapPin size={12} />
                {siteGeoOn ? `Geofence ${activeSite.radiusM}m` : "Geofence off"}
              </span>
              {(canEditSite || canCrudEmployees) && onUpdateSiteGeofence && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={openGeoEditor}
                >
                  <SlidersHorizontal size={13} /> Geofence
                </button>
              )}
            </div>
            <p className="section-sub">
              {canTakeAttendance || canCrudEmployees
                ? `Supervisor face attendance active · ${enrolledCount}/${activeEmps.length} faces enrolled`
                : "Read-only executive view — mutations restricted"}
            </p>
          </div>
          <LiquidSegmentedControl
            layoutId="sites-workspace-tabs"
            ariaLabel="Site workspace sections"
            value={tab}
            onChange={setTab}
            options={[
              { value: "attendance", label: "Attendance" },
              { value: "employees", label: `Staff (${siteEmps.length})` },
              { value: "leaves", label: "Leaves & claims" },
              { value: "roles", label: "Roles" },
            ]}
          />
        </div>

        {/* Inline Geofence Settings Panel */}
        {geoOpen && (
          <div className="surface-card p-4 stack-3" style={{ borderColor: "var(--accent)" }}>
            <div className="row-between">
              <div style={{ fontWeight: 600, fontSize: 13.5 }}>Site geofence settings</div>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setGeoOpen(false)}>
                <X size={14} />
              </button>
            </div>
            <label className="row-gap-2" style={{ fontSize: 13, cursor: "pointer" }}>
              <input
                type="checkbox"
                checked={geoEnabledDraft}
                onChange={(e) => setGeoEnabledDraft(e.target.checked)}
              />
              <span>Enforce GPS geofence for face check-in at this site</span>
            </label>
            <div className="row-gap-2" style={{ flexWrap: "wrap", alignItems: "center" }}>
              <label className="field-label" style={{ marginBottom: 0 }}>Tolerance radius (m)</label>
              <input
                type="number"
                className="field-input mono tabular"
                min={25}
                max={5000}
                step={25}
                style={{ width: 100 }}
                disabled={!geoEnabledDraft}
                value={geoRadiusDraft}
                onChange={(e) => setGeoRadiusDraft(e.target.value)}
              />
              {RADIUS_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={`btn btn-sm ${Number(geoRadiusDraft) === preset ? "btn-primary" : "btn-secondary"}`}
                  disabled={!geoEnabledDraft}
                  onClick={() => setGeoRadiusDraft(String(preset))}
                >
                  {preset}m
                </button>
              ))}
              <button
                type="button"
                className="btn btn-primary btn-sm glass-interactive"
                style={{ marginLeft: "auto" }}
                disabled={geoSaving}
                onClick={() => void handleSaveGeo()}
              >
                {geoSaving ? "Saving..." : "Save geofence"}
              </button>
            </div>
          </div>
        )}

        {tab === "attendance" && (
          <div className="stack-4">
            <div className="row-between" style={{ flexWrap: "wrap", gap: 10 }}>
              <div className="row-gap-2" style={{ flexWrap: "wrap" }}>
                {canTakeAttendance && (
                  <button
                    type="button"
                    className="btn btn-primary glass-interactive"
                    disabled={enrolledCount === 0}
                    onClick={() =>
                      setCameraModal({ open: true, mode: "kiosk", punchType: "AUTO" })
                    }
                  >
                    <Camera size={15} weight="duotone" /> Start Face Kiosk
                  </button>
                )}
                {offlineQueueCount > 0 && canTakeAttendance && (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={onSyncOffline}>
                    Sync {offlineQueueCount} queued
                  </button>
                )}
              </div>
              <button
                type="button"
                className="btn btn-secondary btn-sm glass-interactive"
                onClick={handleExportAttendanceCsv}
              >
                <DownloadSimple size={14} /> Export Attendance CSV
              </button>
            </div>

            <div className="surface-card" style={{ padding: 0, overflow: "hidden" }}>
              <div className="row-between" style={{ padding: "12px 16px", borderBottom: "1px solid var(--border-hairline)" }}>
                <h3 className="section-title">Site attendance roster (Face + GPS · Punch In &amp; Out)</h3>
                <span className="muted" style={{ fontSize: 12 }}>{activeEmps.length} active staff</span>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Staff member</th>
                      <th>Status</th>
                      <th>Punch In</th>
                      <th>Punch Out</th>
                      <th>GPS</th>
                      {canTakeAttendance && <th className="text-right">Face Verify</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {siteEmps.map((emp) => {
                      const hasIn = Boolean(emp.punchInTime || emp.statusToday === "CHECKED_IN" || emp.statusToday === "PRESENT");
                      const hasOut = Boolean(emp.punchOutTime || (emp.statusToday === "PRESENT" && emp.workedMinutes && emp.workedMinutes > 0));
                      return (
                        <tr key={emp.id}>
                          <td>
                            <div style={{ fontWeight: 500 }}>{emp.name}</div>
                            <div className="mono muted" style={{ fontSize: 11.5 }}>{emp.id} · {emp.shift}</div>
                          </td>
                          <td>
                            <div className="row-gap-2" style={{ flexWrap: "wrap" }}>
                              <span
                                className={`status-pill ${
                                  emp.statusToday === "PRESENT"
                                    ? "status-ok"
                                    : emp.statusToday === "CHECKED_IN" || emp.statusToday === "HALF_DAY"
                                      ? "status-warn"
                                      : emp.statusToday === "ABSENT"
                                        ? "status-err"
                                        : "status-neutral"
                                }`}
                              >
                                {emp.statusToday.replace("_", " ")}
                              </span>
                              {emp.missedPunchOut && (
                                <span className="status-pill status-err">Missed Out</span>
                              )}
                            </div>
                          </td>
                          <td className="mono tabular" style={{ fontSize: 12 }}>
                            {emp.punchInTime || (hasIn ? emp.punchTime : null) || <span className="muted">Pending</span>}
                          </td>
                          <td className="mono tabular" style={{ fontSize: 12 }}>
                            {emp.punchOutTime || <span className="muted">Pending</span>}
                          </td>
                          <td className="mono tabular" style={{ fontSize: 11.5 }}>
                            {emp.distM != null ? (
                              <span className="status-pill status-ok">{Math.round(emp.distM)}m</span>
                            ) : (
                              <span className="muted">--</span>
                            )}
                          </td>
                          {canTakeAttendance && (
                            <td className="text-right">
                              <div className="row-gap-2" style={{ justifyContent: "flex-end", flexWrap: "wrap" }}>
                                {!emp.faceEnrolled ? (
                                  <button
                                    type="button"
                                    className="btn btn-secondary btn-sm"
                                    onClick={() => onEnrollFace(emp.id)}
                                  >
                                    Enroll face first
                                  </button>
                                ) : (
                                  <>
                                    {!hasIn && (
                                      <button
                                        type="button"
                                        className="btn btn-primary btn-sm"
                                        onClick={() =>
                                          setCameraModal({
                                            open: true,
                                            mode: "roster",
                                            employeeCode: emp.id,
                                            employeeName: emp.name,
                                            punchType: "IN",
                                          })
                                        }
                                      >
                                        <Camera size={13} /> Punch In
                                      </button>
                                    )}
                                    {hasIn && !hasOut && (
                                      <>
                                        <button
                                          type="button"
                                          className="btn btn-secondary btn-sm"
                                          onClick={() =>
                                            setCameraModal({
                                              open: true,
                                              mode: "roster",
                                              employeeCode: emp.id,
                                              employeeName: emp.name,
                                              punchType: "OUT",
                                            })
                                          }
                                        >
                                          <Camera size={13} /> Punch Out
                                        </button>
                                        {canCrudEmployees && onForcePunchOut && (
                                          <button
                                            type="button"
                                            className="btn btn-ghost btn-sm"
                                            title="Admin override for missed punch-out"
                                            onClick={() => setForceOutEmp(emp)}
                                          >
                                            <ClockCountdown size={13} /> Force Out
                                          </button>
                                        )}
                                      </>
                                    )}
                                    {hasIn && hasOut && (
                                      <span className="muted" style={{ fontSize: 12 }}>Completed</span>
                                    )}
                                  </>
                                )}
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {tab === "employees" && (
          <div className="stack-4">
            <div className="row-between">
              <p className="section-sub">
                {canCrudEmployees
                  ? "Supervisors can add employees (mandatory live face capture), edit wages, re-enroll faces, or mark an employee as left."
                  : "Read-only employee & wage directory."}
              </p>
              {canCrudEmployees && (
                <button type="button" className="btn btn-primary" onClick={() => onOpenEmployeeModal(null, activeSite.id)}>
                  <UserPlus size={15} />
                  <span>Add staff</span>
                </button>
              )}
            </div>
            <div className="table-wrap" style={{ border: "1px solid var(--border-hairline)", borderRadius: 12 }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Staff member</th>
                    <th>Department</th>
                    <th>Wage rate</th>
                    <th>Face ID</th>
                    <th>Employment</th>
                    {canCrudEmployees && <th className="text-right">CRUD actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {siteEmps.map((emp) => (
                    <tr key={emp.id}>
                      <td>
                        <div style={{ fontWeight: 500 }}>{emp.name}</div>
                        <div className="mono muted" style={{ fontSize: 11.5 }}>{emp.id} · {emp.shift}</div>
                      </td>
                      <td>{emp.dept}</td>
                      <td className="mono tabular">{formatMoney(emp.rate)} <span className="muted">/ {emp.payType === "DAILY" ? "day" : "mo"}</span></td>
                      <td><span className={`status-pill ${emp.faceEnrolled ? "status-ok" : "status-warn"}`}>{emp.faceEnrolled ? "128-D ready" : "Unenrolled"}</span></td>
                      <td>
                        {emp.isLeft ? (
                          <span className="status-pill status-err">Left · {emp.leftAt || "Exited"}</span>
                        ) : (
                          <span className="status-pill status-ok">Active</span>
                        )}
                      </td>
                      {canCrudEmployees && (
                        <td className="text-right">
                          <div className="row-gap-2" style={{ justifyContent: "flex-end" }}>
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenEmployeeModal(emp.id, activeSite.id)}>Edit</button>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onEnrollFace(emp.id)}>{emp.faceEnrolled ? "Re-enroll" : "Enroll"}</button>
                            {!emp.isLeft && (
                              <button type="button" className="btn btn-ghost btn-sm" style={{ color: "var(--status-err)" }} onClick={() => onOffboardEmployee(emp.id)}>Mark left</button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {tab === "leaves" && (
          <div className="stack-5">
            <div className="row-between">
              <p className="section-sub">Approved LOP leaves, advances, and site expense claims sync directly to Wages</p>
              {canCrudEmployees && (
                <div className="row-gap-2">
                  <button type="button" className="btn btn-secondary btn-sm glass-interactive" onClick={() => onOpenLeaveModal(activeSite.id)}>
                    <CalendarCheck size={14} /> Add leave
                  </button>
                  <button type="button" className="btn btn-primary btn-sm glass-interactive" onClick={() => onOpenClaimModal(activeSite.id)}>
                    <CurrencyInr size={14} /> Add advance / claim
                  </button>
                </div>
              )}
            </div>

            <div className="grid-2">
              <div className="surface-card stack-3">
                <h3 className="section-title">Leave requests</h3>
                <ul className="divider-list">
                  {leaves.filter((l) => l.siteId === activeSite.id).map((lv) => {
                    const emp = employees.find((e) => e.id === lv.empId);
                    return (
                      <li key={lv.id} className="row-between">
                        <div>
                          <div style={{ fontWeight: 500 }}>{emp?.name || lv.empId} · {lv.leaveType} ({lv.days}d)</div>
                          <div className="muted" style={{ fontSize: 12 }}>{lv.fromDate} – {lv.toDate} · {lv.reason}</div>
                        </div>
                        <div className="row-gap-2">
                          <span className={`status-pill ${lv.status === "APPROVED" ? "status-ok" : lv.status === "REJECTED" ? "status-err" : "status-warn"}`}>
                            {lv.status}
                          </span>
                          {canCrudEmployees && lv.status === "PENDING" && (
                            <>
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onUpdateLeaveStatus(lv.id, "APPROVED")} title="Approve">
                                <Check size={14} />
                              </button>
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onUpdateLeaveStatus(lv.id, "REJECTED")} title="Reject">
                                <X size={14} />
                              </button>
                            </>
                          )}
                        </div>
                      </li>
                    );
                  })}
                  {leaves.filter((l) => l.siteId === activeSite.id).length === 0 && (
                    <li className="muted" style={{ fontSize: 13 }}>No leave requests for this site</li>
                  )}
                </ul>
              </div>

              <div className="surface-card stack-3">
                <h3 className="section-title">Advances &amp; expense claims</h3>
                <ul className="divider-list">
                  {advances.filter((a) => a.siteId === activeSite.id).map((ac) => {
                    const emp = employees.find((e) => e.id === ac.empId);
                    return (
                      <li key={ac.id} className="row-between">
                        <div>
                          <div style={{ fontWeight: 500 }}>{emp?.name || ac.empId} · {ac.kind}</div>
                          <div className="muted" style={{ fontSize: 12 }}>{ac.date} · {ac.note}</div>
                        </div>
                        <div className="row-gap-2">
                          <span className="mono tabular" style={{ fontWeight: 600, color: ac.kind === "EXPENSE" ? "var(--status-ok)" : "var(--status-warn)" }}>
                            {ac.kind === "EXPENSE" ? "+" : "-"}{formatMoney(ac.amount)}
                          </span>
                          <span className="status-pill status-neutral">{ac.status}</span>
                        </div>
                      </li>
                    );
                  })}
                  {advances.filter((a) => a.siteId === activeSite.id).length === 0 && (
                    <li className="muted" style={{ fontSize: 13 }}>No advances or claims for this site</li>
                  )}
                </ul>
              </div>
            </div>
          </div>
        )}

        {tab === "roles" && (
          <div className="grid-2">
            {assignedRoles.map((r) => (
              <div key={r.id} className="surface-card stack-3">
                <div className="row-between">
                  <div>
                    <div style={{ fontWeight: 600 }}>{r.name}</div>
                    <div className="muted" style={{ fontSize: 12 }}>{r.scopeMode === "ALL" ? "Global (All sites)" : "Assigned directly to this site"}</div>
                  </div>
                  <span className="status-pill status-neutral mono tabular">{r.permissions.length} powers</span>
                </div>
                <div className="row-gap-2">
                  {r.permissions.slice(0, 5).map((p) => (
                    <span key={p} className="perm-chip on mono">{p}</span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Live AI Face Camera Modal (Kiosk Scan + Roster Check-In) */}
      <FaceCameraModal
        open={cameraModal.open}
        mode={cameraModal.mode}
        title={
          cameraModal.mode === "kiosk"
            ? `Face Kiosk — ${activeSite.name}`
            : `Verify ${cameraModal.employeeName || "worker"} (${cameraModal.punchType})`
        }
        subtitle={
          cameraModal.mode === "kiosk"
            ? "Scan workers one by one. Camera stays open between punches."
            : "Verify live face and site GPS to record attendance."
        }
        site={activeSite}
        employeeCode={cameraModal.employeeCode}
        employeeName={cameraModal.employeeName}
        initialPunchType={cameraModal.punchType}
        onClose={() => setCameraModal((prev) => ({ ...prev, open: false }))}
        onCheckInSuccess={(res) => onFaceCheckInSuccess?.(res, activeSite.id)}
      />

      {/* Missed Punch-Out Admin Override Modal */}
      {forceOutEmp && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Force Punch Out"
          onClick={(e) => {
            if (e.target === e.currentTarget) setForceOutEmp(null);
          }}
        >
          <form className="modal-card stack-4" style={{ maxWidth: 420 }} onSubmit={handleSubmitForceOut}>
            <div className="row-between">
              <h3 className="section-title" style={{ fontSize: 16 }}>Force Punch Out — {forceOutEmp.name}</h3>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setForceOutEmp(null)}>
                <X size={16} />
              </button>
            </div>
            <p className="section-sub">Logged permanently to the audit trail for payroll accuracy.</p>
            <div>
              <label className="field-label">Exit time (today)</label>
              <input
                type="time"
                className="field-input"
                value={forceOutTime}
                onChange={(e) => setForceOutTime(e.target.value)}
                required
              />
            </div>
            <div>
              <label className="field-label">Reason (mandatory)</label>
              <input
                type="text"
                className="field-input"
                minLength={5}
                placeholder="e.g. Supervisor missed end-of-shift scan"
                value={forceOutReason}
                onChange={(e) => setForceOutReason(e.target.value)}
                required
              />
            </div>
            <div className="row-between">
              <button type="button" className="btn btn-ghost" onClick={() => setForceOutEmp(null)}>Cancel</button>
              <button
                type="submit"
                className="btn btn-primary glass-interactive"
                disabled={forceOutBusy || forceOutReason.trim().length < 5}
              >
                {forceOutBusy ? "Saving..." : "Record Punch Out"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
