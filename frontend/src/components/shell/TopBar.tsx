import {
  ChevronRight,
  ChevronsUpDown,
  LogOut,
  Mail,
  Monitor,
  Moon,
  Power,
  RotateCcw,
  Scale,
  Search,
  Settings,
  Sun,
  Info,
} from "lucide-react";
import { useState } from "react";
import type { CapabilitiesPayload, CoreNode, HealthPayload, ProductPayload, UserSession } from "@/types/models";
import { ConfirmDialog, ContextMenu, cx, IconButton, useAnchoredMenu, type MenuItem } from "../ui/Primitives";
import { AboutModal } from "./AboutModal";
import { LicenseModal } from "./LicenseModal";

export type ThemePreference = "system" | "light" | "dark";
export type BackendState = "connected" | "connecting" | "degraded" | "disconnected";

export interface BackendStatus {
  /** `host:port` */
  address: string;
  state: BackendState;
}

const BACKEND_LABEL: Record<BackendState, string> = {
  connected: "Connected",
  connecting: "Connecting",
  degraded: "Degraded",
  disconnected: "Disconnected",
};

const THEMES: Array<{ value: ThemePreference; label: string; icon: typeof Sun }> = [
  { value: "system", label: "System", icon: Monitor },
  { value: "light", label: "Light", icon: Sun },
  { value: "dark", label: "Dark", icon: Moon },
];

export interface TopBarProps {
  soi: CoreNode | null;
  /** Root first, excluding the current SoI. */
  ancestors: CoreNode[];
  /** Systems offered in the SoI switcher. */
  systems: CoreNode[];
  onSelectSoI: (hid: string) => void;
  onOpenPalette: () => void;
  backend: BackendStatus;
  unreadMessages: number;
  onOpenMessages: () => void;
  theme: ThemePreference;
  onThemeChange: (theme: ThemePreference) => void;
  user: UserSession;
  onSignOut: () => void;
  onShutdown: () => void;
  /** Omit where example data cannot be reset. */
  onResetExample?: () => Promise<void> | void;
  hasStagedChanges?: boolean;
  product: ProductPayload | null;
  health?: HealthPayload | null;
  capabilities?: CapabilitiesPayload | null;
}

export function TopBar({
  soi,
  ancestors,
  systems,
  onSelectSoI,
  onOpenPalette,
  backend,
  unreadMessages,
  onOpenMessages,
  theme,
  onThemeChange,
  user,
  onSignOut,
  onShutdown,
  onResetExample,
  hasStagedChanges,
  product,
  health,
  capabilities,
}: TopBarProps) {
  const [dialog, setDialog] = useState<"licenses" | "about" | "reset" | "shutdown" | "signout" | null>(null);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const soiMenu = useAnchoredMenu();
  const gearMenu = useAnchoredMenu(true);
  const userMenu = useAnchoredMenu(true);

  const themeIndex = THEMES.findIndex((entry) => entry.value === theme);
  const nextTheme = THEMES[(themeIndex + 1) % THEMES.length];
  const closeDialog = () => {
    setResetError(null);
    setDialog(null);
  };

  const gearItems: MenuItem[] = [
    { type: "heading", id: "appearance", label: "Appearance" },
    ...THEMES.map((entry) => ({
      id: `theme-${entry.value}`,
      label: entry.label,
      checked: entry.value === theme,
      onSelect: () => onThemeChange(entry.value),
    })),
    { type: "separator", id: "s1" },
    { id: "licenses", label: "Third-Party Licenses", icon: Scale, onSelect: () => setDialog("licenses") },
    { id: "about", label: `About ${product?.name ?? "SSTPA Tools"}`, icon: Info, onSelect: () => setDialog("about") },
    ...(onResetExample
      ? ([
          { type: "separator", id: "s2" },
          { id: "reset", label: "Reset FireSat", icon: RotateCcw, danger: true, onSelect: () => setDialog("reset") },
        ] satisfies MenuItem[])
      : []),
  ];

  const systemItems: MenuItem[] =
    systems.length > 0
      ? systems.map((system) => ({
          id: system.uuid,
          label: system.name,
          detail: system.hid,
          checked: system.hid === soi?.hid,
          onSelect: () => onSelectSoI(system.hid),
        }))
      : [{ type: "heading", id: "none", label: "No Systems" }];

  const reset = async () => {
    setResetting(true);
    setResetError(null);
    try {
      await onResetExample?.();
      closeDialog();
    } catch (error) {
      setResetError(error instanceof Error ? error.message : "Reset failed");
    } finally {
      setResetting(false);
    }
  };

  return (
    <header className="shell-topbar" data-tauri-drag-region>
      <div className="shell-brand">
        <img src="/sstpa-app-icon-1024.png" alt="" width={24} height={24} />
        <span>SSTPA Tools</span>
      </div>

      <nav className="shell-breadcrumb" aria-label="System of Interest">
        {ancestors.map((ancestor) => (
          <span key={ancestor.uuid} className="shell-crumb">
            <button
              type="button"
              className="shell-crumb-button"
              title={ancestor.hid}
              disabled={ancestor.label !== "System"}
              onClick={() => onSelectSoI(ancestor.hid)}
            >
              {ancestor.name}
            </button>
            <ChevronRight size={12} strokeWidth={1.5} aria-hidden="true" />
          </span>
        ))}
        <button ref={soiMenu.trigger} type="button" className="shell-soi-pill" {...soiMenu.triggerProps}>
          {soi ? (
            <>
              <span className="ui-mono">{soi.hid}</span>
              <span className="shell-soi-name">{soi.name}</span>
            </>
          ) : (
            <span className="shell-soi-name">Select a System of Interest</span>
          )}
          <ChevronsUpDown size={12} strokeWidth={1.5} aria-hidden="true" />
        </button>
      </nav>

      <button type="button" className="shell-search" onClick={onOpenPalette}>
        <Search size={14} strokeWidth={1.5} aria-hidden="true" />
        <span>Search</span>
        <kbd>⌘K</kbd>
      </button>

      <div className="shell-topbar-end">
        <span className={cx("shell-backend", `shell-backend-${backend.state}`)} role="status">
          <span className="shell-backend-dot" aria-hidden="true" />
          {backend.address} · {BACKEND_LABEL[backend.state]}
        </span>
        <IconButton
          icon={Mail}
          label={unreadMessages > 0 ? `Message Center, ${unreadMessages} unread` : "Message Center"}
          onClick={onOpenMessages}
          indicator={unreadMessages > 0 && <span className="ui-indicator">{unreadMessages > 99 ? "99+" : unreadMessages}</span>}
        />
        <IconButton
          icon={THEMES[Math.max(0, themeIndex)].icon}
          label={`Appearance: ${THEMES[Math.max(0, themeIndex)].label}`}
          onClick={() => onThemeChange(nextTheme.value)}
        />
        <IconButton ref={gearMenu.trigger} icon={Settings} label="Settings" {...gearMenu.triggerProps} />
        <button ref={userMenu.trigger} type="button" className="shell-user" title={user.email} {...userMenu.triggerProps}>
          <span className="shell-user-initial" aria-hidden="true">
            {(user.displayName || user.userName).charAt(0).toUpperCase()}
          </span>
          <span className="shell-user-name">{user.displayName || user.userName}</span>
        </button>
        <span className="shell-topbar-rule" />
        <IconButton icon={Power} label="Shutdown" className="shell-shutdown" onClick={() => setDialog("shutdown")} />
      </div>

      <ContextMenu label="Systems" items={systemItems} {...soiMenu.menuProps} />
      <ContextMenu label="Settings" items={gearItems} {...gearMenu.menuProps} />
      <ContextMenu
        label="Account"
        items={[
          { type: "heading", id: "who", label: `${user.userName} · ${user.role}` },
          {
            id: "signout",
            label: "Sign Out",
            icon: LogOut,
            onSelect: () => (hasStagedChanges ? setDialog("signout") : onSignOut()),
          },
        ]}
        {...userMenu.menuProps}
      />

      <LicenseModal open={dialog === "licenses"} product={product} onClose={closeDialog} />
      <AboutModal open={dialog === "about"} product={product} health={health} capabilities={capabilities} onClose={closeDialog} />
      <ConfirmDialog
        open={dialog === "reset"}
        title="Reset FireSat?"
        message={
          <>
            <p>All changes to the FireSat example project will be lost.</p>
            {resetError && (
              <p className="shell-login-error" role="alert">
                {resetError}
              </p>
            )}
          </>
        }
        confirmLabel="Reset"
        danger
        busy={resetting}
        onConfirm={reset}
        onCancel={closeDialog}
      />
      <ConfirmDialog
        open={dialog === "shutdown"}
        title="Shut down SSTPA Tools?"
        message={hasStagedChanges ? "Staged changes have not been committed and will be lost." : undefined}
        confirmLabel="Shut Down"
        danger
        onConfirm={() => {
          closeDialog();
          onShutdown();
        }}
        onCancel={closeDialog}
      />
      <ConfirmDialog
        open={dialog === "signout"}
        title="Sign out?"
        message="Staged changes have not been committed and will be lost."
        confirmLabel="Sign Out"
        danger
        onConfirm={() => {
          closeDialog();
          onSignOut();
        }}
        onCancel={closeDialog}
      />
    </header>
  );
}
