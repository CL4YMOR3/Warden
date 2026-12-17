import React, { useState } from "react";
import { CheckCircle, ShieldCheck, UserPlus, X } from "@phosphor-icons/react";
import { InviteLink, ROLE_ONBOARDING_STEPS, RoleDef, WorkSite } from "../data/v5Store";

interface OnboardingFlowProps {
  mode: "first-signup" | "invite";
  invite: InviteLink | null;
  roles: RoleDef[];
  sites: WorkSite[];
  onClose: () => void;
  onCompleteFirstSignup: (payload: { orgName: string; fullName: string; email: string; firstSite: string }) => void;
  onCompleteInviteSignup: (payload: { invite: InviteLink; fullName: string; chosenRoleId: string }) => void;
}

export const OnboardingFlow: React.FC<OnboardingFlowProps> = ({
  mode,
  invite,
  roles,
  sites,
  onClose,
  onCompleteFirstSignup,
  onCompleteInviteSignup,
}) => {
  const [step, setStep] = useState<1 | 2>(1);
  const [orgName, setOrgName] = useState("Bengal Logistics & Estates");
  const [fullName, setFullName] = useState(mode === "first-signup" ? "Affan Shazer" : "Rohan Chatterjee");
  const [email, setEmail] = useState(invite?.email || "owner@bengallogistics.in");
  const [password, setPassword] = useState("••••••••••••");
  const [firstSite, setFirstSite] = useState("Howrah Central Depot");
  const [selectedRoleId, setSelectedRoleId] = useState(invite?.roleId || roles[2]?.id || roles[0].id);
  const [checkedSteps, setCheckedSteps] = useState<Record<number, boolean>>({ 0: true });

  const activeRole = roles.find((r) => r.id === (mode === "first-signup" ? "role-super-admin" : selectedRoleId)) || roles[0];
  const checklist = ROLE_ONBOARDING_STEPS[activeRole.id] || ROLE_ONBOARDING_STEPS.default;

  const toggleCheck = (idx: number) =>
    setCheckedSteps((prev) => ({ ...prev, [idx]: !prev[idx] }));

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 80,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
        background: "rgba(15, 23, 42, 0.32)",
        backdropFilter: "blur(12px)",
        WebkitBackdropFilter: "blur(12px)",
      }}
    >
      <div
        className="surface-panel p-6 stack-5"
        style={{
          width: "100%",
          maxWidth: 540,
          maxHeight: "calc(100dvh - 32px)",
          overflowY: "auto",
          background: "var(--lg-chrome-bg)",
          backdropFilter: "blur(32px) saturate(210%)",
          WebkitBackdropFilter: "blur(32px) saturate(210%)",
          border: "1px solid var(--border-glass)",
          boxShadow: "var(--lg-specular), var(--lg-caustic), 0 28px 72px rgba(15, 23, 42, 0.28)",
        }}
      >
        <div className="row-between">
          <div className="row-gap-2">
            <div className="brand-mark">WD</div>
            <div>
              <div style={{ fontWeight: 600, fontSize: 16 }}>
                {mode === "first-signup" ? "Create Warden workspace" : "Join Warden via invite"}
              </div>
              <div className="muted" style={{ fontSize: 12 }}>
                {mode === "first-signup"
                  ? "First account is always Super Admin"
                  : `Invited as ${activeRole.name} · ${invite?.team || "Site team"}`}
              </div>
            </div>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close onboarding">
            <X size={16} />
          </button>
        </div>

        <div className="row-gap-2">
          <span className={`status-pill ${mode === "first-signup" ? "status-ok" : "status-neutral"}`}>
            {mode === "first-signup" ? <ShieldCheck size={14} weight="duotone" /> : <UserPlus size={14} weight="duotone" />}
            {mode === "first-signup" ? "Step " + step + " of 2 · Super Admin" : "Step " + step + " of 2 · Role onboarding"}
          </span>
          {invite && (
            <span className="status-pill status-ok mono" style={{ fontSize: 11.5 }}>
              Token verified
            </span>
          )}
        </div>

        {step === 1 ? (
          <form
            className="stack-4"
            onSubmit={(e) => {
              e.preventDefault();
              setStep(2);
            }}
          >
            {mode === "first-signup" && (
              <div className="grid-2">
                <div>
                  <label className="field-label">Organization name</label>
                  <input className="field-input" required value={orgName} onChange={(e) => setOrgName(e.target.value)} />
                </div>
                <div>
                  <label className="field-label">First work site</label>
                  <input className="field-input" required value={firstSite} onChange={(e) => setFirstSite(e.target.value)} />
                </div>
              </div>
            )}

            <div className="grid-2">
              <div>
                <label className="field-label">Full name</label>
                <input className="field-input" required value={fullName} onChange={(e) => setFullName(e.target.value)} />
              </div>
              <div>
                <label className="field-label">Work email</label>
                <input type="email" className="field-input" required value={email} disabled={!!invite} onChange={(e) => setEmail(e.target.value)} />
              </div>
            </div>

            <div className="grid-2">
              <div>
                <label className="field-label">Password</label>
                <input type="password" className="field-input" required value={password} onChange={(e) => setPassword(e.target.value)} />
              </div>
              {mode === "invite" && (
                <div>
                  <label className="field-label">Assigned role</label>
                  <select className="field-input" value={selectedRoleId} onChange={(e) => setSelectedRoleId(e.target.value)}>
                    {roles.filter((r) => r.id !== "role-super-admin").map((r) => (
                      <option key={r.id} value={r.id}>{r.name}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div className="dialog-footer">
              <button type="button" className="btn btn-secondary glass-interactive" onClick={onClose}>Cancel</button>
              <button type="submit" className="btn btn-primary glass-interactive">Continue to role setup</button>
            </div>
          </form>
        ) : (
          <div className="stack-4">
            <div className="surface-card stack-3">
              <div className="row-between">
                <div style={{ fontWeight: 600 }}>{activeRole.name} checklist</div>
                <span className="status-pill status-neutral">
                  {activeRole.scopeMode === "ALL"
                    ? `All ${sites.length} sites`
                    : `${invite?.assignedSites.length || activeRole.assignedSites.length} assigned site(s)`}
                </span>
              </div>
              <p className="muted" style={{ fontSize: 12.5 }}>
                Confirm your role duties before entering the workspace.
              </p>
              <div className="stack-3">
                {checklist.map((item, idx) => (
                  <label
                    key={item}
                    className="row-gap-2"
                    style={{
                      cursor: "pointer",
                      padding: "8px 10px",
                      borderRadius: 12,
                      background: checkedSteps[idx] ? "var(--accent-soft)" : "var(--bg-raised)",
                      border: `1px solid ${checkedSteps[idx] ? "var(--accent-border)" : "var(--border-subtle)"}`,
                    }}
                  >
                    <input type="checkbox" checked={!!checkedSteps[idx]} onChange={() => toggleCheck(idx)} />
                    <span style={{ fontSize: 13 }}>{item}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="dialog-footer">
              <button type="button" className="btn btn-secondary glass-interactive" onClick={() => setStep(1)}>Back</button>
              <button
                type="button"
                className="btn btn-primary glass-interactive"
                onClick={() => {
                  if (mode === "first-signup") {
                    onCompleteFirstSignup({ orgName, fullName, email, firstSite });
                  } else if (invite) {
                    onCompleteInviteSignup({ invite, fullName, chosenRoleId: selectedRoleId });
                  }
                }}
              >
                <CheckCircle size={15} weight="duotone" /> Enter Warden
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
