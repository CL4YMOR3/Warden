import React, { useMemo, useState } from "react";
import { DownloadSimple as Download, LockSimple as Lock, Plus, Printer, SlidersHorizontal as Sliders } from "@phosphor-icons/react";
import { useTheme } from "../context/ThemeContext";
import { LiquidSegmentedControl } from "../components/LiquidSegmentedControl";
import {
  AdvanceClaim,
  computeBreakdown,
  EmployeeItem,
  LeaveRequest,
  PayrollRun,
  WageRule,
  WorkSite,
} from "../data/v5Store";

interface WagesPageProps {
  employees: EmployeeItem[];
  sites: WorkSite[];
  runs: PayrollRun[];
  selectedRunId: string;
  onSelectRun: (id: string) => void;
  wageRules: WageRule[];
  leaves: LeaveRequest[];
  advances: AdvanceClaim[];
  searchQuery: string;
  canManageRules: boolean;
  onToggleRule: (ruleId: string) => void;
  onOpenRuleModal: () => void;
  onGenerateRun?: (periodStart: string, periodEnd: string) => Promise<void> | void;
  onRequestLockRun: () => void;
  onExportCsv: () => void;
}

export const WagesPage: React.FC<WagesPageProps> = ({
  employees,
  sites,
  runs,
  selectedRunId,
  onSelectRun,
  wageRules,
  leaves,
  advances,
  searchQuery,
  canManageRules,
  onToggleRule,
  onOpenRuleModal,
  onGenerateRun,
  onRequestLockRun,
  onExportCsv,
}) => {
  const { formatMoney } = useTheme();
  const [tab, setTab] = useState<"runs" | "rules">("runs");
  const [empFilter, setEmpFilter] = useState<"ALL" | "EXIT">("ALL");
  const [selectedEmpId, setSelectedEmpId] = useState<string>(employees[0]?.id || "");
  const [genMonth, setGenMonth] = useState("2026-12");
  const [generating, setGenerating] = useState(false);

  const activeRun =
    runs.find((r) => r.id === selectedRunId) ||
    runs[0] || {
      id: "draft-preview",
      label: "Current run",
      period: "2026-12-01 – 2026-12-31",
      workingDays: 26,
      status: "DRAFT" as const,
    };

  const handleGenerate = async () => {
    if (!onGenerateRun || !genMonth) return;
    const [yrStr, moStr] = genMonth.split("-");
    const yr = Number(yrStr);
    const mo = Number(moStr);
    if (!yr || !mo) return;
    const lastDay = new Date(yr, mo, 0).getDate();
    const periodStart = `${yrStr}-${moStr}-01`;
    const periodEnd = `${yrStr}-${moStr}-${String(lastDay).padStart(2, "0")}`;
    setGenerating(true);
    try {
      await onGenerateRun(periodStart, periodEnd);
    } finally {
      setGenerating(false);
    }
  };
  const siteName = (id: string) => sites.find((s) => s.id === id)?.name || id;
  const q = searchQuery.toLowerCase();

  const filteredEmps = useMemo(() => {
    return employees.filter((e) => {
      if (empFilter === "EXIT" && !e.isLeft) return false;
      if (
        q &&
        !e.name.toLowerCase().includes(q) &&
        !e.id.toLowerCase().includes(q) &&
        !e.dept.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [employees, empFilter, q]);

  const rows = useMemo(
    () =>
      filteredEmps.map((emp) => ({
        emp,
        calc: computeBreakdown(emp, activeRun, wageRules, formatMoney, leaves, advances),
      })),
    [filteredEmps, activeRun, wageRules, leaves, advances, formatMoney]
  );

  const selectedRow =
    rows.find((r) => r.emp.id === selectedEmpId) || rows[0] || null;

  const totalNet = rows.reduce((acc, r) => acc + r.calc.net, 0);
  const exitCount = employees.filter((e) => e.isLeft).length;
  const activeRuleCount = wageRules.filter((r) => r.active).length;

  return (
    <div className="stack-5">
      <section className="hub-hero row-between" aria-label="Payroll overview" style={{ gap: 16 }}>
        <div>
          <div className="hub-hero-eyebrow">Payroll &amp; Settlements</div>
          <h2 className="hub-hero-title">
            {activeRun.label} · {activeRun.status === "LOCKED" ? "Locked" : "Draft"}
          </h2>
          <p className="hub-hero-meta">
            {rows.length} staff in view · {activeRuleCount} active wage {activeRuleCount === 1 ? "rule" : "rules"} · {runs.length} recorded pay {runs.length === 1 ? "run" : "runs"}
          </p>
        </div>
        <div className="row-gap-2" style={{ flexWrap: "wrap" }}>
          {tab === "runs" ? (
            <>
              <button type="button" className="btn btn-secondary glass-interactive" onClick={onExportCsv}>
                <Download size={14} /> Export CSV
              </button>
              {canManageRules && activeRun.status === "DRAFT" && runs.some((r) => r.id === activeRun.id) && (
                <button type="button" className="btn btn-primary glass-interactive" onClick={onRequestLockRun}>
                  <Lock size={14} /> Lock run
                </button>
              )}
            </>
          ) : (
            canManageRules && (
              <button type="button" className="btn btn-primary glass-interactive" onClick={onOpenRuleModal}>
                <Plus size={14} /> New wage rule
              </button>
            )
          )}
        </div>
      </section>

      <div className="row-between">
        <LiquidSegmentedControl
          layoutId="wages-section-tabs"
          ariaLabel="Wages sections"
          value={tab}
          onChange={setTab}
          options={[
            { value: "runs", label: "Pay runs & settlements" },
            { value: "rules", label: `Custom wage rules (${wageRules.length})` },
          ]}
        />

        {tab === "runs" && (
          <div className="row-gap-2" style={{ flexWrap: "wrap" }}>
            <select
              className="field-input"
              style={{ width: "auto" }}
              aria-label="Select pay run"
              value={activeRun.id}
              onChange={(e) => onSelectRun(e.target.value)}
            >
              {runs.length === 0 ? (
                <option value={activeRun.id}>{activeRun.label} (DRAFT)</option>
              ) : (
                runs.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label} ({r.status})
                  </option>
                ))
              )}
            </select>
            {canManageRules && onGenerateRun && (
              <>
                <input
                  type="month"
                  className="field-input"
                  style={{ width: "auto" }}
                  aria-label="Pay run month"
                  value={genMonth}
                  onChange={(e) => setGenMonth(e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-secondary glass-interactive"
                  disabled={generating}
                  onClick={() => void handleGenerate()}
                >
                  <Plus size={14} /> {generating ? "Generating..." : "Generate monthly run"}
                </button>
              </>
            )}
          </div>
        )}
      </div>

      {tab === "runs" ? (
        <>
          <section className="kpi-grid-3" aria-label="Payroll summary">
            <article className="surface-card">
              <p className="kpi-label">Net payable ({activeRun.label})</p>
              <p className="kpi-value mono tabular" style={{ marginTop: 8 }}>
                {formatMoney(totalNet)}
              </p>
              <p className="kpi-foot">{activeRun.period}</p>
            </article>
            <article className="surface-card">
              <p className="kpi-label">Staff in view</p>
              <p className="kpi-value mono tabular" style={{ marginTop: 8 }}>
                {rows.length}
              </p>
              <p className="kpi-foot">{exitCount} exit settlements flagged</p>
            </article>
            <article className="surface-card">
              <p className="kpi-label">Active wage rules</p>
              <p className="kpi-value mono tabular" style={{ marginTop: 8 }}>
                {activeRuleCount} / {wageRules.length}
              </p>
              <p className="kpi-foot">
                {activeRun.status === "LOCKED" ? "Run locked for payout" : "Draft — recalculates live"}
              </p>
            </article>
          </section>

          <div className="row-between">
            <div className="row-gap-2">
              <button
                type="button"
                className={`btn btn-sm ${empFilter === "ALL" ? "btn-primary" : "btn-secondary"}`}
                onClick={() => setEmpFilter("ALL")}
              >
                All ({employees.length})
              </button>
              <button
                type="button"
                className={`btn btn-sm ${empFilter === "EXIT" ? "btn-primary" : "btn-secondary"}`}
                onClick={() => setEmpFilter("EXIT")}
              >
                Exit settlements ({exitCount})
              </button>
            </div>
            <span className="muted" style={{ fontSize: 12.5 }}>
              Select any row to inspect formula-by-formula calculation
            </span>
          </div>

          <section className="grid-12">
            <div className="surface-panel col-7" style={{ overflow: "hidden" }}>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Staff</th>
                      <th>Site</th>
                      <th className="text-right">Gross</th>
                      <th className="text-right">Deductions</th>
                      <th className="text-right">Net pay</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map(({ emp, calc }) => {
                      const active = selectedRow?.emp.id === emp.id;
                      return (
                        <tr
                          key={emp.id}
                          onClick={() => setSelectedEmpId(emp.id)}
                          style={{
                            cursor: "pointer",
                            background: active ? "var(--accent-soft)" : undefined,
                          }}
                        >
                          <td>
                            <div style={{ fontWeight: 500 }}>{emp.name}</div>
                            <div className="muted mono" style={{ fontSize: 11.5 }}>
                              {emp.id} · {emp.payType}
                            </div>
                          </td>
                          <td>{siteName(emp.siteId)}</td>
                          <td className="text-right mono tabular">{formatMoney(calc.gross)}</td>
                          <td className="text-right mono tabular muted">
                            −{formatMoney(calc.deductions)}
                          </td>
                          <td className="text-right mono tabular" style={{ fontWeight: 600 }}>
                            {formatMoney(calc.net)}
                          </td>
                          <td>
                            <span
                              className={`status-pill ${
                                emp.isLeft ? "status-warn" : "status-ok"
                              }`}
                            >
                              {emp.isLeft ? `Left · ${emp.leftAt || "Exit"}` : "Active"}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                    {rows.length === 0 && (
                      <tr>
                        <td colSpan={6} className="muted" style={{ textAlign: "center", padding: 24 }}>
                          No employees match the current filter.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <aside className="surface-panel p-5 col-5 stack-4">
              {selectedRow ? (
                <>
                  <div className="row-start">
                    <div>
                      <h2 className="section-title">{selectedRow.emp.name}</h2>
                      <p className="section-sub mono">
                        {selectedRow.emp.id} · {siteName(selectedRow.emp.siteId)} ·{" "}
                        {selectedRow.calc.payableDays} payable days
                      </p>
                    </div>
                    <span
                      className={`status-pill ${
                        selectedRow.emp.isLeft ? "status-warn" : "status-ok"
                      }`}
                    >
                      {selectedRow.emp.isLeft ? "Exit settlement" : "Regular pay"}
                    </span>
                  </div>

                  <ul className="divider-list">
                    {selectedRow.calc.steps.map((step, i) => (
                      <li key={i} className="row-between">
                        <div>
                          <div style={{ fontSize: 13, fontWeight: 500 }}>{step.label}</div>
                          <div className="muted mono" style={{ fontSize: 11.5 }}>
                            {step.formula}
                          </div>
                        </div>
                        <span
                          className="mono tabular"
                          style={{
                            fontWeight: 500,
                            color: step.amount < 0 ? "var(--status-err)" : "var(--text-primary)",
                          }}
                        >
                          {step.amount < 0
                            ? `−${formatMoney(Math.abs(step.amount))}`
                            : `+${formatMoney(step.amount)}`}
                        </span>
                      </li>
                    ))}
                  </ul>

                  <div
                    style={{
                      borderTop: "1px solid var(--border-strong)",
                      paddingTop: 12,
                    }}
                    className="stack-3"
                  >
                    <div className="row-between" style={{ fontSize: 13 }}>
                      <span className="muted">Gross earnings</span>
                      <span className="mono tabular">{formatMoney(selectedRow.calc.gross)}</span>
                    </div>
                    <div className="row-between" style={{ fontSize: 13 }}>
                      <span className="muted">Total deductions</span>
                      <span className="mono tabular">
                        −{formatMoney(selectedRow.calc.deductions)}
                      </span>
                    </div>
                    <div className="row-between" style={{ fontSize: 15, fontWeight: 600 }}>
                      <span>Net payable</span>
                      <span className="mono tabular" style={{ color: "var(--accent)" }}>
                        {formatMoney(selectedRow.calc.net)}
                      </span>
                    </div>
                  </div>
                </>
              ) : (
                <p className="muted">Select an employee to view their wage breakdown.</p>
              )}
            </aside>
          </section>
        </>
      ) : (
        <section className="grid-3" aria-label="Custom wage rules">
          {wageRules.map((rule) => (
            <article key={rule.id} className="surface-card stack-3">
              <div className="row-between">
                <span className="status-pill status-neutral">
                  <Sliders size={12} /> {rule.ruleType}
                </span>
                <span
                  className={`status-pill ${rule.active ? "status-ok" : "status-neutral"}`}
                >
                  {rule.active ? "Active" : "Paused"}
                </span>
              </div>
              <div>
                <h3 className="section-title">{rule.name}</h3>
                <p className="section-sub mono" style={{ marginTop: 4 }}>
                  {rule.calcMode === "MULTIPLIER"
                    ? `${rule.value}× hourly rate`
                    : rule.calcMode === "PERCENT"
                    ? `${rule.value}% of base pay`
                    : `${formatMoney(rule.value)} flat`}
                </p>
              </div>
              {canManageRules && (
                <div className="row-between" style={{ marginTop: "auto", paddingTop: 8 }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => onToggleRule(rule.id)}
                  >
                    {rule.active ? "Disable rule" : "Enable rule"}
                  </button>
                </div>
              )}
            </article>
          ))}
        </section>
      )}
    </div>
  );
};
