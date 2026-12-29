import React, { useState } from "react";
import { ArrowCounterClockwise, PencilSimple, Plus, Scales } from "@phosphor-icons/react";
import { useTheme } from "../context/ThemeContext";
import { LiquidSegmentedControl } from "../components/LiquidSegmentedControl";
import { ItemMaster, LedgerEntry, StockItem, WorkSite } from "../data/v5Store";

interface InventoryPageProps {
  sites: WorkSite[];
  items: ItemMaster[];
  stock: StockItem[];
  ledger: LedgerEntry[];
  searchQuery: string;
  canMove: boolean;
  onOpenMoveModal: (sku: string, siteId: string) => void;
  onOpenReconcileModal: (sku: string, siteId: string) => void;
  onOpenItemModal: (sku: string | null) => void;
  onToggleItemActive: (sku: string) => void;
  onReverseLedger: (entryId: string) => void;
}

export const InventoryPage: React.FC<InventoryPageProps> = ({
  sites,
  items,
  stock,
  ledger,
  searchQuery,
  canMove,
  onOpenMoveModal,
  onOpenReconcileModal,
  onOpenItemModal,
  onToggleItemActive,
  onReverseLedger,
}) => {
  const { formatMoney } = useTheme();
  const [tab, setTab] = useState<"stock" | "ledger" | "items">("stock");
  const [siteFilter, setSiteFilter] = useState("ALL");
  const [lowOnly, setLowOnly] = useState(false);
  const [sort, setSort] = useState<{ key: keyof StockItem; dir: "asc" | "desc" }>({ key: "sku", dir: "asc" });

  const siteName = (id: string) => sites.find((s) => s.id === id)?.name || id;
  const q = searchQuery.toLowerCase();

  let rows = stock.filter((item) => {
    if (siteFilter !== "ALL" && item.siteId !== siteFilter) return false;
    if (lowOnly && item.onHand > item.reorderAt) return false;
    if (
      q &&
      !item.sku.toLowerCase().includes(q) &&
      !item.name.toLowerCase().includes(q) &&
      !item.binLocation.toLowerCase().includes(q) &&
      !siteName(item.siteId).toLowerCase().includes(q)
    ) {
      return false;
    }
    return true;
  });

  rows = [...rows].sort((a, b) => {
    const av = a[sort.key];
    const bv = b[sort.key];
    const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
    return sort.dir === "asc" ? cmp : -cmp;
  });

  const filteredItems = items.filter(
    (it) =>
      !q ||
      it.sku.toLowerCase().includes(q) ||
      it.name.toLowerCase().includes(q) ||
      it.group.toLowerCase().includes(q) ||
      it.barcode.toLowerCase().includes(q)
  );

  const toggleSort = (col: keyof StockItem) => {
    setSort((prev) => (prev.key === col ? { key: col, dir: prev.dir === "asc" ? "desc" : "asc" } : { key: col, dir: "asc" }));
  };
  const sortAttr = (col: keyof StockItem) => (sort.key === col ? (sort.dir === "asc" ? "ascending" : "descending") : "none");

  const purposeTone = (purpose: LedgerEntry["purpose"]) => {
    if (purpose === "RECEIPT" || purpose === "RETURN") return "status-ok";
    if (purpose === "SITE_USE") return "status-warn";
    if (purpose === "REVERSAL") return "status-err";
    return "status-neutral";
  };

  return (
    <div className="stack-5">
      <section className="hub-hero row-between" aria-label="Inventory overview" style={{ gap: 16 }}>
        <div>
          <div className="hub-hero-eyebrow">Material Ledger</div>
          <h2 className="hub-hero-title">
            {items.length} catalog {items.length === 1 ? "SKU" : "SKUs"} across {sites.length} {sites.length === 1 ? "site" : "sites"}
          </h2>
          <p className="hub-hero-meta">
            {stock.length} active balance {stock.length === 1 ? "row" : "rows"} · {stock.filter((s) => s.onHand <= s.reorderAt).length} at or below reorder level · {ledger.length} ledger {ledger.length === 1 ? "move" : "moves"}
          </p>
        </div>
        {tab === "items" && canMove && (
          <button type="button" className="btn btn-primary glass-interactive" onClick={() => onOpenItemModal(null)}>
            <Plus size={15} weight="bold" /> New SKU
          </button>
        )}
      </section>

      <div className="row-between">
        <LiquidSegmentedControl
          layoutId="inventory-view-tabs"
          ariaLabel="Site stock sections"
          value={tab}
          onChange={setTab}
          options={[
            { value: "stock", label: "Site balances" },
            { value: "ledger", label: `Usage & move log (${ledger.length})` },
            { value: "items", label: `Item master (${items.length})` },
          ]}
        />

        {tab === "stock" && (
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
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <label
              className="row-gap-2"
              style={{
                fontSize: 12.5,
                cursor: "pointer",
                padding: "6px 12px",
                borderRadius: 999,
                background: "var(--glass-l2-bg)",
                border: "1px solid var(--border-strong)",
              }}
            >
              <input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} />
              <span>Low stock only</span>
            </label>
          </div>
        )}
      </div>

      {tab === "stock" && (
        <div className="surface-panel" style={{ overflow: "hidden" }}>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th aria-sort={sortAttr("sku")}><button type="button" onClick={() => toggleSort("sku")}>SKU</button></th>
                  <th aria-sort={sortAttr("name")}><button type="button" onClick={() => toggleSort("name")}>Item &amp; batch</button></th>
                  <th>Site &amp; bin</th>
                  <th aria-sort={sortAttr("onHand")}><button type="button" onClick={() => toggleSort("onHand")}>On hand</button></th>
                  <th>Reorder level</th>
                  <th aria-sort={sortAttr("unitCost")}><button type="button" onClick={() => toggleSort("unitCost")}>Unit cost</button></th>
                  {canMove && <th className="text-right">Action</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((item) => {
                  const isLow = item.onHand <= item.reorderAt;
                  const pct = Math.min(100, Math.round((item.onHand / Math.max(1, item.reorderAt * 2)) * 100));
                  return (
                    <tr key={`${item.sku}-${item.siteId}`}>
                      <td className="mono tabular" style={{ fontWeight: 500 }}>{item.sku}</td>
                      <td>
                        <div style={{ fontWeight: 500 }}>{item.name}</div>
                        <div className="mono muted" style={{ fontSize: 11.5, marginTop: 2 }}>
                          Batch {item.batchNo}{item.expiryDate ? ` · Exp ${item.expiryDate}` : ""}
                        </div>
                      </td>
                      <td>
                        <div className="secondary">{siteName(item.siteId)}</div>
                        <div className="mono muted" style={{ fontSize: 11.5, marginTop: 2 }}>{item.binLocation}</div>
                      </td>
                      <td>
                        <div className="row-gap-2">
                          <span className="mono tabular" style={{ fontWeight: 500 }}>{item.onHand} {item.unit}</span>
                          {isLow && <span className="status-pill status-warn">Low</span>}
                        </div>
                      </td>
                      <td>
                        <div className="bar-track"><div className="bar-fill" style={{ width: `${pct}%`, background: isLow ? "var(--status-warn)" : "var(--accent)" }} /></div>
                        <div className="mono tabular muted" style={{ fontSize: 11, marginTop: 4 }}>Min {item.reorderAt} {item.unit}</div>
                      </td>
                      <td className="mono tabular">{formatMoney(item.unitCost)}</td>
                      {canMove && (
                        <td className="text-right">
                          <div className="row-gap-2" style={{ justifyContent: "flex-end" }}>
                            <button type="button" className="btn btn-secondary btn-sm glass-interactive" onClick={() => onOpenMoveModal(item.sku, item.siteId)}>
                              Issue / Move
                            </button>
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => onOpenReconcileModal(item.sku, item.siteId)} title="Physical count check">
                              <Scales size={14} /> Count
                            </button>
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
      )}

      {tab === "ledger" && (
        <div className="surface-panel" style={{ overflow: "hidden" }}>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Entry ID</th>
                  <th>Timestamp</th>
                  <th>Purpose</th>
                  <th>SKU</th>
                  <th>Site</th>
                  <th>Change</th>
                  <th>Balance</th>
                  <th>Note</th>
                  {canMove && <th className="text-right">Action</th>}
                </tr>
              </thead>
              <tbody>
                {ledger.map((entry) => (
                  <tr key={entry.id} style={{ opacity: entry.reversed ? 0.58 : 1 }}>
                    <td className="mono tabular muted">{entry.id}</td>
                    <td className="mono tabular" style={{ fontSize: 12.5 }}>{entry.time}</td>
                    <td><span className={`status-pill ${purposeTone(entry.purpose)}`}>{entry.purpose.replace("_", " ")}</span></td>
                    <td className="mono tabular" style={{ fontWeight: 500 }}>{entry.sku}</td>
                    <td className="secondary">{siteName(entry.siteId)}</td>
                    <td className="mono tabular" style={{ fontWeight: 500, color: entry.delta >= 0 ? "var(--status-ok)" : "var(--status-err)" }}>
                      {entry.delta >= 0 ? "+" : ""}{entry.delta}
                    </td>
                    <td className="mono tabular">{entry.balance}</td>
                    <td className="secondary">{entry.note}</td>
                    {canMove && (
                      <td className="text-right">
                        {!entry.reversed && entry.purpose !== "REVERSAL" ? (
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onReverseLedger(entry.id)}>
                            <ArrowCounterClockwise size={13} /> Reverse
                          </button>
                        ) : (
                          <span className="muted" style={{ fontSize: 11.5 }}>{entry.reversed ? "Reversed" : "—"}</span>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "items" && (
        <div className="surface-panel" style={{ overflow: "hidden" }}>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>SKU</th>
                  <th>Item name</th>
                  <th>Group</th>
                  <th>Unit conversion</th>
                  <th>Barcode</th>
                  <th>Default cost</th>
                  <th>Status</th>
                  {canMove && <th className="text-right">Action</th>}
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((it) => (
                  <tr key={it.sku} style={{ opacity: it.active ? 1 : 0.58 }}>
                    <td className="mono tabular" style={{ fontWeight: 500 }}>{it.sku}</td>
                    <td style={{ fontWeight: 500 }}>{it.name}</td>
                    <td><span className="status-pill status-neutral">{it.group}</span></td>
                    <td className="mono tabular" style={{ fontSize: 12.5 }}>1 {it.packUnit} = {it.packFactor} {it.baseUnit}</td>
                    <td className="mono tabular muted">{it.barcode}</td>
                    <td className="mono tabular">{formatMoney(it.unitCost)}</td>
                    <td>
                      <span className={`status-pill ${it.active ? "status-ok" : "status-err"}`}>
                        {it.active ? "Active" : "Disabled"}
                      </span>
                    </td>
                    {canMove && (
                      <td className="text-right">
                        <div className="row-gap-2" style={{ justifyContent: "flex-end" }}>
                          <button type="button" className="btn btn-secondary btn-sm glass-interactive" onClick={() => onOpenItemModal(it.sku)}>
                            <PencilSimple size={13} /> Edit
                          </button>
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => onToggleItemActive(it.sku)}>
                            {it.active ? "Disable" : "Enable"}
                          </button>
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
    </div>
  );
};
