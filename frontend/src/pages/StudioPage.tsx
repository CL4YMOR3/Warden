import { LiquidSegmentedControl } from "../components/LiquidSegmentedControl";
import React, { useState } from "react";
import { Check, Eye, Leaf, Plus, UploadSimple as Upload } from "@phosphor-icons/react";
import { ClientBranding, useTheme } from "../context/ThemeContext";
import { ALL_PERMISSIONS, PermissionId, RoleDef, WorkSite } from "../data/v5Store";

interface StudioPageProps {
  roles: RoleDef[];
  activeRoleId: string;
  sites: WorkSite[];
  canManageRbac: boolean;
  canEditBranding: boolean;
  onToggleScopeMode: (roleId: string) => void;
  onToggleSiteAssignment: (roleId: string, siteId: string) => void;
  onTogglePermission: (roleId: string, perm: PermissionId) => void;
  onPreviewRole: (roleId: string) => void;
  onOpenRoleModal: () => void;
  onToast: (msg: string) => void;
}

const ACCENT_SWATCHES = ["#0f766e", "#0284c7", "#4f46e5", "#7c3aed", "#db2777", "#e11d48", "#d97706", "#059669"];

export const StudioPage: React.FC<StudioPageProps> = ({
  roles,
  activeRoleId,
  sites,
  canManageRbac,
  canEditBranding,
  onToggleScopeMode,
  onToggleSiteAssignment,
  onTogglePermission,
  onPreviewRole,
  onOpenRoleModal,
  onToast,
}) => {
  const { branding, setBranding } = useTheme();
  const [tab, setTab] = useState<"rbac" | "branding">("rbac");

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setBranding((prev) => ({ ...prev, logo_data_url: reader.result as string }));
        onToast("Organization logo updated");
      }
    };
    reader.readAsDataURL(file);
  };

  const applyTeaEstatePreset = () => {
    setBranding((prev) => ({
      ...prev,
      org_name: "James Warren Tea Estates",
      accent_hex: "#0f766e",
      terminology: {
        warehouse: "Garden",
        warehouses: "Gardens",
        department: "Division",
        employee: "Worker",
        employees: "Workers",
      },
    }));
    onToast("Applied Tea Estate terminology preset");
  };

  return (
    <div className="stack-5">
      <div className="row-between">
        <LiquidSegmentedControl
          layoutId="studio-section-tabs"
          ariaLabel="Client Studio sections"
          value={tab}
          onChange={setTab}
          options={[
            { value: "rbac", label: "Roles & site scope" },
            { value: "branding", label: "Org branding & Liquid Glass" },
          ]}
        />

        {tab === "rbac" && canManageRbac && (
          <button type="button" className="btn btn-primary" onClick={onOpenRoleModal}>
            <Plus size={14} /> New custom role
          </button>
        )}
        {tab === "branding" && canEditBranding && (
          <button
            type="button"
            className="btn btn-secondary"
            onClick={applyTeaEstatePreset}
          >
            <Leaf size={15} weight="duotone" /> Tea estate preset
          </button>
        )}
      </div>

      {tab === "rbac" ? (
        <section className="grid-2" aria-label="Role definitions">
          {roles.map((role) => {
            const isCurrent = role.id === activeRoleId;
            return (
              <article key={role.id} className="surface-panel p-5 stack-4">
                <div className="row-between">
                  <div>
                    <h2 className="section-title">{role.name}</h2>
                    <p className="section-sub">
                      {role.scopeMode === "ALL"
                        ? "Access to all work sites"
                        : `Scoped to ${role.assignedSites.length} site(s)`}
                    </p>
                  </div>
                  <button
                    type="button"
                    className={`btn btn-sm ${isCurrent ? "btn-primary" : "btn-secondary"}`}
                    onClick={() => onPreviewRole(role.id)}
                  >
                    <Eye size={13} /> {isCurrent ? "Active session" : "Preview role"}
                  </button>
                </div>

                <div>
                  <div className="row-between" style={{ marginBottom: 8 }}>
                    <span className="field-label" style={{ margin: 0 }}>
                      Site scope
                    </span>
                    {canManageRbac && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => onToggleScopeMode(role.id)}
                      >
                        Switch to {role.scopeMode === "ALL" ? "Assigned only" : "All sites"}
                      </button>
                    )}
                  </div>
                  {role.scopeMode === "ALL" ? (
                    <span className="status-pill status-ok">All sites ({sites.length})</span>
                  ) : (
                    <div className="row-gap-2">
                      {sites.map((s) => {
                        const assigned = role.assignedSites.includes(s.id);
                        return (
                          <button
                            key={s.id}
                            type="button"
                            disabled={!canManageRbac}
                            className={`perm-chip ${assigned ? "on" : ""}`}
                            onClick={() => onToggleSiteAssignment(role.id, s.id)}
                          >
                            {assigned && <Check size={11} style={{ marginRight: 4 }} />}
                            {s.name}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div>
                  <span className="field-label">Permissions ({role.permissions.length})</span>
                  <div className="row-gap-2">
                    {ALL_PERMISSIONS.map((perm) => {
                      const has = role.permissions.includes(perm.id);
                      return (
                        <button
                          key={perm.id}
                          type="button"
                          disabled={!canManageRbac}
                          className={`perm-chip ${has ? "on" : ""}`}
                          onClick={() => onTogglePermission(role.id, perm.id)}
                        >
                          {perm.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      ) : (
        <section className="grid-12">
          <div className="surface-panel p-5 col-7 stack-4">
            <h2 className="section-title">Organization identity &amp; surface</h2>

            <div className="grid-2">
              <div>
                <label className="field-label" htmlFor="org-name-input">
                  Organization name
                </label>
                <input
                  id="org-name-input"
                  className="field-input"
                  disabled={!canEditBranding}
                  value={branding.org_name}
                  onChange={(e) =>
                    setBranding((p) => ({ ...p, org_name: e.target.value }))
                  }
                />
              </div>
              <div>
                <label className="field-label" htmlFor="app-title-input">
                  Workspace title
                </label>
                <input
                  id="app-title-input"
                  className="field-input"
                  disabled={!canEditBranding}
                  value={branding.app_title}
                  onChange={(e) =>
                    setBranding((p) => ({ ...p, app_title: e.target.value }))
                  }
                />
              </div>
            </div>

            <div>
              <span className="field-label">Organization logo</span>
              <div className="row-gap-3">
                <label className="btn btn-secondary btn-sm" style={{ cursor: "pointer" }}>
                  <Upload size={13} /> Upload logo
                  <input
                    type="file"
                    accept="image/*"
                    style={{ display: "none" }}
                    disabled={!canEditBranding}
                    onChange={handleLogoUpload}
                  />
                </label>
                {branding.logo_data_url && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    disabled={!canEditBranding}
                    onClick={() => setBranding((p) => ({ ...p, logo_data_url: "" }))}
                  >
                    Remove logo
                  </button>
                )}
              </div>
            </div>

            <div className="grid-3">
              <div>
                <label className="field-label" htmlFor="surface-select">
                  Surface material
                </label>
                <select
                  id="surface-select"
                  className="field-input"
                  disabled={!canEditBranding}
                  value={branding.glass_preset}
                  onChange={(e) =>
                    setBranding((p) => ({
                      ...p,
                      glass_preset: e.target.value as ClientBranding["glass_preset"],
                    }))
                  }
                >
                  <option value="liquid-glass">Liquid glass</option>
                  <option value="crisp">Crisp solid</option>
                  <option value="matte">Matte</option>
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="mode-select">
                  Color scheme
                </label>
                <select
                  id="mode-select"
                  className="field-input"
                  disabled={!canEditBranding}
                  value={branding.default_mode}
                  onChange={(e) =>
                    setBranding((p) => ({
                      ...p,
                      default_mode: e.target.value as ClientBranding["default_mode"],
                    }))
                  }
                >
                  <option value="light">Light</option>
                  <option value="system">System</option>
                  <option value="dark">Dark</option>
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="currency-select">
                  Currency
                </label>
                <select
                  id="currency-select"
                  className="field-input"
                  disabled={!canEditBranding}
                  value={branding.currency_code}
                  onChange={(e) => {
                    const code = e.target.value as ClientBranding["currency_code"];
                    const sym = code === "INR" ? "₹" : code === "GBP" ? "£" : "$";
                    setBranding((p) => ({
                      ...p,
                      currency_code: code,
                      currency_symbol: sym,
                    }));
                  }}
                >
                  <option value="INR">INR (₹)</option>
                  <option value="USD">USD ($)</option>
                  <option value="GBP">GBP (£)</option>
                </select>
              </div>
            </div>

            <div>
              <span className="field-label">Accent color</span>
              <div className="row-gap-2">
                {ACCENT_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    disabled={!canEditBranding}
                    aria-label={`Accent ${hex}`}
                    onClick={() => setBranding((p) => ({ ...p, accent_hex: hex }))}
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: 999,
                      background: hex,
                      border:
                        branding.accent_hex === hex
                          ? "2px solid var(--text-primary)"
                          : "1px solid var(--border-strong)",
                      cursor: "pointer",
                    }}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="surface-panel p-5 col-5 stack-4">
            <h2 className="section-title">Domain terminology</h2>
            <p className="section-sub">
              Rename core entities across navigation, tables, and reports.
            </p>
            {(["warehouse", "warehouses", "department", "employee", "employees"] as const).map(
              (key) => (
                <div key={key}>
                  <label className="field-label" htmlFor={`term-${key}`}>
                    {key}
                  </label>
                  <input
                    id={`term-${key}`}
                    className="field-input"
                    disabled={!canEditBranding}
                    value={branding.terminology[key] || ""}
                    onChange={(e) =>
                      setBranding((p) => ({
                        ...p,
                        terminology: { ...p.terminology, [key]: e.target.value },
                      }))
                    }
                  />
                </div>
              )
            )}
          </div>
        </section>
      )}
    </div>
  );
};
