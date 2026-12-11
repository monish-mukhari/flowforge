"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Tooltip } from "./Tooltip";
import { WorkspaceSearch } from "./WorkspaceSearch";
import { Icon } from "./Icon";
import { SectionIcon } from "./SectionIcon";
import { Brand } from "./Brand";
import { CreateWorkflowMenu } from "./CreateWorkflowMenu";
import { api } from "../lib/api";
import { APPEARANCE_UPDATED_EVENT, setAppearance } from "../lib/appearance";

export function DashboardShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const inSettings = pathname.startsWith("/settings");
  const router = useRouter();
  const isActive = (href: string) =>
    href === "/dashboard"
      ? pathname === "/dashboard" || pathname.startsWith("/zap/")
      : pathname === href || pathname.startsWith(`${href}/`);
  const [userInitial, setUserInitial] = useState("?");
  const [user, setUser] = useState({ name: "Your account", email: "" });
  const [profileOpen, setProfileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const profile = useRef<HTMLDivElement>(null);
  const profileButton = useRef<HTMLButtonElement>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [darkMode, setDarkMode] = useState(false);

  useEffect(() => {
    setSidebarCollapsed(
      window.localStorage.getItem("flowforge-sidebar-collapsed") === "true",
    );
  }, []);
  useEffect(() => {
    const update = () =>
      setDarkMode(!document.documentElement.classList.contains("light"));
    update();
    window.addEventListener(APPEARANCE_UPDATED_EVENT, update);
    return () => window.removeEventListener(APPEARANCE_UPDATED_EVENT, update);
  }, []);
  useEffect(() => {
    let active = true;
    const loadUser = () => {
      void api
        .get("/api/v1/user/")
        .then((response) => {
          if (!active) return;
          const name = String(response.data.user?.name ?? "").trim();
          const email = String(response.data.user?.email ?? "").trim();
          setUser({ name: name || "Your account", email });
          const identity = name || email;
          if (identity) setUserInitial(identity.charAt(0).toUpperCase());
        })
        .catch(() => undefined);
    };
    loadUser();
    window.addEventListener("flowforge:profile-updated", loadUser);
    return () => {
      active = false;
      window.removeEventListener("flowforge:profile-updated", loadUser);
    };
  }, []);

  function toggleSidebar() {
    const collapsed =
      document.documentElement.dataset.sidebarCollapsed !== "true";
    document.documentElement.dataset.sidebarCollapsed = String(collapsed);
    setSidebarCollapsed(collapsed);
    window.localStorage.setItem(
      "flowforge-sidebar-collapsed",
      String(collapsed),
    );
  }
  useEffect(() => {
    if (!profileOpen) return;
    function dismiss(event: PointerEvent) {
      if (!profile.current?.contains(event.target as Node))
        setProfileOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [profileOpen]);
  async function signOut() {
    setSigningOut(true);
    setSignOutError("");
    try {
      await api.post("/api/v1/user/logout");
      router.push("/login");
    } catch {
      setSignOutError("Could not sign out. Please try again.");
      setSigningOut(false);
    }
  }
  const sections = inSettings
    ? ([
        ["/settings/profile", "profile", "My profile"],
        ["/settings/security", "security", "Security"],
        ["/settings/appearance", "sun", "Appearance"],
        ["/settings/jona", "spark", "Jona AI & usage"],
      ] as const)
    : ([
        ["/dashboard", "workflow", "My workflows"],
        ["/favorites", "star", "Favorites"],
        ["/runs", "history", "Run history"],
        ["/connections", "connections", "Connections"],
        ["/jona", "spark", "Jona AI"],
        ["/templates", "templates", "Templates"],
        ["/crypto", "crypto", "Crypto settings"],
        ["/workspace", "workspace", "Workspace"],
      ] as const);
  const mobileSections = inSettings
    ? ([
        ["/dashboard", "workflow", "Workflows"],
        ["/settings/profile", "profile", "Profile"],
        ["/settings/security", "security", "Security"],
        ["/settings/appearance", "sun", "Appearance"],
        ["/settings/jona", "spark", "Jona AI & usage"],
      ] as const)
    : ([
        ["/dashboard", "workflow", "Workflows"],
        ["/runs", "history", "Runs"],
        ["/connections", "connections", "Connect"],
        ["/templates", "templates", "Templates"],
        ["/workspace", "workspace", "Team"],
      ] as const);
  return (
    <div className="app-shell min-h-screen bg-background [font-family:var(--font-geist-sans)]">
      <header className="shell-header">
        <div className="shell-brand">
          <Tooltip
            label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            className="hidden md:inline-flex"
          >
            <button
              type="button"
              className="shell-icon-button flex"
              onClick={toggleSidebar}
              aria-label={
                sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"
              }
              aria-expanded={!sidebarCollapsed}
              aria-controls="workspace-sidebar"
            >
              <Icon name={sidebarCollapsed ? "menu" : "close"} size={18} />
            </button>
          </Tooltip>
          <Brand compact href="/dashboard" />
        </div>
        <WorkspaceSearch />
        <div className="shell-header-actions">
          <CreateWorkflowMenu variant="icon" />
          <Tooltip
            label={darkMode ? "Light appearance" : "Dark appearance"}
            className="hidden sm:inline-flex"
          >
            <button
              type="button"
              className="shell-icon-button flex"
              onClick={() => {
                const nextDarkMode = !darkMode;
                setDarkMode(nextDarkMode);
                setAppearance(nextDarkMode);
              }}
              aria-label={
                darkMode ? "Switch to light mode" : "Switch to dark mode"
              }
            >
              <Icon name={darkMode ? "sun" : "moon"} />
            </button>
          </Tooltip>
          <div
            className="relative"
            ref={profile}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                setProfileOpen(false);
                profileButton.current?.focus();
              }
              if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
                event.preventDefault();
                if (!profileOpen) {
                  setProfileOpen(true);
                  requestAnimationFrame(() =>
                    profile.current
                      ?.querySelector<HTMLElement>('[role="menuitem"]')
                      ?.focus(),
                  );
                  return;
                }
                const items = Array.from(
                  profile.current?.querySelectorAll<HTMLElement>(
                    '[role="menuitem"]',
                  ) ?? [],
                );
                const current = items.indexOf(
                  document.activeElement as HTMLElement,
                );
                const next =
                  event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? items.length - 1
                      : (current +
                          (event.key === "ArrowDown" ? 1 : -1) +
                          items.length) %
                        items.length;
                items[next]?.focus();
              }
            }}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget))
                setProfileOpen(false);
            }}
          >
            <Tooltip label="Your account" disabled={profileOpen}>
              <button
                ref={profileButton}
                type="button"
                className="profile-avatar"
                aria-label="Open profile menu"
                aria-haspopup="menu"
                aria-expanded={profileOpen}
                onClick={() => {
                  setProfileOpen(!profileOpen);
                }}
              >
                {userInitial}
              </button>
            </Tooltip>
            {profileOpen && (
              <div
                className="dropdown-panel profile-menu"
                role="menu"
                aria-label="Your account"
              >
                <div className="profile-email">
                  {user.email || "Your account"}
                </div>
                <div className="profile-identity">
                  <span className="profile-avatar" aria-hidden="true">
                    {userInitial}
                  </span>
                  <div className="min-w-0 flex-1">
                    <strong className="block truncate text-sm font-medium">
                      {user.name}
                    </strong>
                    <span className="text-xs text-secondary">
                      Personal account
                    </span>
                  </div>
                  <Icon name="check" size={16} />
                </div>
                <Link
                  role="menuitem"
                  href="/settings/profile"
                  className="profile-menu-item"
                  onClick={() => setProfileOpen(false)}
                >
                  <Icon name="settings" />
                  Settings
                </Link>
                <button
                  role="menuitem"
                  type="button"
                  disabled={signingOut}
                  onClick={() => void signOut()}
                  className="profile-menu-item"
                >
                  <Icon name="logout" />
                  {signingOut ? "Signing out..." : "Sign out"}
                </button>
                {signOutError && (
                  <p role="alert" className="px-3 py-2 text-xs text-danger">
                    {signOutError}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </header>
      <aside
        id="workspace-sidebar"
        className="app-sidebar"
        aria-label="Workspace navigation"
      >
        {inSettings ? (
          <Link
            href="/dashboard"
            className="sidebar-link"
            aria-label="Back to workflows"
          >
            <Icon name="back" />
            <span className="sidebar-label">Back to workflows</span>
          </Link>
        ) : (
          <CreateWorkflowMenu variant="sidebar" />
        )}
        {inSettings && (
          <p className="sidebar-label mt-5 px-3 text-xs font-medium uppercase tracking-wide text-subtle">
            Settings
          </p>
        )}
        <nav className="sidebar-nav">
          {sections.map(([href, icon, label]) => (
            <Link
              key={href}
              href={href}
              aria-label={label}
              aria-current={isActive(href) ? "page" : undefined}
              className="sidebar-link"
            >
              <SectionIcon name={icon} active={isActive(href)} />
              <span className="sidebar-label">
                <span className="inline-flex items-center gap-2">
                  <span>{label}</span>
                  {href === "/jona" && (
                    <span className="inline-flex h-[18px] items-center justify-center rounded-full border border-accent-border bg-accent-soft px-1.5 text-[10px] font-medium leading-none text-accent-ink">
                      Beta
                    </span>
                  )}
                </span>
              </span>
            </Link>
          ))}
        </nav>
      </aside>
      <div className="app-body">{children}</div>
      <nav
        aria-label={inSettings ? "Settings navigation" : "Main navigation"}
        className="fixed inset-x-3 bottom-3 z-30 grid grid-cols-5 rounded-lg border border-border bg-surface/95 p-1.5 shadow-none backdrop-blur-xl md:hidden"
      >
        {mobileSections.map(([href, icon, label]) => (
          <Link
            key={href}
            href={href}
            aria-current={isActive(href) ? "page" : undefined}
            className={`flex min-w-0 flex-col items-center gap-1 rounded-lg px-1 py-2 text-xs font-medium transition ${isActive(href) ? "bg-accent-soft text-accent-ink" : "text-subtle"}`}
          >
            <SectionIcon name={icon} active={isActive(href)} />
            <span className="truncate">{label}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
