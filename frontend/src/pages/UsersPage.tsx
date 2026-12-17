import React, { useState } from "react";
import {
  Check,
  Copy,
  LinkSimple,
  PencilSimple,
  Play,
  Plus,
  Prohibit,
  TreeStructure,
  UsersThree,
} from "@phosphor-icons/react";
import { LiquidSegmentedControl } from "../components/LiquidSegmentedControl";
import { InviteLink, RoleDef, UserAccount, WorkSite } from "../data/v5Store";

interface UsersPageProps {
  users: UserAccount[];
  invites: InviteLink[];
  roles: RoleDef[];
  sites: WorkSite[];
  searchQuery: string;
  onOpenInviteModal: () => void;
  onOpenEditUserModal: (userId: string) => void;
  onToggleUserStatus: (userId: string) => void;
  onCopyInviteLink: (url: string) => void;
  onTestInviteOnboarding: (invite: InviteLink) => void;
  onRevokeInvite: (inviteId: string) => void;
}

export const UsersPage: React.FC<UsersPageProps> = ({
  users,
  invites,
  roles,
  sites,
  searchQuery,
  onOpenInviteModal,
  onOpenEditUserModal,
  onToggleUserStatus,
  onCopyInviteLink,
  onTestInviteOnboarding,
  onRevokeInvite,
}) => {
  const [tab, setTab] = useState<"users" | "org" | "invites">("users");
  const q = searchQuery.toLowerCase();

  const roleName = (id: string) => roles.find((r) => r.id === id)?.name || id;
  const userName = (id: string | null) =>
    id ? users.find((u) => u.id === id)?.name || id : "Top level (Owner)";
  const siteLabel = (siteIds: string[], roleId: string) => {
    const r = roles.find((x) => x.id === roleId);
    if (r?.scopeMode === "ALL") return "All sites";
    if (!siteIds.length) return "No site";
    return siteIds.map((id) => sites.find((s) => s.id === id)?.id || id).join(", ");
  };

  const filteredUsers = users.filter(
    (u) =>
      !q ||
      u.name.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      u.team.toLowerCase().includes(q) ||
      roleName(u.roleId).toLowerCase().includes(q)
  );

  const teams = Array.from(new Set(users.map((u) => u.team)));
  const rootUsers = users.filter((u) => !u.managerId);

  const renderTreeBranch = (manager: UserAccount, depth = 0): React.ReactNode => {
    const directReports = users.filter((u) => u.managerId === manager.id);
    return (
      <div key={manager.id} style={{ marginLeft: depth > 0 ? 24 : 0, marginTop: depth > 0 ? 10 : 0 }}>
        <div
          className="surface-card row-between"
          style={{
            padding: "12px 16px",
            borderLeft: depth > 0 ? "3px solid var(--accent-border)" : "3px solid var(--accent)",
          }}
        >
          <div className="row-gap-3">
            <div className="brand-mark" style={{ width: 32, height: 32, fontSize: "0.7rem" }}>
              {manager.name
                .split(" ")
                .slice(0, 2)
                .map((w) => w[0])
                .join("")
                .toUpperCase()}
            </div>
            <div>
              <div className="row-gap-2">
                <span style={{ fontWeight: 600 }}>{manager.name}</span>
                {manager.isSuperAdmin && <span className="status-pill status-ok">Super Admin</span>}
                <span className="status-pill status-neutral">{roleName(manager.roleId)}</span>
              </div>
              <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                {manager.team} · {siteLabel(manager.assignedSites, manager.roleId)} ·{" "}
                {directReports.length} direct report{directReports.length === 1 ? "" : "s"}
              </div>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm glass-interactive"
            onClick={() => onOpenEditUserModal(manager.id)}
          >
            <PencilSimple size={13} /> Edit
          </button>
        </div>
        {directReports.map((child) => renderTreeBranch(child, depth + 1))}
      </div>
    );
  };

  return (
    <div className="stack-5">
      <div className="row-between">
        <LiquidSegmentedControl
          layoutId="users-section-tabs"
          ariaLabel="Users and teams sections"
          value={tab}
          onChange={setTab}
          options={[
            { value: "users", label: `All users (${users.length})` },
            { value: "org", label: `Teams & org tree (${teams.length})` },
            { value: "invites", label: `Invite links (${invites.filter((i) => i.status === "PENDING").length})` },
          ]}
        />

        <button type="button" className="btn btn-primary glass-interactive" onClick={onOpenInviteModal}>
          <Plus size={15} weight="bold" /> Send invite link
        </button>
      </div>

      {tab === "users" && (
        <div className="surface-panel" style={{ overflow: "hidden" }}>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Role</th>
                  <th>Team</th>
                  <th>Reports to</th>
                  <th>Sites</th>
                  <th>Status</th>
                  <th className="text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {filteredUsers.map((u) => (
                  <tr key={u.id} style={{ opacity: u.status === "SUSPENDED" ? 0.58 : 1 }}>
                    <td>
                      <div className="row-gap-2">
                        <span style={{ fontWeight: 500 }}>{u.name}</span>
                        {u.isSuperAdmin && <span className="status-pill status-ok">Owner</span>}
                      </div>
                      <div className="mono muted" style={{ fontSize: 11.5 }}>{u.email}</div>
                    </td>
                    <td><span className="status-pill status-neutral">{roleName(u.roleId)}</span></td>
                    <td className="secondary">{u.team}</td>
                    <td className="secondary">{userName(u.managerId)}</td>
                    <td className="mono muted" style={{ fontSize: 12 }}>{siteLabel(u.assignedSites, u.roleId)}</td>
                    <td>
                      <span className={`status-pill ${u.status === "ACTIVE" ? "status-ok" : "status-err"}`}>
                        {u.status === "ACTIVE" ? "Active" : "Suspended"}
                      </span>
                    </td>
                    <td className="text-right">
                      <div className="row-gap-2" style={{ justifyContent: "flex-end" }}>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm glass-interactive"
                          onClick={() => onOpenEditUserModal(u.id)}
                        >
                          <PencilSimple size={13} /> Role / Team
                        </button>
                        {!u.isSuperAdmin && (
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => onToggleUserStatus(u.id)}
                          >
                            {u.status === "ACTIVE" ? "Suspend" : "Activate"}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "org" && (
        <div className="grid-12">
          <div className="col-8 surface-panel p-5 stack-4">
            <div className="row-between">
              <div>
                <h2 className="section-title">Reporting hierarchy</h2>
                <p className="section-sub">Who reports to whom across all work sites</p>
              </div>
              <span className="status-pill status-neutral">
                <TreeStructure size={14} weight="duotone" /> {users.length} accounts
              </span>
            </div>
            <div className="stack-3">{rootUsers.map((root) => renderTreeBranch(root, 0))}</div>
          </div>

          <div className="col-4 stack-4">
            {teams.map((teamName) => {
              const members = users.filter((u) => u.team === teamName);
              return (
                <div key={teamName} className="surface-panel p-5 stack-3">
                  <div className="row-between">
                    <div className="row-gap-2">
                      <UsersThree size={16} weight="duotone" style={{ color: "var(--accent)" }} />
                      <h3 className="section-title">{teamName}</h3>
                    </div>
                    <span className="status-pill status-neutral mono tabular">{members.length}</span>
                  </div>
                  <ul className="divider-list">
                    {members.map((m) => (
                      <li key={m.id} className="row-between">
                        <div>
                          <div style={{ fontWeight: 500, fontSize: 13 }}>{m.name}</div>
                          <div className="muted" style={{ fontSize: 11.5 }}>{roleName(m.roleId)}</div>
                        </div>
                        <span className="mono muted" style={{ fontSize: 11.5 }}>
                          {siteLabel(m.assignedSites, m.roleId)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === "invites" && (
        <div className="surface-panel" style={{ overflow: "hidden" }}>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Invitee</th>
                  <th>Assigned role</th>
                  <th>Team &amp; manager</th>
                  <th>Invite link</th>
                  <th>Status</th>
                  <th className="text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {invites.map((inv) => (
                  <tr key={inv.id} style={{ opacity: inv.status === "REVOKED" ? 0.55 : 1 }}>
                    <td>
                      <div style={{ fontWeight: 500 }}>{inv.email}</div>
                      <div className="mono muted" style={{ fontSize: 11.5 }}>{inv.id} · Expires {inv.expiresAt}</div>
                    </td>
                    <td><span className="status-pill status-neutral">{roleName(inv.roleId)}</span></td>
                    <td>
                      <div className="secondary">{inv.team}</div>
                      <div className="muted" style={{ fontSize: 11.5 }}>Reports to {userName(inv.managerId)}</div>
                    </td>
                    <td>
                      <span className="mono muted" style={{ fontSize: 12, display: "inline-flex", alignItems: "center", gap: 6 }}>
                        <LinkSimple size={13} /> {inv.url}
                      </span>
                    </td>
                    <td>
                      <span className={`status-pill ${inv.status === "ACCEPTED" ? "status-ok" : inv.status === "PENDING" ? "status-warn" : "status-err"}`}>
                        {inv.status === "ACCEPTED" && <Check size={12} />}
                        {inv.status}
                      </span>
                    </td>
                    <td className="text-right">
                      {inv.status === "PENDING" ? (
                        <div className="row-gap-2" style={{ justifyContent: "flex-end" }}>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm glass-interactive"
                            onClick={() => onCopyInviteLink(inv.url)}
                          >
                            <Copy size={13} /> Copy
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm glass-interactive"
                            onClick={() => onTestInviteOnboarding(inv)}
                          >
                            <Play size={13} weight="fill" /> Open onboarding
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => onRevokeInvite(inv.id)}
                            title="Revoke link"
                          >
                            <Prohibit size={14} />
                          </button>
                        </div>
                      ) : (
                        <span className="muted" style={{ fontSize: 12 }}>—</span>
                      )}
                    </td>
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
