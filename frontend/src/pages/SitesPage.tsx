import React, { useState } from "react";
import { CalendarCheck, Check, CurrencyInr, Fingerprint, Plus, UserPlus, X } from "@phosphor-icons/react";
import { useTheme } from "../context/ThemeContext";
import { LiquidSegmentedControl } from "../components/LiquidSegmentedControl";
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
}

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
  offlineMode,
  offlineQueueCount,
  onToggleOffline,
  onSyncOffline,
  onMarkAttendance,
  onOpenEmployeeModal,
  onEnrollFace,
  onOffboardEmployee,
  onOpenLeaveModal,
  onUpdateLeaveStatus,
  onOpenClaimModal,
  onCreateSite,
}) => {
  const { t, formatMoney } = useTheme();
  const [tab, setTab] = useState<"attendance" | "employees" | "leaves" | "roles">("attendance");
  const [candidateIdx, setCandidateIdx] = useState(0);
  const [scanState, setScanState] = useState<"idle" | "scanning" | "verified">("idle");

  const activeSite = sites.find((s) => s.id === selectedSiteId) || sites[0];
  if (!activeSite) {
    return (
      <div className="surface-panel p-6 stack-4" style={{ alignItems: "flex-start" }}>
        <div>
          <h2 className="section-title">No {t("warehouses", "sites").toLowerCase()} yet</h2>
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
  const pending = siteEmps.filter((e) => e.statusToday !== "PRESENT" && e.faceEnrolled && !e.isLeft);
  const candidate = pending[candidateIdx % Math.max(1, pending.length)] || siteEmps[0];
  const assignedRoles = roles.filter((r) => r.scopeMode === "ALL" || r.assignedSites.includes(activeSite.id));
  const reticleColor = scanState === "verified" ? "#4ade80" : "var(--accent)";

  const runFaceScan = () => {
    if (!candidate || !canTakeAttendance) return;
    setScanState("scanning");
    setTimeout(() => {
      setScanState("verified");
      onMarkAttendance(candidate.id, "PRESENT", "Face 128-D + GPS", activeSite.id);
      setTimeout(() => {
        setScanState("idle");
        setCandidateIdx((c) => c + 1);
      }, 650);
    }, 420);
  };

  return (
    <div className="stack-5">
      <section className="grid-3" aria-label="Work sites">
        {sites.map((s) => {
          const emps = employees.filter((e) => e.siteId === s.id && !e.isLeft);
          const pres = emps.filter((e) => e.statusToday === "PRESENT").length;
          const selected = s.id === activeSite.id;
          return (
            <button
              key={s.id}
              type="button"
              className="surface-card site-card"
              style={{ borderColor: selected ? "var(--accent)" : "var(--border-hairline)" }}
              onClick={() => {
                onSelectSite(s.id);
                setCandidateIdx(0);
                setScanState("idle");
              }}
            >
              <div className="row-between">
                <span className="mono tabular muted" style={{ fontSize: 11.5 }}>{s.code || s.id.slice(0, 8)}</span>
                <span className={`status-pill ${selected ? "status-ok" : "status-neutral"}`}>
                  {selected ? "Selected" : `${s.radiusM}m pin`}
                </span>
              </div>
              <div style={{ fontSize: 15, fontWeight: 600, marginTop: 6 }}>{s.name}</div>
              <div className="row-between muted" style={{ fontSize: 12, marginTop: 10 }}>
                <span>{pres}/{emps.length} present today</span>
                <span className="mono tabular">{s.lat.toFixed(3)}, {s.lng.toFixed(3)}</span>
              </div>
            </button>
          );
        })}
      </section>

      <div className="surface-panel p-5 stack-4">
        <div className="row-between">
          <div>
            <div className="row-gap-2">
              <h2 className="section-title" style={{ fontSize: 16 }}>{activeSite.name}</h2>
              <span className="status-pill status-ok mono tabular">
                <span className="live-dot" />
                GPS {activeSite.lat.toFixed(4)}, {activeSite.lng.toFixed(4)} · {activeSite.radiusM}m
              </span>
            </div>
            <p className="section-sub">
              {canTakeAttendance || canCrudEmployees
                ? "Supervisor & admin controls active"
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
              { value: "employees", label: `${t("employees")} (${siteEmps.length})` },
              { value: "leaves", label: "Leaves & claims" },
              { value: "roles", label: "Roles" },
            ]}
          />
        </div>

        {tab === "attendance" && (
          <div className="grid-12">
            {canTakeAttendance && candidate && (
              <div className="col-5 surface-card stack-4">
                <div className="row-between">
                  <div>
                    <h3 className="section-title">On-site face &amp; GPS check-in</h3>
                    <p className="section-sub">Captures IST timestamp + WGS84 coordinates</p>
                  </div>
                  <label className="row-gap-2" style={{ fontSize: 12, cursor: "pointer" }}>
                    <input type="checkbox" checked={offlineMode} onChange={(e) => onToggleOffline(e.target.checked)} />
                    <span>Offline queue</span>
                  </label>
                </div>

                <div className="viewfinder">
                  <div className="reticle">
                    <span className="reticle-corner rc-tl" style={{ borderColor: reticleColor }} />
                    <span className="reticle-corner rc-tr" style={{ borderColor: reticleColor }} />
                    <span className="reticle-corner rc-bl" style={{ borderColor: reticleColor }} />
                    <span className="reticle-corner rc-br" style={{ borderColor: reticleColor }} />
                    <div className="vf-avatar mono">{candidate.name.split(" ").map((w) => w[0]).join("")}</div>
                    <div style={{ fontSize: 13.5, fontWeight: 500 }}>{candidate.name}</div>
                    <div className="mono" style={{ fontSize: 11.5, color: "#a1a1a6" }}>{candidate.id}</div>
                  </div>
                  <div className="vf-telemetry mono tabular">
                    <span>EAR: {scanState === "verified" ? "0.19 PASS" : scanState === "scanning" ? "checking..." : "ready"}</span>
                    <span>GPS: 24m / {activeSite.radiusM}m</span>
                  </div>
                </div>

                <div className="row-gap-2">
                  <button type="button" className="btn btn-primary btn-kiosk" style={{ flex: 1 }} onClick={runFaceScan}>
                    <Fingerprint size={16} />
                    <span>{scanState === "scanning" ? "Verifying GPS & face..." : "Verify face & stamp GPS"}</span>
                  </button>
                  <button type="button" className="btn btn-secondary btn-kiosk" onClick={() => { setCandidateIdx((c) => c + 1); setScanState("idle"); }}>
                    Next
                  </button>
                </div>
              </div>
            )}

            <div className={canTakeAttendance && candidate ? "col-7 surface-card" : "surface-card"} style={{ padding: 0, overflow: "hidden", gridColumn: canTakeAttendance && candidate ? undefined : "span 12" }}>
              <div className="row-between" style={{ padding: "14px 16px", borderBottom: "1px solid var(--border-hairline)" }}>
                <h3 className="section-title">Site attendance log (Date, Time IST &amp; GPS)</h3>
                {offlineQueueCount > 0 && canTakeAttendance && (
                  <button type="button" className="btn btn-secondary btn-sm" onClick={onSyncOffline}>Sync {offlineQueueCount} queued</button>
                )}
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>{t("employee")}</th>
                      <th>Status</th>
                      <th>Date &amp; time (IST)</th>
                      <th>GPS &amp; geofence</th>
                      {canTakeAttendance && <th className="text-right">Record</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {siteEmps.map((emp) => (
                      <tr key={emp.id}>
                        <td>
                          <div style={{ fontWeight: 500 }}>{emp.name}</div>
                          <div className="mono muted" style={{ fontSize: 11.5 }}>{emp.id} · {emp.shift}</div>
                        </td>
                        <td>
                          <span className={`status-pill ${emp.statusToday === "PRESENT" ? "status-ok" : emp.statusToday === "HALF_DAY" ? "status-warn" : emp.statusToday === "ABSENT" ? "status-err" : "status-neutral"}`}>
                            {emp.statusToday.replace("_", " ")}
                          </span>
                        </td>
                        <td className="mono tabular" style={{ fontSize: 12 }}>{emp.punchTime || <span className="muted">Not recorded</span>}</td>
                        <td className="mono tabular" style={{ fontSize: 11.5 }}>
                          {emp.gps ? (
                            <>
                              {emp.gps} <span className="status-pill status-ok" style={{ marginLeft: 4 }}>{emp.distM}m OK</span>
                            </>
                          ) : (
                            <span className="muted">--</span>
                          )}
                        </td>
                        {canTakeAttendance && (
                          <td className="text-right">
                            <div className="row-gap-2" style={{ justifyContent: "flex-end" }}>
                              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onMarkAttendance(emp.id, "PRESENT", "Supervisor GPS", activeSite.id)}>In</button>
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onMarkAttendance(emp.id, "HALF_DAY", "Supervisor GPS", activeSite.id)}>Half</button>
                              <button type="button" className="btn btn-ghost btn-sm" onClick={() => onMarkAttendance(emp.id, "ABSENT", "Supervisor GPS", activeSite.id)}>Abs</button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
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
                  ? "Supervisors can add employees, edit wages, enroll faces, or mark an employee as left."
                  : "Read-only employee & wage directory."}
              </p>
              {canCrudEmployees && (
                <button type="button" className="btn btn-primary" onClick={() => onOpenEmployeeModal(null, activeSite.id)}>
                  <UserPlus size={15} />
                  <span>Add {t("employee").toLowerCase()}</span>
                </button>
              )}
            </div>
            <div className="table-wrap" style={{ border: "1px solid var(--border-hairline)", borderRadius: 12 }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>{t("employee")}</th>
                    <th>{t("department")}</th>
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
    </div>
  );
};
