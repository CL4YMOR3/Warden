import { LiquidSegmentedControl } from "../components/LiquidSegmentedControl";
import React, { useState } from "react";
import { Check, Eye, PencilSimple, Plus, UploadSimple as Upload } from "@phosphor-icons/react";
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
  onRenameRole: (roleId: string, nextName: string) => void | Promise<void>;
  onPreviewRole: (roleId: string) => void;
  onOpenRoleModal: () => void;
  onSaveBranding: () => void | Promise<void>;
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
  onRenameRole,
  onPreviewRole,
  onOpenRoleModal,
  onSaveBranding,
  onToast,
}) => {
  const { branding, setBranding } = useTheme();
  const [tab, setTab] = useState<"rbac" | "branding">("rbac");
  const [editingRoleId, setEditingRoleId] = useState<string | null>(null);
  const [draftRoleName, setDraftRoleName] = useState("");
  const [savingBranding, setSavingBranding] = useState(false);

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

  const isProtectedSuperAdmin = (role: RoleDef) =>
    role.id === "role-super-admin" ||
    role.name.toLowerCase().replace(/\s+/g, "") === "superadmin";

  return (
    <div className="stack-5">
      <section className="hub-hero row-between" aria-label="Studio overview" style={{ gap: 16 }}>
        <div>
          <div className="hub-hero-eyebrow">Workspace Studio</div>
          <h2 className="hub-hero-title">
            {branding.org_name || "Organization"} configuration
          </h2>
          <p className="hub-hero-meta">
            {roles.length} role definitions · {sites.length} active {sites.length === 1 ? "site" : "sites"} · Surface: {branding.glass_preset}
          </p>
        </div>
        {tab === "rbac" && canManageRbac && (
          <button type="button" className="btn btn-primary glass-interactive" onClick={onOpenRoleModal}>
            <Plus size={14} /> New custom role
          </button>
        )}
      </section>

      <div className="row-between">
        <LiquidSegmentedControl
          layoutId="studio-section-tabs"
          ariaLabel="Client Studio sections"
          value={tab}
          onChange={setTab}
          options={[
            { value: "rbac", label: "Roles & site scope" },
            { value: "branding", label: "Organization & appearance" },
          ]}
        />
      </div>

      {tab === "rbac" ? (
        <section className="grid-2" aria-label="Role definitions">
          {roles.map((role) => {
            const isCurrent = role.id === activeRoleId;
            const isSuperAdmin = isProtectedSuperAdmin(role);
            const isEditing = editingRoleId === role.id;
            return (
              <article key={role.id} className="surface-panel p-5 stack-4">
                <div className="row-between" style={{ alignItems: "flex-start" }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    {isEditing ? (
                      <div className="row-gap-2">
                        <input
                          className="field-input"
                          aria-label="Role name"
                          value={draftRoleName}
                          onChange={(e) => setDraftRoleName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                              if (draftRoleName.trim().length >= 2) {
                                void onRenameRole(role.id, draftRoleName.trim());
                                setEditingRoleId(null);
                              }
                            } else if (e.key === "Escape") {
                              setEditingRoleId(null);
                            }
                          }}
                          style={{ padding: "5px 10px", fontSize: 13.5 }}
                        />
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={draftRoleName.trim().length < 2}
                          onClick={() => {
                            void onRenameRole(role.id, draftRoleName.trim());
                            setEditingRoleId(null);
                          }}
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => setEditingRoleId(null)}
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <div className="row-gap-2">
                        <h2 className="section-title">{role.name}</h2>
                        {canManageRbac && !isSuperAdmin && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            style={{ padding: "2px 6px", fontSize: 12 }}
                            onClick={() => {
                              setEditingRoleId(role.id);
                              setDraftRoleName(role.name);
                            }}
                            title="Edit role name"
                          >
                            <PencilSimple size={13} weight="duotone" aria-hidden="true" /> Edit name
                          </button>
                        )}
                        {isSuperAdmin && (
                          <span className="status-pill status-ok">Protected</span>
                        )}
                      </div>
                    )}
                    <p className="section-sub">
                      {role.scopeMode === "ALL"
                        ? "Access to all sites"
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
                    {canManageRbac && !isSuperAdmin && (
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
                          disabled={!canManageRbac || isSuperAdmin}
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
        <section className="surface-panel p-5 stack-5" style={{ maxWidth: 680 }}>
          <div>
            <h2 className="section-title">Organization &amp; appearance</h2>
            <p className="section-sub">
              Update company identity, currency, accent color, and surface appearance
            </p>
          </div>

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
              <span className="field-label">Company logo</span>
              <div className="row-gap-3">
                <img
                  src={branding.logo_data_url || "/warden-logo.png"}
                  alt={branding.org_name || "Warden"}
                  className="auth-logo-img"
                  style={{ width: 34, height: 34 }}
                />
                <label className="btn btn-secondary btn-sm glass-interactive" style={{ cursor: "pointer" }}>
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
                    Reset
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="grid-3">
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
            <div>
              <label className="field-label" htmlFor="mode-select">
                Theme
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
              <label className="field-label" htmlFor="surface-select">
                Surface style
              </label>
              <select
                id="surface-select"
                className="field-input"
                disabled={!canEditBranding}
                value={branding.glass_preset === "matte" ? "crisp" : branding.glass_preset}
                onChange={(e) =>
                  setBranding((p) => ({
                    ...p,
                    glass_preset: e.target.value as ClientBranding["glass_preset"],
                  }))
                }
              >
                <option value="liquid-glass">Liquid glass</option>
                <option value="crisp">Crisp</option>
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

          {canEditBranding && (
            <div className="row-between" style={{ paddingTop: 8, borderTop: "1px solid var(--border-subtle)" }}>
              <span className="muted" style={{ fontSize: 12.5 }}>
                Changes apply immediately and save to your organization workspace
              </span>
              <button
                type="button"
                className="btn btn-primary glass-interactive"
                disabled={savingBranding}
                onClick={async () => {
                  setSavingBranding(true);
                  try {
                    await onSaveBranding();
                  } finally {
                    setSavingBranding(false);
                  }
                }}
              >
                {savingBranding ? "Saving..." : "Save changes"}
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
};
