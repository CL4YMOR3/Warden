import React, { useEffect, useId, useState } from "react";
import { ArrowClockwise, Buildings, Eye, EyeSlash, IdentificationCard, Package } from "@phosphor-icons/react";
import { API_BASE, tokenStore, wardenApi } from "../api/client";
import { LiquidSegmentedControl } from "./LiquidSegmentedControl";

export interface LiveAuthUser {
  id: string;
  email: string;
  full_name: string;
  org_name: string;
  team_name: string;
  is_superuser: boolean;
  fre_completed?: boolean;
  roles: string[];
  permissions: string[];
  scopes?: Record<string, string[]>;
  site_scope_mode?: string;
}

const formatRoleLabel = (name: string): string => {
  const k = name.trim().toLowerCase();
  if (k === "superadmin") return "Super Admin";
  if (k === "hrmanager") return "HR Manager";
  if (k === "sitesupervisor") return "Site Supervisor";
  if (k === "storekeeper") return "Store Keeper";
  return name;
};

interface Props {
  apiConnected: boolean;
  needsSuperAdmin: boolean;
  initialMode?: "login" | "signup" | "invite";
  inviteToken?: string;
  resetToken?: string;
  emailVerificationRequired?: boolean;
  onAuthenticated: (user: LiveAuthUser) => void;
  onRetryConnection?: () => void;
}

type AuthMode = "signup" | "invite" | "login" | "forgot" | "reset";

export const AuthGate: React.FC<Props> = ({
  apiConnected,
  needsSuperAdmin,
  initialMode,
  inviteToken,
  resetToken,
  emailVerificationRequired = false,
  onAuthenticated,
  onRetryConnection,
}) => {
  const allowSuperAdminSignup = needsSuperAdmin;

  const resolveInitialMode = (): AuthMode => {
    if (resetToken) return "reset";
    if (inviteToken) return "invite";
    if (initialMode === "invite") return "invite";
    if (initialMode === "signup" && allowSuperAdminSignup) return "signup";
    if (initialMode === "login") return "login";
    return allowSuperAdminSignup ? "signup" : "login";
  };

  const [mode, setMode] = useState<AuthMode>(resolveInitialMode);
  const [orgName, setOrgName] = useState("");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [token, setToken] = useState(inviteToken || "");
  const [inviteInfo, setInviteInfo] = useState<{ role_name: string; team_name: string; org_name: string } | null>(null);
  const [inviteError, setInviteError] = useState("");
  const [verificationCode, setVerificationCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [sendingCode, setSendingCode] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!allowSuperAdminSignup && mode === "signup") {
      setMode(inviteToken ? "invite" : "login");
    } else if (allowSuperAdminSignup && !inviteToken && initialMode !== "login" && mode === "login") {
      setMode("signup");
    }
  }, [allowSuperAdminSignup, inviteToken, initialMode]);

  const idPrefix = useId();
  const orgId = `${idPrefix}-org`;
  const nameId = `${idPrefix}-name`;
  const emailId = `${idPrefix}-email`;
  const tokenId = `${idPrefix}-token`;
  const codeId = `${idPrefix}-code`;
  const passwordId = `${idPrefix}-password`;

  const modeOptions: { value: AuthMode; label: string }[] = allowSuperAdminSignup
    ? [
        { value: "signup", label: "Super Admin" },
        { value: "login", label: "Sign in" },
      ]
    : [
        { value: "login", label: "Sign in" },
        { value: "invite", label: "Invite" },
      ];

  useEffect(() => {
    if (!apiConnected || !token.trim() || mode !== "invite") {
      setInviteInfo(null);
      setInviteError("");
      return;
    }
    let active = true;
    setInviteError("");
    fetch(`${API_BASE}/auth/invites/${encodeURIComponent(token.trim())}`)
      .then(async (r) => {
        if (!active) return;
        if (!r.ok) {
          setInviteInfo(null);
          setInviteError("This invite link is invalid, expired, or has been revoked. Ask your administrator for a new link.");
          return;
        }
        const data = await r.json();
        if (active && data) {
          setInviteError("");
          setInviteInfo({ role_name: data.role_name, team_name: data.team_name, org_name: data.org_name });
          if (data.email && !email) setEmail(data.email);
        }
      })
      .catch(() => {
        if (active) {
          setInviteInfo(null);
          setInviteError("Could not validate this invite link. Please check your connection and try again.");
        }
      });
    return () => {
      active = false;
    };
  }, [apiConnected, token, mode]);

  const handleSendCode = async (purpose: "SIGNUP" | "PASSWORD_RESET") => {
    const cleanEmail = email.trim();
    if (!cleanEmail || !cleanEmail.includes("@")) {
      setError("Enter a valid work email first.");
      return;
    }
    if (!apiConnected) {
      setError("Server is waking up. Wait a few seconds and click Retry.");
      return;
    }
    setError("");
    setNotice("");
    setSendingCode(true);
    try {
      const res = await wardenApi.sendVerificationCode(cleanEmail, purpose);
      setCodeSent(true);
      setNotice(res.message || "6-digit verification code sent to your email.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to send verification code");
    } finally {
      setSendingCode(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setNotice("");
    if (!apiConnected) {
      setError("Server is waking up. Wait a few seconds and click Retry, then submit again.");
      return;
    }

    if (mode === "forgot") {
      setBusy(true);
      try {
        const res = await wardenApi.forgotPassword(email.trim());
        setNotice(res.message || "If an account exists, a 6-digit verification code has been emailed.");
        setVerificationCode("");
        setMode("reset");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not send password reset code");
      } finally {
        setBusy(false);
      }
      return;
    }

    if (password.length < 8) {
      setError("Password must be at least 8 characters");
      return;
    }

    if (mode === "reset") {
      if (!resetToken && !/^\d{6}$/.test(verificationCode.trim())) {
        setError("Enter the 6-digit verification code sent to your email.");
        return;
      }
      setBusy(true);
      try {
        const res = await wardenApi.resetPassword(
          resetToken
            ? { token: resetToken, new_password: password }
            : { email: email.trim(), code: verificationCode.trim(), new_password: password }
        );
        setPassword("");
        setVerificationCode("");
        setNotice(res.message || "Password updated. You can sign in now.");
        setMode("login");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Password reset failed");
      } finally {
        setBusy(false);
      }
      return;
    }

    if (mode === "signup" && (emailVerificationRequired || codeSent)) {
      if (!/^\d{6}$/.test(verificationCode.trim())) {
        setError("Click 'Send code' and enter the 6-digit verification code from your email.");
        return;
      }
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
          verification_code:
            mode === "signup" && verificationCode.trim() ? verificationCode.trim() : undefined,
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
      <div className="auth-bg-media" aria-hidden="true">
        <img
          src="/warden-hero.webp"
          alt=""
          className="auth-hero-img"
          loading="eager"
          fetchPriority="high"
          decoding="async"
        />
      </div>
      <div className="auth-bg-scrim" aria-hidden="true" />

      <div className="auth-landing-grid">
        <header className="auth-hero-copy" aria-label="Warden overview">
          <div className="auth-hero-brand">
            <img src="/warden-logo.png" alt="Warden logo" className="auth-logo-img" />
            <div>
              <div className="auth-hero-wordmark">Warden</div>
              <div className="auth-hero-tagline">Multi-site operations platform</div>
            </div>
          </div>
          <h2 className="auth-hero-headline">
            Run every site from one clear ledger
          </h2>
          <p className="auth-hero-lead">
            Geofenced attendance, live material balances, encrypted staff KYC, and locked payroll runs in one workspace.
          </p>
          <div className="auth-hero-pills">
            <span className="auth-hero-pill">
              <Buildings size={14} weight="duotone" aria-hidden="true" /> Site geofencing
            </span>
            <span className="auth-hero-pill">
              <Package size={14} weight="duotone" aria-hidden="true" /> Site stock ledger
            </span>
            <span className="auth-hero-pill">
              <IdentificationCard size={14} weight="duotone" aria-hidden="true" /> Encrypted KYC
            </span>
          </div>
        </header>

        <section className="auth-panel" aria-labelledby={`${idPrefix}-title`}>
          <div className="auth-header">
            <div>
              <h1 id={`${idPrefix}-title`} className="auth-title">
                {mode === "signup"
                  ? "Set up your organization"
                  : mode === "invite"
                    ? "Join via invite link"
                    : mode === "forgot"
                      ? "Reset your password"
                      : mode === "reset"
                        ? "Set new password"
                        : "Sign in to Warden"}
              </h1>
              <p className="auth-subtitle">
                {mode === "signup"
                  ? "First signup creates the Super Admin account for this deployment"
                  : mode === "invite"
                    ? "Use the signed invite link from your Super Admin"
                    : mode === "forgot"
                      ? "We'll email a 6-digit verification code to reset your password"
                      : mode === "reset"
                        ? (resetToken ? "Choose a strong new password for your account" : "Enter the 6-digit code from your email and choose a new password")
                        : "Invite-only organization workspace"}
              </p>
            </div>
          </div>

          {!apiConnected && (
            <div className="auth-invite-banner row-between" role="status">
              <span>Connecting to server</span>
              {onRetryConnection && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm glass-interactive"
                  onClick={onRetryConnection}
                >
                  <ArrowClockwise size={13} aria-hidden="true" /> Retry
                </button>
              )}
            </div>
          )}

          {(allowSuperAdminSignup || mode === "invite" || Boolean(inviteToken)) && (
            <div style={{ marginBottom: 20 }}>
              <LiquidSegmentedControl
                layoutId="auth-mode-thumb"
                ariaLabel="Authentication mode"
                value={mode}
                options={modeOptions}
                onChange={(next) => {
                  setMode(next);
                  setError("");
                }}
              />
            </div>
          )}

          {inviteInfo && mode === "invite" && (
            <div className="auth-invite-banner" role="status">
              Joining <strong>{inviteInfo.org_name}</strong> as <strong>{formatRoleLabel(inviteInfo.role_name)}</strong> ({inviteInfo.team_name})
            </div>
          )}

          {notice && (
            <div className="auth-invite-banner" role="status" style={{ marginBottom: 14 }}>
              {notice}
            </div>
          )}

          {inviteError && mode === "invite" && (
            <div className="auth-alert" role="alert" style={{ marginBottom: 14 }}>
              {inviteError}
            </div>
          )}

          <form onSubmit={handleSubmit} className="stack-4">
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
                  placeholder="Your company name"
                  required
                />
              </div>
            )}

            {(mode === "signup" || mode === "invite") && (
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
                  disabled={mode === "invite" && Boolean(inviteError)}
                  required
                />
              </div>
            )}

            {(mode !== "reset" || !resetToken) && (
            <div>
              <div className="row-between">
                <label className="field-label" htmlFor={emailId}>
                  Work email
                </label>
                {mode === "signup" && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ padding: "2px 6px", fontSize: 12 }}
                    disabled={sendingCode || !email.trim()}
                    onClick={() => void handleSendCode("SIGNUP")}
                  >
                    {sendingCode ? "Sending..." : codeSent ? "Resend code" : "Send 6-digit code"}
                  </button>
                )}
              </div>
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
                disabled={mode === "invite" && Boolean(inviteError)}
                required
              />
            </div>
            )}

            {((mode === "signup" && (emailVerificationRequired || codeSent)) ||
              (mode === "reset" && !resetToken)) && (
              <div>
                <div className="row-between">
                  <label className="field-label" htmlFor={codeId}>
                    6-digit verification code
                  </label>
                  {mode === "reset" && (
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      style={{ padding: "2px 6px", fontSize: 12 }}
                      disabled={sendingCode || !email.trim()}
                      onClick={() => void handleSendCode("PASSWORD_RESET")}
                    >
                      {sendingCode ? "Sending..." : "Resend code"}
                    </button>
                  )}
                </div>
                <input
                  id={codeId}
                  className="field-input mono"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  autoComplete="one-time-code"
                  value={verificationCode}
                  onChange={(e) => setVerificationCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="Enter 6-digit code"
                  style={{ letterSpacing: "0.28em", fontWeight: 600 }}
                  required
                />
              </div>
            )}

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

            {mode !== "forgot" && (
            <div>
              <div className="row-between">
                <label className="field-label" htmlFor={passwordId}>
                  {mode === "reset" ? "New password" : "Password"}
                </label>
                {mode === "login" && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ padding: "2px 6px", fontSize: 12 }}
                    onClick={() => { setError(""); setNotice(""); setMode("forgot"); }}
                  >
                    Forgot password?
                  </button>
                )}
              </div>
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
                  disabled={mode === "invite" && Boolean(inviteError)}
                  required
                />
                <button
                  type="button"
                  className="password-toggle"
                  aria-pressed={showPassword}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  onClick={() => setShowPassword((prev) => !prev)}
                >
                  {showPassword ? (
                    <EyeSlash size={16} weight="duotone" aria-hidden="true" />
                  ) : (
                    <Eye size={16} weight="duotone" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>

            )}

            {error && (
              <div className="auth-alert" role="alert">
                {error}
              </div>
            )}

            <button
              type="submit"
              className="btn btn-primary glass-interactive"
              disabled={busy || (mode === "invite" && Boolean(inviteError))}
              style={{ width: "100%", marginTop: 4 }}
            >
              {busy
                ? "Working..."
                : mode === "signup"
                  ? "Create Super Admin account"
                  : mode === "invite"
                    ? "Complete invite signup"
                    : mode === "forgot"
                      ? "Send 6-digit verification code"
                      : mode === "reset"
                        ? "Verify code & update password"
                        : "Sign in"}
            </button>
            {(mode === "forgot" || mode === "reset") && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => { setError(""); setNotice(""); setMode("login"); }}
              >
                Back to sign in
              </button>
            )}
          </form>

          {!allowSuperAdminSignup && mode === "login" && (
            <div style={{ marginTop: 16, textAlign: "center", fontSize: 12.5 }} className="muted">
              Have an invite link?{" "}
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ padding: "2px 6px", minBlockSize: "auto", fontSize: 12.5, textDecoration: "underline" }}
                onClick={() => {
                  setMode("invite");
                  setError("");
                }}
              >
                Join with invite
              </button>
            </div>
          )}
        </section>
      </div>
    </main>
  );
};
