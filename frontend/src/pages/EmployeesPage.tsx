import React, { useEffect, useState } from "react";
import {
  Camera,
  CheckCircle,
  Clock,
  Eye,
  EyeSlash,
  IdentificationCard,
  PencilSimple,
  Phone,
  Plus,
  Trash,
  UserPlus,
  WhatsappLogo,
} from "@phosphor-icons/react";
import { useTheme } from "../context/ThemeContext";
import { LiquidSegmentedControl } from "../components/LiquidSegmentedControl";
import { EmployeeItem, ShiftDef, WorkSite } from "../data/v5Store";

interface EmployeesPageProps {
  employees: EmployeeItem[];
  sites: WorkSite[];
  shifts: ShiftDef[];
  searchQuery: string;
  canCrud: boolean;
  onOpenEmployeeModal: (editId: string | null, defaultSiteId: string) => void;
  onDeleteEmployee: (empId: string) => void;
  onOffboardEmployee: (empId: string) => void;
  onEnrollFace: (empId: string) => void;
  onUploadPhoto: (empId: string, file: File) => void | Promise<void>;
  onRevealKyc?: (
    empId: string
  ) => Promise<{ aadhaar_no: string; pan_no: string; voter_id_no: string } | null>;
  onOpenShiftModal: (shiftId: string | null) => void;
  onToggleShiftActive: (shiftId: string) => void;
}

const maskId = (val: string, visible: boolean) => {
  if (!val) return "Not added";
  if (visible) return val;
  if (val.length <= 4) return "••••";
  return `${"•".repeat(Math.max(4, val.length - 4))}${val.slice(-4)}`;
};

export const EmployeesPage: React.FC<EmployeesPageProps> = ({
  employees,
  sites,
  shifts,
  searchQuery,
  canCrud,
  onOpenEmployeeModal,
  onDeleteEmployee,
  onOffboardEmployee,
  onEnrollFace,
  onUploadPhoto,
  onRevealKyc,
  onOpenShiftModal,
  onToggleShiftActive,
}) => {
  const { formatMoney } = useTheme();
  const [tab, setTab] = useState<"directory" | "shifts">("directory");
  const [siteFilter, setSiteFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "LEFT">("ALL");
  const [selectedId, setSelectedId] = useState<string>(employees[0]?.id || "");
  const [showIds, setShowIds] = useState(false);
  const [kycLoading, setKycLoading] = useState(false);
  const [kycRevealed, setKycRevealed] = useState<
    Record<string, { aadhaar_no: string; pan_no: string; voter_id_no: string }>
  >({});

  const siteName = (id: string) => sites.find((s) => s.id === id)?.name || id;
  const q = searchQuery.toLowerCase();

  const filtered = employees.filter((e) => {
    if (siteFilter !== "ALL" && e.siteId !== siteFilter) return false;
    if (statusFilter === "ACTIVE" && e.isLeft) return false;
    if (statusFilter === "LEFT" && !e.isLeft) return false;
    if (
      q &&
      !e.name.toLowerCase().includes(q) &&
      !e.id.toLowerCase().includes(q) &&
      !e.dept.toLowerCase().includes(q) &&
      !e.phone.toLowerCase().includes(q) &&
      !e.aadhaarNo.toLowerCase().includes(q) &&
      !e.panNo.toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });

  const selected = filtered.find((e) => e.id === selectedId) || filtered[0] || null;
  const activeDecryptedKyc = selected ? kycRevealed[selected.id] : undefined;

  useEffect(() => {
    setShowIds(false);
  }, [selected?.id]);

  const handleToggleKyc = async () => {
    if (!selected) return;
    if (showIds) {
      setShowIds(false);
      return;
    }
    if (onRevealKyc && !kycRevealed[selected.id]) {
      setKycLoading(true);
      try {
        const res = await onRevealKyc(selected.id);
        if (res) {
          setKycRevealed((prev) => ({ ...prev, [selected.id]: res }));
        }
      } finally {
        setKycLoading(false);
      }
    }
    setShowIds(true);
  };

  const handlePhotoFile = (empId: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    onUploadPhoto(empId, file);
    e.target.value = "";
  };

  const renderAvatar = (emp: EmployeeItem, size = 36) => {
    const initials = emp.name
      .split(" ")
      .slice(0, 2)
      .map((w) => w[0])
      .join("")
      .toUpperCase();
    return (
      <div
        className="brand-mark"
        style={{
          width: size,
          height: size,
          borderRadius: size > 40 ? 16 : 10,
          fontSize: size > 40 ? "0.9rem" : "0.7rem",
        }}
      >
        {emp.photoDataUrl ? (
          <img src={emp.photoDataUrl} alt={emp.name} loading="lazy" decoding="async" />
        ) : (
          initials
        )}
      </div>
    );
  };

  return (
    <div className="stack-5">
      <section className="hub-hero row-between" aria-label="Staff overview" style={{ gap: 16 }}>
        <div>
          <div className="hub-hero-eyebrow">Workforce Directory</div>
          <h2 className="hub-hero-title">
            {employees.filter((e) => !e.isLeft).length} active staff across {sites.length} {sites.length === 1 ? "site" : "sites"}
          </h2>
          <p className="hub-hero-meta">
            {employees.filter((e) => e.faceEnrolled && !e.isLeft).length} face-enrolled · {employees.filter((e) => e.isLeft).length} exited · {shifts.length} work {shifts.length === 1 ? "shift" : "shifts"}
          </p>
        </div>
        {tab === "directory" && canCrud && (
          <button
            type="button"
            className="btn btn-primary glass-interactive"
            onClick={() => onOpenEmployeeModal(null, sites[0]?.id || "")}
          >
            <UserPlus size={15} weight="bold" /> Add staff
          </button>
        )}
        {tab === "shifts" && canCrud && (
          <button
            type="button"
            className="btn btn-primary glass-interactive"
            onClick={() => onOpenShiftModal(null)}
          >
            <Plus size={15} weight="bold" /> New shift
          </button>
        )}
      </section>

      <div className="row-between">
        <LiquidSegmentedControl
          layoutId="employees-section-tabs"
          ariaLabel="Employee and shift sections"
          value={tab}
          onChange={setTab}
          options={[
            { value: "directory", label: `Staff (${employees.length})` },
            { value: "shifts", label: `Shifts (${shifts.length})` },
          ]}
        />

        {tab === "directory" && (
          <div className="row-gap-2">
            <select
              aria-label="Filter by site"
              className="field-input"
              style={{ width: "auto", padding: "6px 12px", fontSize: 13 }}
              value={siteFilter}
              onChange={(e) => setSiteFilter(e.target.value)}
            >
              <option value="ALL">All active sites</option>
              {sites.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
            <select
              aria-label="Filter by status"
              className="field-input"
              style={{ width: "auto", padding: "6px 12px", fontSize: 13 }}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as "ALL" | "ACTIVE" | "LEFT")}
            >
              <option value="ALL">All status</option>
              <option value="ACTIVE">Active</option>
              <option value="LEFT">Left</option>
            </select>
          </div>
        )}
      </div>

      {tab === "directory" ? (
        <div className="grid-12">
          <div className="col-8 surface-panel" style={{ overflow: "hidden" }}>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Staff member</th>
                    <th>Site &amp; shift</th>
                    <th>KYC IDs</th>
                    <th>Wage</th>
                    <th>Status</th>
                    {canCrud && <th className="text-right">Action</th>}
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((emp) => {
                    const isSelected = selected?.id === emp.id;
                    const idCount = [emp.aadhaarNo, emp.panNo, emp.voterIdNo].filter(Boolean).length;
                    return (
                      <tr
                        key={emp.id}
                        onClick={() => setSelectedId(emp.id)}
                        style={{
                          cursor: "pointer",
                          background: isSelected ? "var(--accent-soft)" : undefined,
                        }}
                      >
                        <td>
                          <div className="row-gap-2">
                            {renderAvatar(emp, 34)}
                            <div>
                              <div style={{ fontWeight: 500 }}>{emp.name}</div>
                              <div className="mono muted" style={{ fontSize: 11.5 }}>
                                {emp.id} · {emp.phone}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td>
                          <div className="secondary">{siteName(emp.siteId)}</div>
                          <div className="muted" style={{ fontSize: 11.5 }}>{emp.shift}</div>
                        </td>
                        <td>
                          <span className={`status-pill ${idCount === 3 ? "status-ok" : idCount > 0 ? "status-neutral" : "status-warn"}`}>
                            <IdentificationCard size={13} weight="duotone" /> {idCount}/3 IDs
                          </span>
                        </td>
                        <td className="mono tabular">
                          {formatMoney(emp.rate)} <span className="muted">/{emp.payType === "DAILY" ? "d" : "mo"}</span>
                        </td>
                        <td>
                          <span className={`status-pill ${emp.isLeft ? "status-err" : "status-ok"}`}>
                            {emp.isLeft ? "Left" : "Active"}
                          </span>
                        </td>
                        {canCrud && (
                          <td className="text-right" onClick={(e) => e.stopPropagation()}>
                            <div className="row-gap-2" style={{ justifyContent: "flex-end" }}>
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm glass-interactive"
                                onClick={() => onOpenEmployeeModal(emp.id, emp.siteId)}
                                title="Edit employee"
                              >
                                <PencilSimple size={13} />
                              </button>
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                style={{ color: "var(--status-err)" }}
                                onClick={() => onDeleteEmployee(emp.id)}
                                title="Delete employee"
                              >
                                <Trash size={14} />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                  {filtered.length === 0 && (
                    <tr>
                      <td colSpan={6} className="muted" style={{ textAlign: "center", padding: 24 }}>
                        No employees match this filter
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="col-4">
            {selected ? (
              <div className="surface-panel p-5 stack-4">
                <div className="row-between">
                  <div className="row-gap-3">
                    {renderAvatar(selected, 52)}
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 16 }}>{selected.name}</div>
                      <div className="mono muted" style={{ fontSize: 12 }}>
                        {selected.id} · {selected.dept}
                      </div>
                    </div>
                  </div>
                  {canCrud && (
                    <label className="btn btn-secondary btn-sm glass-interactive" style={{ cursor: "pointer" }}>
                      <Camera size={14} /> Photo
                      <input
                        type="file"
                        accept="image/*"
                        style={{ display: "none" }}
                        onChange={(e) => handlePhotoFile(selected.id, e)}
                      />
                    </label>
                  )}
                </div>

                <div className="grid-2" style={{ fontSize: 12.5 }}>
                  <div>
                    <div className="muted">Site</div>
                    <div style={{ fontWeight: 500 }}>{siteName(selected.siteId)}</div>
                  </div>
                  <div>
                    <div className="muted">Shift</div>
                    <div style={{ fontWeight: 500 }}>{selected.shift}</div>
                  </div>
                  <div>
                    <div className="muted">Phone</div>
                    {selected.phone ? (
                      <div className="row-gap-2" style={{ alignItems: "center", marginTop: 2 }}>
                        <a
                          href={`tel:${selected.phone.replace(/[^\d+]/g, "")}`}
                          className="mono"
                          style={{ color: "var(--accent)", textDecoration: "none", display: "inline-flex", alignItems: "center", gap: 4 }}
                          title="Call staff member"
                        >
                          <Phone size={13} weight="duotone" aria-hidden="true" />
                          <span>{selected.phone}</span>
                        </a>
                        {selected.phone.replace(/\D/g, "").length >= 7 && (
                          <a
                            href={`https://wa.me/${selected.phone.replace(/\D/g, "")}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn btn-ghost btn-sm"
                            style={{ padding: "2px 4px", minBlockSize: "auto", color: "#15803d" }}
                            title="Message on WhatsApp"
                            aria-label="Message on WhatsApp"
                          >
                            <WhatsappLogo size={15} weight="duotone" />
                          </a>
                        )}
                      </div>
                    ) : (
                      <div className="mono muted">—</div>
                    )}
                  </div>
                  <div>
                    <div className="muted">Joined</div>
                    <div className="mono">{selected.joinedAt}</div>
                  </div>
                </div>

                <div className="surface-card stack-3" style={{ padding: 14 }}>
                  <div className="row-between">
                    <div className="row-gap-2">
                      <IdentificationCard size={16} weight="duotone" style={{ color: "var(--accent)" }} />
                      <span style={{ fontWeight: 600, fontSize: 13 }}>Government KYC IDs</span>
                    </div>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      disabled={kycLoading}
                      onClick={() => void handleToggleKyc()}
                    >
                      {showIds ? <EyeSlash size={14} /> : <Eye size={14} />}
                      <span>{showIds ? "Hide" : kycLoading ? "Revealing..." : "Show"}</span>
                    </button>
                  </div>

                  <ul className="divider-list" style={{ fontSize: 12.5 }}>
                    <li className="row-between">
                      <span className="muted">Aadhaar card</span>
                      <span className="mono tabular" style={{ fontWeight: 500 }}>
                        {showIds && activeDecryptedKyc?.aadhaar_no
                          ? activeDecryptedKyc.aadhaar_no
                          : maskId(selected.aadhaarNo, showIds)}
                      </span>
                    </li>
                    <li className="row-between">
                      <span className="muted">PAN card</span>
                      <span className="mono tabular" style={{ fontWeight: 500 }}>
                        {showIds && activeDecryptedKyc?.pan_no
                          ? activeDecryptedKyc.pan_no
                          : maskId(selected.panNo, showIds)}
                      </span>
                    </li>
                    <li className="row-between">
                      <span className="muted">Voter ID (EPIC)</span>
                      <span className="mono tabular" style={{ fontWeight: 500 }}>
                        {showIds && activeDecryptedKyc?.voter_id_no
                          ? activeDecryptedKyc.voter_id_no
                          : maskId(selected.voterIdNo, showIds)}
                      </span>
                    </li>
                    <li className="row-between">
                      <span className="muted">Face 128-D</span>
                      <span className={`status-pill ${selected.faceEnrolled ? "status-ok" : "status-warn"}`}>
                        {selected.faceEnrolled ? "Enrolled" : "Pending"}
                      </span>
                    </li>
                  </ul>
                </div>

                {canCrud && (
                  <div className="row-gap-2">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm glass-interactive"
                      onClick={() => onOpenEmployeeModal(selected.id, selected.siteId)}
                    >
                      <PencilSimple size={14} /> Edit profile &amp; IDs
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm glass-interactive"
                      onClick={() => onEnrollFace(selected.id)}
                    >
                      <CheckCircle size={14} /> {selected.faceEnrolled ? "Re-enroll face" : "Enroll face"}
                    </button>
                    {!selected.isLeft && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        style={{ color: "var(--status-err)" }}
                        onClick={() => onOffboardEmployee(selected.id)}
                      >
                        Mark left
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="surface-panel p-5 muted">Select an employee to view profile and IDs</div>
            )}
          </div>
        </div>
      ) : (
        <section className="grid-3" aria-label="Work shifts">
          {shifts.map((sh) => {
            const count = employees.filter((e) => !e.isLeft && e.shift.startsWith(sh.name)).length;
            return (
              <article key={sh.id} className="surface-panel p-5 stack-4" style={{ opacity: sh.active ? 1 : 0.6 }}>
                <div className="row-between">
                  <div className="row-gap-2">
                    <Clock size={16} weight="duotone" style={{ color: "var(--text-muted)", flexShrink: 0 }} aria-hidden="true" />
                    <div>
                      <h2 className="section-title">{sh.name}</h2>
                      <div className="mono muted" style={{ fontSize: 12 }}>
                        {sh.startTime} – {sh.endTime}
                      </div>
                    </div>
                  </div>
                  <span className={`status-pill ${sh.active ? "status-ok" : "status-neutral"}`}>
                    {sh.active ? "Active" : "Paused"}
                  </span>
                </div>

                <ul className="divider-list" style={{ fontSize: 12.5 }}>
                  <li className="row-between">
                    <span className="muted">Late grace window</span>
                    <span className="mono tabular">{sh.graceMin} min</span>
                  </li>
                  <li className="row-between">
                    <span className="muted">Shift allowance</span>
                    <span className="mono tabular">
                      {sh.allowance > 0 ? `+${formatMoney(sh.allowance)}/day` : "Standard"}
                    </span>
                  </li>
                  <li className="row-between">
                    <span className="muted">Assigned staff</span>
                    <span className="mono tabular" style={{ fontWeight: 600 }}>{count}</span>
                  </li>
                </ul>

                {canCrud && (
                  <div className="row-gap-2">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm glass-interactive"
                      onClick={() => onOpenShiftModal(sh.id)}
                    >
                      <PencilSimple size={13} /> Edit shift
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => onToggleShiftActive(sh.id)}
                    >
                      {sh.active ? "Pause" : "Activate"}
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
};
