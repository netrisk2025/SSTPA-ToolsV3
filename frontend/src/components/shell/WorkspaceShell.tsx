import type { ReactNode } from "react";

export interface WorkspaceShellProps {
  topBar: ReactNode;
  sidebar: ReactNode;
  tabBar?: ReactNode;
  /** Right-hand DataDrawer. The top bar and sidebar stay usable beside it. */
  drawer?: ReactNode;
  /** Modals, palette and toasts. */
  overlays?: ReactNode;
  /** Matches `TabBar.panelId`. */
  panelId?: string;
  children: ReactNode;
}

/** Window frame: top bar over sidebar, document area and drawer. */
export function WorkspaceShell({ topBar, sidebar, tabBar, drawer, overlays, panelId, children }: WorkspaceShellProps) {
  return (
    <div className="shell">
      {topBar}
      <div className="shell-body">
        {sidebar}
        <main className="shell-main">
          {tabBar}
          <div className="shell-content" id={panelId} role={tabBar ? "tabpanel" : undefined}>
            {children}
          </div>
        </main>
        {drawer}
      </div>
      {overlays}
    </div>
  );
}
