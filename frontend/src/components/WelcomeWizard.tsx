import React, { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeft,
  ArrowRight,
  Buildings,
  Check,
  CheckCircle,
  Compass,
  Copy,
  Factory,
  PaintBrushBroad,
  Plant,
  UserPlus,
  X,
} from "@phosphor-icons/react";
import { wardenApi } from "../api/client";
import type { LiveAuthUser } from "./AuthGate";
import { SiteLocationPicker } from "./SiteLocationPicker";

export interface IndustryPreset {
  id: string;
  label: string;
  desc: string;
  accent: string;
  terminology: Record<string, string>;
}

const INDUSTRY_PRESETS: IndustryPreset[] = [
  {
    id: "contractor",
    label: "Multi-site contractor",
    desc: "Sites, crews, and site stock",
    accent: "#0f766e",
    terminology: { warehouse: "Site", warehouses: "Sites", department: "Trade", employee: "Worker", employees: "Workers" },
  },
  {
    id: "railway",
    label: "Railway / industrial",
    desc: "Yards, welders, and heavy stock",
    accent: "#1d4ed8",
    terminology: { warehouse: "Yard", warehouses: "Yards", department: "Crew", employee: "Technician", employees: "Crew" },
  },
  {
    id: "interiors",
    label: "Interior design",
    desc: "Projects, rooms, and materials",
    accent: "#7c3aed",
    terminology: { warehouse: "Project", warehouses: "Projects", department: "Team", employee: "Artisan", employees: "Team" },
  },
  {
    id: "tea",
    label: "Tea estate",
    desc: "Gardens, divisions, and leaf stock",
    accent: "#047857",
    terminology: { warehouse: "Garden", warehouses: "Gardens", department: "Division", employee: "Worker", employees: "Workers" },
  },
];

const ROLE_ACTIONS: Record<string, string[]> = {
  SiteSupervisor: ["Mark daily on-site attendance with GPS", "Issue materials for site use", "Submit worker leave and expense claims"],
  Storekeeper: ["Receive stock deliveries into item master", "Record site issues and inter-site transfers", "Reconcile physical bin counts"],
  Executive: ["Monitor multi-site attendance and stock KPIs", "Review wage runs and low-stock alerts", "Inspect audit history across teams"],
};

interface WelcomeWizardProps {
  user: LiveAuthUser;
  apiConnected: boolean;
  onApplyOrgProfile: (opts: { orgName: string; accent: string; terminology: Record<string, string> }) => void;
  onSiteCreated: (site: { id: string; code?: string; warehouseId?: string; name: string; lat: number; lng: number; radiusM: number }) => void;
  onInviteCreated: (invite: { id: string; token: string; url: string; email: string; team: string }) => void;
  onComplete: (startTour: boolean) => void;
}

export const WelcomeWizard: React.FC<WelcomeWizardProps> = ({
  user,
  apiConnected,
  onApplyOrgProfile,
  onSiteCreated,
  onInviteCreated,
  onComplete,
}) => {
  const firstName = user.full_name.split(" ")[0] || "there";
  const isSuper = user.is_superuser || user.roles.includes("SuperAdmin");
  const primaryRole = user.roles[0] || "SiteSupervisor";

  const [step, setStep] = useState(0);
  const [orgName, setOrgName] = useState(user.org_name || "Warden Operations");
  const [presetId, setPresetId] = useState("contractor");
  const [siteName, setSiteName] = useState("");
  const [lat, setLat] = useState("23.8143");
  const [lng, setLng] = useState("86.4412");
  const [radiusM, setRadiusM] = useState("200");
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"SiteSupervisor" | "Storekeeper">("SiteSupervisor");
  const [inviteTeam, setInviteTeam] = useState("Operations");
  const [createdInviteUrl, setCreatedInviteUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const activePreset = INDUSTRY_PRESETS.find((p) => p.id === presetId) || INDUSTRY_PRESETS[0];

  const renderPresetIcon = (id: string) => {
    if (id === "railway") return <Factory size={18} weight="duotone" aria-hidden="true" />;
    if (id === "interiors") return <PaintBrushBroad size={18} weight="duotone" aria-hidden="true" />;
    if (id === "tea") return <Plant size={18} weight="duotone" aria-hidden="true" />;
    return <Buildings size={18} weight="duotone" aria-hidden="true" />;
  };

  const handleSaveOrg = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const trimmed = orgName.trim() || "Warden Operations";
    onApplyOrgProfile({ orgName: trimmed, accent: activePreset.accent, terminology: activePreset.terminology });
    if (apiConnected) {
      await wardenApi
        .updateBranding({
          org_name: trimmed,
          accent_hex: activePreset.accent,
          terminology: activePreset.terminology,
        })
        .catch(() => undefined);
    }
    setStep(1);
  };

  const handleCreateSite = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!siteName.trim()) {
      setStep(2);
      return;
    }
    setBusy(true);
    try {
      const cleanName = siteName.trim();
      const numLat = Number(lat) || 23.8143;
      const numLng = Number(lng) || 86.4412;
      const numRad = Number(radiusM) || 200;
      const code = `SITE-${cleanName.replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase() || "ONE"}-${Math.floor(10 + Math.random() * 89)}`;
      let id = code;
      let warehouseId: string | undefined;
      if (apiConnected) {
        const res = await wardenApi.createSite({
          name: cleanName,
          code,
          latitude: numLat,
          longitude: numLng,
          radius_meters: numRad,
        });
        id = String(res.id);
        const wh = await wardenApi.createWarehouse({ code, name: cleanName, site_id: id }).catch(() => null);
        if (wh?.id) warehouseId = String(wh.id);
      }
      onSiteCreated({ id, code, warehouseId, name: cleanName, lat: numLat, lng: numLng, radiusM: numRad });
      setStep(2);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save site");
    } finally {
      setBusy(false);
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!inviteEmail.trim()) {
      setStep(3);
      return;
    }
    setBusy(true);
    try {
      const origin = typeof window !== "undefined" ? window.location.origin : "https://warden007.vercel.app";
      let id = `INV-${Math.floor(100 + Math.random() * 899)}`;
      let token = `wd-${Math.random().toString(36).slice(2, 10)}`;
      if (apiConnected) {
        const res = await wardenApi.createInvite({
          email: inviteEmail.trim(),
          role_name: inviteRole,
          team_name: inviteTeam.trim() || "Operations",
          expires_in_days: 7,
        });
        id = String(res.id);
        token = res.token || token;
      }
      const url = `${origin}/invite/${token}`;
      setCreatedInviteUrl(url);
      onInviteCreated({ id, token, url, email: inviteEmail.trim(), team: inviteTeam.trim() || "Operations" });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create invite link");
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = () => {
    if (!createdInviteUrl) return;
    navigator.clipboard?.writeText(createdInviteUrl).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="fre-backdrop" role="dialog" aria-modal="true" aria-label="Welcome to Warden">
      <motion.div
        className="fre-card"
        initial={{ opacity: 0, y: 18, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 12, scale: 0.97 }}
        transition={{ type: "spring", stiffness: 380, damping: 32 }}
      >
        <div className="row-between" style={{ marginBottom: 16 }}>
          <div className="row-gap-3">
            <img src="/warden-logo.png" alt="Warden logo" className="auth-logo-img" />
            <div>
              <div className="kpi-label">First-run setup</div>
              <div className="section-title">{isSuper ? `Welcome, ${firstName}` : `Welcome to ${user.org_name}`}</div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            aria-label="Skip setup wizard"
            onClick={() => onComplete(false)}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        {!isSuper ? (
          <div className="stack-4">
            <p className="secondary">
              You joined <strong>{user.org_name}</strong> as <strong>{primaryRole}</strong> in <strong>{user.team_name || "Operations"}</strong>. Here is what you can do right away:
            </p>
            <ul className="fre-action-list">
              {(ROLE_ACTIONS[primaryRole] || ROLE_ACTIONS.SiteSupervisor).map((item) => (
                <li key={item} className="fre-action-item">
                  <CheckCircle size={18} weight="duotone" style={{ color: "var(--accent)", flexShrink: 0 }} aria-hidden="true" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
            <div className="row-between" style={{ marginTop: 8 }}>
              <button type="button" className="btn btn-secondary glass-interactive" onClick={() => onComplete(true)}>
                <Compass size={15} weight="duotone" aria-hidden="true" /> Take 30-second tour
              </button>
              <button type="button" className="btn btn-primary glass-interactive" onClick={() => onComplete(false)}>
                Open workspace <ArrowRight size={15} weight="bold" aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="fre-steps" aria-label="Setup progress">
              {["Organization", "First site", "Invite team", "Ready"].map((label, idx) => (
                <div key={label} className={`fre-step-dot ${idx === step ? "active" : idx < step ? "done" : ""}`}>
                  <span className="fre-dot-circle">{idx < step ? <Check size={11} weight="bold" aria-hidden="true" /> : idx + 1}</span>
                  <span className="fre-dot-label">{label}</span>
                </div>
              ))}
            </div>

            <AnimatePresence mode="wait">
              {step === 0 && (
                <motion.form
                  key="step-0"
                  onSubmit={handleSaveOrg}
                  className="stack-4"
                  initial={{ opacity: 0, x: 16 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -16 }}
                  transition={{ duration: 0.2 }}
                >
                  <p className="secondary" style={{ fontSize: 13.5 }}>
                    Let's tailor Warden for your organization in under a minute.
                  </p>
                  <div>
                    <label className="field-label" htmlFor="fre-org-name">
                      Organization name
                    </label>
                    <input
                      id="fre-org-name"
                      className="field-input"
                      required
                      value={orgName}
                      onChange={(e) => setOrgName(e.target.value)}
                      placeholder="Your company name"
                    />
                  </div>
                  <div>
                    <div className="field-label">Pick your workflow preset</div>
                    <div className="fre-preset-grid">
                      {INDUSTRY_PRESETS.map((p) => (
                        <button
                          key={p.id}
                          type="button"
                          className={`fre-preset-btn ${presetId === p.id ? "selected" : ""}`}
                          onClick={() => setPresetId(p.id)}
                        >
                          <span style={{ color: p.accent, display: "inline-flex" }}>{renderPresetIcon(p.id)}</span>
                          <span className="fre-preset-title">{p.label}</span>
                          <span className="fre-preset-desc">{p.desc}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="row-between">
                    <button type="button" className="btn btn-ghost" onClick={() => onComplete(false)}>
                      Skip for now
                    </button>
                    <button type="submit" className="btn btn-primary glass-interactive">
                      Save &amp; continue <ArrowRight size={15} weight="bold" aria-hidden="true" />
                    </button>
                  </div>
                </motion.form>
              )}

              {step === 1 && (
                <motion.form
                  key="step-1"
                  onSubmit={handleCreateSite}
                  className="stack-4"
                  initial={{ opacity: 0, x: 16 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -16 }}
                  transition={{ duration: 0.2 }}
                >
                  <p className="secondary" style={{ fontSize: 13.5 }}>
                    Add your first {activePreset.terminology.warehouse.toLowerCase()} so attendance, staff, and stock have a live home.
                  </p>
                  <div>
                    <label className="field-label" htmlFor="fre-site-name">
                      {activePreset.terminology.warehouse} name
                    </label>
                    <input
                      id="fre-site-name"
                      className="field-input"
                      value={siteName}
                      onChange={(e) => setSiteName(e.target.value)}
                      placeholder="e.g. Dhanbad Yard or IIT Lab Block"
                    />
                  </div>
                  <SiteLocationPicker
                    lat={lat}
                    lng={lng}
                    radiusM={radiusM}
                    onChange={({ lat: nextLat, lng: nextLng }) => {
                      setLat(nextLat);
                      setLng(nextLng);
                    }}
                  />
                  <div className="grid-3">
                    <div>
                      <label className="field-label" htmlFor="fre-lat">Latitude</label>
                      <input id="fre-lat" className="field-input mono" value={lat} onChange={(e) => setLat(e.target.value)} />
                    </div>
                    <div>
                      <label className="field-label" htmlFor="fre-lng">Longitude</label>
                      <input id="fre-lng" className="field-input mono" value={lng} onChange={(e) => setLng(e.target.value)} />
                    </div>
                    <div>
                      <label className="field-label" htmlFor="fre-rad">Radius (m)</label>
                      <input id="fre-rad" type="number" min="50" className="field-input mono" value={radiusM} onChange={(e) => setRadiusM(e.target.value)} />
                    </div>
                  </div>
                  {error && <div className="auth-alert" role="alert">{error}</div>}
                  <div className="row-between">
                    <button type="button" className="btn btn-secondary" onClick={() => setStep(0)}>
                      <ArrowLeft size={14} aria-hidden="true" /> Back
                    </button>
                    <div className="row-gap-2">
                      <button type="button" className="btn btn-ghost" onClick={() => setStep(2)}>
                        Skip
                      </button>
                      <button type="submit" className="btn btn-primary glass-interactive" disabled={busy}>
                        {busy ? "Saving..." : siteName.trim() ? "Create & continue" : "Continue"}
                      </button>
                    </div>
                  </div>
                </motion.form>
              )}

              {step === 2 && (
                <motion.form
                  key="step-2"
                  onSubmit={handleCreateInvite}
                  className="stack-4"
                  initial={{ opacity: 0, x: 16 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -16 }}
                  transition={{ duration: 0.2 }}
                >
                  <p className="secondary" style={{ fontSize: 13.5 }}>
                    Invite a site supervisor or storekeeper. They join directly with their assigned permissions.
                  </p>
                  {createdInviteUrl ? (
                    <div className="auth-invite-banner stack-3" role="status">
                      <div>Invite link ready for <strong>{inviteEmail}</strong></div>
                      <div className="row-between" style={{ gap: 8 }}>
                        <code className="mono truncate" style={{ fontSize: 12 }}>{createdInviteUrl}</code>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={handleCopy}>
                          {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                          {copied ? "Copied" : "Copy"}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div>
                        <label className="field-label" htmlFor="fre-inv-email">Teammate email</label>
                        <input
                          id="fre-inv-email"
                          type="email"
                          className="field-input"
                          value={inviteEmail}
                          onChange={(e) => setInviteEmail(e.target.value)}
                          placeholder="supervisor@company.com"
                        />
                      </div>
                      <div className="grid-2">
                        <div>
                          <label className="field-label" htmlFor="fre-inv-role">Role</label>
                          <select
                            id="fre-inv-role"
                            className="field-input"
                            value={inviteRole}
                            onChange={(e) => setInviteRole(e.target.value as "SiteSupervisor" | "Storekeeper")}
                          >
                            <option value="SiteSupervisor">Site Supervisor</option>
                            <option value="Storekeeper">Storekeeper</option>
                          </select>
                        </div>
                        <div>
                          <label className="field-label" htmlFor="fre-inv-team">Team</label>
                          <input
                            id="fre-inv-team"
                            className="field-input"
                            value={inviteTeam}
                            onChange={(e) => setInviteTeam(e.target.value)}
                          />
                        </div>
                      </div>
                    </>
                  )}
                  {error && <div className="auth-alert" role="alert">{error}</div>}
                  <div className="row-between">
                    <button type="button" className="btn btn-secondary" onClick={() => setStep(1)}>
                      <ArrowLeft size={14} aria-hidden="true" /> Back
                    </button>
                    <div className="row-gap-2">
                      {!createdInviteUrl && (
                        <button type="button" className="btn btn-ghost" onClick={() => setStep(3)}>
                          Skip
                        </button>
                      )}
                      {createdInviteUrl ? (
                        <button type="button" className="btn btn-primary glass-interactive" onClick={() => setStep(3)}>
                          Continue <ArrowRight size={15} weight="bold" aria-hidden="true" />
                        </button>
                      ) : (
                        <button type="submit" className="btn btn-primary glass-interactive" disabled={busy}>
                          <UserPlus size={15} weight="duotone" aria-hidden="true" /> {busy ? "Creating..." : "Create invite"}
                        </button>
                      )}
                    </div>
                  </div>
                </motion.form>
              )}

              {step === 3 && (
                <motion.div
                  key="step-3"
                  className="stack-4"
                  style={{ textAlign: "center", padding: "8px 0" }}
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0 }}
                >
                  <div style={{ display: "flex", justifyContent: "center", color: "var(--accent)" }}>
                    <CheckCircle size={48} weight="duotone" aria-hidden="true" />
                  </div>
                  <div>
                    <h2 className="auth-title">{orgName || "Your workspace"} is ready</h2>
                    <p className="auth-subtitle">
                      Take a quick 30-second tour of the sidebar or jump straight into your Hub.
                    </p>
                  </div>
                  <div className="row-gap-2" style={{ justifyContent: "center", marginTop: 8 }}>
                    <button type="button" className="btn btn-secondary glass-interactive" onClick={() => onComplete(true)}>
                      <Compass size={15} weight="duotone" aria-hidden="true" /> Take 30-second tour
                    </button>
                    <button type="button" className="btn btn-primary glass-interactive" onClick={() => onComplete(false)}>
                      Go to Hub <ArrowRight size={15} weight="bold" aria-hidden="true" />
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </>
        )}
      </motion.div>
    </div>
  );
};
