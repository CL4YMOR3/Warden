import React, { useEffect, useId, useState } from "react";
import { ArrowLeft, Eye, EyeSlash, Key, LockKey, ShieldCheck } from "@phosphor-icons/react";
import { API_BASE, tokenStore, wardenApi } from "../api/client";
import { LiquidSegmentedControl } from "./LiquidSegmentedControl";

export interface LiveAuthUser {
  id: string;
  email: string;
  full_name: string;
  org_name: string;
  team_name: string;
  is_superuser: boolean;
  roles: string[];
  permissions: string[];
}

interface Props {
  apiConnected: boolean;
  needsSuperAdmin: boolean;
  initialMode?: "login" | "signup" | "invite";
  inviteToken?: string;
  onAuthenticated: (user: LiveAuthUser) => void;
  onCancelPreview?: () => void;
}

type AuthMode = "signup" | "invite" | "login";

const MODE_OPTIONS: { value: AuthMode; label: string }[] = [
  { value: "signup", label: "Super Admin" },
  { value: "invite", label: "Invite" },
  { value: "login", label: "Sign in" },
];

export const AuthGate: React.FC<Props> = ({
  apiConnected,
  needsSuperAdmin,
  initialMode,
  inviteToken,
  onAuthenticated,
  onCancelPreview,
}) => {
  const defaultMode: AuthMode =
    initialMode || (inviteToken ? "invite" : needsSuperAdmin ? "signup" : "login");

  const [mode, setMode] = useState<AuthMode>(defaultMode);
  const [orgName, setOrgName] = useState("Warden");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [token, setToken] = useState(inviteToken || "");
  const [inviteInfo, setInviteInfo] = useState<{ role_name: string; team_name: string; org_name: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const idPrefix = useId();
  const orgId = `${idPrefix}-org`;
  const nameId = `${idPrefix}-name`;
  const emailId = `${idPrefix}-email`;
  const tokenId = `${idPrefix}-token`;
  const passwordId = `${idPrefix}-password`;

  useEffect(() => {
    if (!apiConnected || !token.trim() || mode !== "invite") {
      setInviteInfo(null);
      return;
    }
    let active = true;
    fetch(`${API_BASE}/auth/invites/${encodeURIComponent(token.trim())}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data) {
          setInviteInfo({ role_name: data.role_name, team_name: data.team_name, org_name: data.org_name });
          if (data.email && !email) setEmail(data.email);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [apiConnected, token, mode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (password.length < 8) {
      setError("Password must be at least 8 characters");
      return;
    }

    if (!apiConnected) {
      const isSuper = mode === "signup";
      onAuthenticated({
        id: isSuper ? "USR-101" : `USR-${Math.floor(200 + Math.random() * 700)}`,
        email: email.trim() || "admin@warden.app",
        full_name: fullName.trim() || (isSuper ? "Super Admin" : "Team Member"),
        org_name: orgName.trim() || "Warden",
        team_name: isSuper ? "Executive" : "Operations",
        is_superuser: isSuper,
        roles: [isSuper ? "SuperAdmin" : "SiteSupervisor"],
        permissions: [],
      });
      return;
    }

    setBusy(true);
    try {
      if (mode === "signup" || mode === "invite") {
        const res = await wardenApi.signup({
          org_name: orgName.trim() || "Warden",
          full_name: fullName.trim(),
          email: email.trim(),
          password,
          invite_token: mode === "invite" ? token.trim() : undefined,
        });
        tokenStore.setAccess(res.access_token);
        onAuthenticated(res.user as LiveAuthUser);
      } else {
        const res = await wardenApi.login({ email: email.trim(), password });
        tokenStore.setAccess(res.access_token);
        onAuthenticated(res.user as LiveAuthUser);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth-shell">
      <section className="auth-panel" aria-labelledby={`${idPrefix}-title`}>
        {onCancelPreview && (
          <div style={{ marginBottom: 16 }}>
            <button
              type="button"
              className="btn btn-secondary btn-sm glass-interactive"
              onClick={onCancelPreview}
            >
              <ArrowLeft size={14} weight="bold" aria-hidden="true" /> Back to workspace
            </button>
          </div>
        )}

        <div className="auth-header">
          <div className="auth-brand-badge" aria-hidden="true">
            {mode === "signup" ? (
              <ShieldCheck size={24} weight="duotone" />
            ) : mode === "invite" ? (
              <Key size={24} weight="duotone" />
            ) : (
              <LockKey size={24} weight="duotone" />
            )}
          </div>
          <div>
            <h1 id={`${idPrefix}-title`} className="auth-title">
              {mode === "signup"
                ? "Create Super Admin"
                : mode === "invite"
                  ? "Join via invite link"
                  : "Sign in to Warden"}
            </h1>
            <p className="auth-subtitle">
              {mode === "signup"
                ? "First signup sets up your organization and Super Admin role"
                : mode === "invite"
                  ? "Use the signed invite token from your Super Admin"
                  : apiConnected
                    ? "Connected to Neon PostgreSQL"
                    : "Preview mode · switches to Neon when deployed"}
            </p>
          </div>
        </div>

        <div style={{ marginBottom: 20 }}>
          <LiquidSegmentedControl
            layoutId="auth-mode-thumb"
            ariaLabel="Authentication mode"
            value={mode}
            options={MODE_OPTIONS}
            onChange={(next) => {
              setMode(next);
              setError("");
            }}
          />
        </div>

        {inviteInfo && mode === "invite" && (
          <div className="auth-invite-banner" role="status">
            Joining <strong>{inviteInfo.org_name}</strong> as <strong>{inviteInfo.role_name}</strong> ({inviteInfo.team_name})
          </div>
        )}

        <form onSubmit={handleSubmit} className="stack-4" noValidate={false}>
          {mode === "signup" && (
            <div>
              <label className="field-label" htmlFor={orgId}>
                Organization name
              </label>
              <input
                id={orgId}
                className="field-input"
                type="text"
                autoComplete="organization"
                enterKeyHint="next"
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                placeholder="Warden Operations"
                required
              />
            </div>
          )}

          {mode !== "login" && (
            <div>
              <label className="field-label" htmlFor={nameId}>
                Full name
              </label>
              <input
                id={nameId}
                className="field-input"
                type="text"
                autoComplete="name"
                enterKeyHint="next"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Your full name"
                required
              />
            </div>
          )}

          <div>
            <label className="field-label" htmlFor={emailId}>
              Work email
            </label>
            <input
              id={emailId}
              className="field-input"
              type="email"
              autoComplete="username"
              spellCheck={false}
              enterKeyHint="next"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@company.com"
              required
            />
          </div>

          {mode === "invite" && (
            <div>
              <label className="field-label" htmlFor={tokenId}>
                Invite token
              </label>
              <input
                id={tokenId}
                className="field-input mono"
                type="text"
                autoComplete="off"
                spellCheck={false}
                enterKeyHint="next"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Paste token from invite URL"
                required
              />
            </div>
          )}

          <div>
            <label className="field-label" htmlFor={passwordId}>
              Password
            </label>
            <div className="password-wrap">
              <input
                id={passwordId}
                className="field-input"
                type={showPassword ? "text" : "password"}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                enterKeyHint="done"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={8}
                placeholder="At least 8 characters"
                required
              />
              <button
                type="button"
                className="password-toggle"
                aria-pressed={showPassword}
                aria-label={showPassword ? "Hide password" : "Show password"}
                onClick={() => setShowPassword((prev) => !prev)}
              >
                {showPassword ? <EyeSlash size={16} weight="duotone" aria-hidden="true" /> : <Eye size={16} weight="duotone" aria-hidden="true" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="auth-alert" role="alert">
              {error}
            </div>
          )}

          <button
            type="submit"
            className="btn btn-primary glass-interactive"
            disabled={busy}
            style={{ width: "100%", marginTop: 4 }}
          >
            {busy
              ? "Working..."
              : mode === "signup"
                ? "Create Super Admin account"
                : mode === "invite"
                  ? "Complete invite signup"
                  : "Sign in"}
          </button>
        </form>
      </section>
    </main>
  );
};
