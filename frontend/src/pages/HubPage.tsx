import React, { useState } from "react";
import { Buildings, CurrencyInr, Plus, UserCheck, WarningCircle } from "@phosphor-icons/react";
import { useTheme } from "../context/ThemeContext";
import { LiquidSegmentedControl } from "../components/LiquidSegmentedControl";
import {
  AdvanceClaim,
  AuditItem,
  EmployeeItem,
  LeaveRequest,
  PayrollRun,
  SERIES_14D,
  StockItem,
  WageRule,
  WorkSite,
  computeBreakdown,
} from "../data/v5Store";

interface HubPageProps {
  sites: WorkSite[];
  employees: EmployeeItem[];
  stock: StockItem[];
  wageRules: WageRule[];
  leaves: LeaveRequest[];
  advances: AdvanceClaim[];
  currentRun: PayrollRun;
  auditLog: AuditItem[];
  canCreateSite: boolean;
  canCrudEmployees: boolean;
  canViewInventory: boolean;
  canMoveInventory: boolean;
  canManageUsers: boolean;
  onCreateSite: () => void;
  onAddStaff: () => void;
  onPostStockMove: () => void;
  onInviteTeammate: () => void;
  onNavigateInventory: () => void;
  onQuickRestock: (sku: string, siteId: string) => void;
}

export const HubPage: React.FC<HubPageProps> = ({
  sites,
  employees,
  stock,
  wageRules,
  leaves,
  advances,
  currentRun,
  auditLog,
  canCreateSite,
  canCrudEmployees,
  canViewInventory,
  canMoveInventory,
  canManageUsers,
  onCreateSite,
  onAddStaff,
  onPostStockMove,
  onInviteTeammate,
  onNavigateInventory,
  onQuickRestock,
}) => {
  const { formatMoney } = useTheme();
  const [chartSeries, setChartSeries] = useState<"both" | "attendance" | "moves">("both");
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const presentCount = employees.filter((e) => e.statusToday === "PRESENT").length;
  const attendancePct = employees.length ? Math.round((presentCount / employees.length) * 100) : 0;
  const lowStockItems = stock.filter((s) => s.onHand <= s.reorderAt);
  const totalStockValue = stock.reduce((sum, s) => sum + s.onHand * s.unitCost, 0);
  const projectedPayroll = employees.reduce(
    (sum, emp) => sum + computeBreakdown(emp, currentRun, wageRules, formatMoney, leaves, advances).net,
    0
  );

  const siteName = (id: string) => sites.find((s) => s.id === id)?.name || id;

  const chartW = 720;
  const chartH = 225;
  const padL = 38;
  const padR = 32;
  const padT = 18;
  const padB = 28;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;
  const n = SERIES_14D.length;
  const stepX = n > 1 ? plotW / (n - 1) : plotW;

  const attPoints = SERIES_14D.map((d, i) => ({
    x: padL + i * stepX,
    y: padT + plotH - ((d.attendancePct - 75) / 25) * plotH,
    ...d,
  }));
  const moveBars = SERIES_14D.map((d, i) => {
    const h = (d.stockMoves / 90) * (plotH * 0.78);
    return { x: padL + i * stepX - 8, y: padT + plotH - h, h, ...d };
  });
  const attPath = attPoints.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  const attArea = `${attPath} L ${(padL + (n - 1) * stepX).toFixed(1)} ${(padT + plotH).toFixed(1)} L ${padL} ${(padT + plotH).toFixed(1)} Z`;

  const showAtt = chartSeries === "both" || chartSeries === "attendance";
  const showMoves = chartSeries === "both" || chartSeries === "moves";

  return (
    <div className="stack-6">
      {(canCreateSite || canCrudEmployees || canMoveInventory || canManageUsers) && (
        <section className="surface-panel p-4 row-between" aria-label="Quick actions" style={{ gap: 12 }}>
          <span className="kpi-label" style={{ margin: 0 }}>Quick actions</span>
          <div className="row-gap-2">
            {canCreateSite && (
              <button type="button" className="btn btn-secondary btn-sm glass-interactive" onClick={onCreateSite}>
                <Plus size={13} weight="bold" aria-hidden="true" /> Create site
              </button>
            )}
            {canCrudEmployees && (
              <button type="button" className="btn btn-secondary btn-sm glass-interactive" onClick={onAddStaff}>
                <Plus size={13} weight="bold" aria-hidden="true" /> Add staff
              </button>
            )}
            {canMoveInventory && (
              <button type="button" className="btn btn-secondary btn-sm glass-interactive" onClick={onPostStockMove}>
                <Plus size={13} weight="bold" aria-hidden="true" /> Issue / receive stock
              </button>
            )}
            {canManageUsers && (
              <button type="button" className="btn btn-secondary btn-sm glass-interactive" onClick={onInviteTeammate}>
                <Plus size={13} weight="bold" aria-hidden="true" /> Invite teammate
              </button>
            )}
          </div>
        </section>
      )}

      <section className="kpi-grid" aria-label="Key operational metrics">
        <div className="surface-card">
          <div className="kpi-head"><span className="kpi-label">Active sites</span><span className="kpi-icon-badge kpi-tone-teal"><Buildings size={16} weight="duotone" /></span></div>
          <div className="row-between" style={{ marginTop: 8 }}>
            <span className="kpi-value mono tabular">{sites.length}</span>
            <span className="status-pill status-ok">Geofenced</span>
          </div>
          <div className="kpi-foot">{employees.length} staff assigned</div>
        </div>

        <div className="surface-card">
          <div className="kpi-head"><span className="kpi-label">Present today</span><span className="kpi-icon-badge kpi-tone-emerald"><UserCheck size={16} weight="duotone" /></span></div>
          <div className="row-between" style={{ marginTop: 8 }}>
            <span className="kpi-value mono tabular">{presentCount}/{employees.length}</span>
            <span className="status-pill status-ok mono tabular">{attendancePct}%</span>
          </div>
          <div className="kpi-foot">{employees.length === 0 ? "No staff assigned yet" : `${presentCount} checked in today`}</div>
        </div>

        <div className="surface-card">
          <div className="kpi-head"><span className="kpi-label">Low-stock SKUs</span><span className="kpi-icon-badge kpi-tone-amber"><WarningCircle size={16} weight="duotone" /></span></div>
          <div className="row-between" style={{ marginTop: 8 }}>
            <span className="kpi-value mono tabular">{lowStockItems.length}</span>
            <span className={`status-pill ${lowStockItems.length > 0 ? "status-warn" : "status-ok"}`}>
              {lowStockItems.length > 0 ? "Reorder due" : "Healthy"}
            </span>
          </div>
          <div className="kpi-foot">{formatMoney(totalStockValue)} across {sites.length} sites</div>
        </div>

        <div className="surface-card">
          <div className="kpi-head"><span className="kpi-label">Estimated net pay</span><span className="kpi-icon-badge kpi-tone-indigo"><CurrencyInr size={16} weight="duotone" /></span></div>
          <div className="row-between" style={{ marginTop: 8 }}>
            <span className="kpi-value mono tabular">{formatMoney(projectedPayroll)}</span>
            <span className="status-pill status-neutral">{currentRun.status === "LOCKED" ? "Locked" : "Draft"}</span>
          </div>
          <div className="kpi-foot">{wageRules.filter((r) => r.active).length} active wage rules</div>
        </div>
      </section>

      <section className="grid-12">
        <div className="col-8 surface-panel p-5">
          <div className="row-between" style={{ marginBottom: 16 }}>
            <div>
              <h2 className="section-title">Attendance and site stock moves</h2>
              <p className="section-sub">14-day record for your active sites</p>
              <div className="chart-legend">
                {showAtt && (
                  <span className="legend-item">
                    <span className="legend-dot" style={{ background: "var(--accent)" }} />
                    Attendance % (left)
                  </span>
                )}
                {showMoves && (
                  <span className="legend-item">
                    <span className="legend-dot" style={{ background: "var(--tone-sky)", opacity: 0.65 }} />
                    Stock moves (right)
                  </span>
                )}
              </div>
            </div>
            <LiquidSegmentedControl
              layoutId="hub-chart-tabs"
              ariaLabel="Chart series filter"
              value={chartSeries}
              onChange={setChartSeries}
              options={[
                { value: "both", label: "Combined" },
                { value: "attendance", label: "Attendance %" },
                { value: "moves", label: "Stock moves" },
              ]}
            />
          </div>

          <div className="chart-box">
            {n === 0 ? (
              <p className="muted" style={{ fontSize: 13, padding: "48px 0", textAlign: "center" }}>
                No attendance or stock movement history recorded yet.
              </p>
            ) : (
              <>
                <svg viewBox={`0 0 ${chartW} ${chartH}`} style={{ width: "100%", height: "auto", display: "block", overflow: "visible" }} role="img" aria-label="14-day attendance and stock velocity chart">
                  {[75, 85, 95, 100].map((val) => {
                    const y = padT + plotH - ((val - 75) / 25) * plotH;
                    return (
                      <g key={val}>
                        <line x1={padL} y1={y} x2={chartW - padR} y2={y} stroke="var(--border-hairline)" strokeWidth="1" />
                        <text x={padL - 8} y={y + 4} textAnchor="end" fontSize="10.5" fontFamily="IBM Plex Mono, monospace" fill="var(--text-muted)">{val}%</text>
                      </g>
                    );
                  })}
                  {showMoves && [0, 45, 90].map((mv) => {
                    const y = padT + plotH - (mv / 90) * (plotH * 0.78);
                    return (
                      <text key={mv} x={chartW - padR + 8} y={y + 4} textAnchor="start" fontSize="10.5" fontFamily="IBM Plex Mono, monospace" fill="var(--text-muted)">{mv}</text>
                    );
                  })}
                  {showMoves && moveBars.map((b, idx) => (
                    <rect
                      key={b.day}
                      x={b.x}
                      y={b.y}
                      width={16}
                      height={b.h}
                      rx={3}
                      fill="var(--tone-sky)"
                      opacity={hoveredIdx === idx ? 0.56 : 0.24}
                      style={{ cursor: "pointer" }}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                    />
                  ))}
                  {showAtt && (
                    <>
                      <path d={attArea} fill="var(--accent)" opacity={0.14} />
                      <path d={attPath} fill="none" stroke="var(--accent)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
                      {attPoints.map((p, idx) => (
                        <circle
                          key={p.day}
                          cx={p.x}
                          cy={p.y}
                          r={3.5}
                          fill="var(--bg-card)"
                          stroke="var(--accent)"
                          strokeWidth="2"
                          style={{ cursor: "pointer" }}
                          onMouseEnter={() => setHoveredIdx(idx)}
                          onMouseLeave={() => setHoveredIdx(null)}
                        />
                      ))}
                    </>
                  )}
                  {attPoints.filter((_, i) => i % 2 === 0 || i === n - 1).map((p) => (
                    <text key={p.day} x={p.x} y={chartH - 6} textAnchor="middle" fontSize="10.5" fontFamily="IBM Plex Mono, monospace" fill="var(--text-muted)">{p.day}</text>
                  ))}
                </svg>
                {hoveredIdx !== null && SERIES_14D[hoveredIdx] && (
                  <div className="chart-tooltip mono tabular">
                    {SERIES_14D[hoveredIdx].day} · Attendance {SERIES_14D[hoveredIdx].attendancePct}% · {SERIES_14D[hoveredIdx].stockMoves} moves
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        <div className="col-4 stack-5">
          <div className="surface-panel p-5">
            <div className="row-between" style={{ marginBottom: 12 }}>
              <h2 className="section-title">Low stock</h2>
              {canViewInventory && (
                <button type="button" className="btn btn-ghost btn-sm" style={{ color: "var(--accent)" }} onClick={onNavigateInventory}>
                  View ledger
                </button>
              )}
            </div>
            {lowStockItems.length === 0 ? (
              <p className="muted" style={{ fontSize: 13 }}>All SKUs above reorder thresholds.</p>
            ) : (
              <ul className="divider-list">
                {lowStockItems.map((item) => (
                  <li key={`${item.sku}-${item.siteId}`} className="row-between" style={{ flexWrap: "nowrap" }}>
                    <div style={{ minWidth: 0 }}>
                      <div className="truncate" style={{ fontSize: 13.5, fontWeight: 500 }}>{item.name}</div>
                      <div className="mono tabular muted truncate" style={{ fontSize: 12 }}>{item.sku} · {siteName(item.siteId)}</div>
                    </div>
                    <div className="text-right" style={{ flexShrink: 0 }}>
                      <div className="mono tabular" style={{ fontSize: 13, fontWeight: 500, color: "var(--status-warn)" }}>{item.onHand} / {item.reorderAt}</div>
                      {canMoveInventory && (
                        <button type="button" className="btn-ghost" style={{ fontSize: 11.5, padding: 0, textDecoration: "underline", cursor: "pointer" }} onClick={() => onQuickRestock(item.sku, item.siteId)}>
                          Restock
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="surface-panel p-5">
            <h2 className="section-title" style={{ marginBottom: 12 }}>Recent actions</h2>
            <ul className="stack-3">
              {auditLog.slice(0, 4).map((entry, idx) => (
                <li key={idx} style={{ fontSize: 12.5, lineHeight: 1.4 }}>
                  <div className="row-between">
                    <span style={{ fontWeight: 500 }}>{entry.actor}</span>
                    <span className="mono tabular muted" style={{ fontSize: 11 }}>{entry.time}</span>
                  </div>
                  <div className="secondary" style={{ marginTop: 2 }}>{entry.action}</div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
};
