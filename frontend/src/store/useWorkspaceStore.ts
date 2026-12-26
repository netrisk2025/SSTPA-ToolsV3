import { create } from "zustand";
import type { CommitRequest, ToolSlug, UserSession, ModelLanguage, NodeLabel } from "@/types/models";
import { getToolManifest } from "@/domain/manifests";
import { NODE_SCHEMA } from "@/domain/schema";

export interface WorkspaceTab {
  id: string;
  slug: ToolSlug;
  title: string;
  soiHID: string;
  closable?: boolean;
  focusNodeHID?: string | null;
  focusNodeLabel?: NodeLabel | null;
  launchMode?: string;
}
export type OpenOptions = Partial<
  Pick<WorkspaceTab, "focusNodeHID" | "focusNodeLabel" | "launchMode" | "title">
> & { newTab?: boolean };
export type Theme = "system" | "light" | "dark";
export interface ModelPanelState {
  collapsed: boolean;
  width: number;
  language: ModelLanguage;
  scope: "SOI" | "CAPABILITY" | "NODESET";
}
export type ToastKind = "info" | "success" | "warning" | "error";
export interface Toast {
  id: string;
  kind: ToastKind;
  message: string;
}
export interface Session {
  token: string;
  user: UserSession;
}
export type StagedEdits = Partial<CommitRequest>;
export interface WorkspaceState {
  token: string | null;
  user: UserSession | null;
  setSession: (token: string, user: UserSession) => void;
  clearSession: () => void;
  soiHID: string;
  soiName: string;
  setSoI: (hid: string, name: string) => boolean;
  tabs: WorkspaceTab[];
  activeTabId: string;
  splitTabId: string | null;
  openTool: (slug: ToolSlug, opts?: OpenOptions) => string;
  closeTab: (id: string) => boolean;
  setActiveTab: (id: string) => void;
  toggleSplit: (id?: string) => void;
  popOutTab: (id: string) => Promise<boolean>;
  selectedNodeHID: string | null;
  drawerOpen: boolean;
  openDrawer: (hid: string) => boolean;
  closeDrawer: () => boolean;
  setSelectedNode: (hid: string | null) => void;
  stagedEdits: StagedEdits;
  hasUnsavedChanges: boolean;
  modelTextEditActive: boolean;
  setStagedEdits: (edits: StagedEdits) => boolean;
  clearStagedEdits: () => void;
  setModelTextEditActive: (active: boolean) => boolean;
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
  setSidebarCollapsed: (v: boolean) => void;
  modelPanels: Partial<Record<ToolSlug, ModelPanelState>>;
  setModelPanel: (slug: ToolSlug, patch: Partial<ModelPanelState>) => void;
  theme: Theme;
  setTheme: (theme: Theme) => void;
  commandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;
  toasts: Toast[];
  toast: (message: string, kind?: ToastKind) => string;
  dismissToast: (id: string) => void;
}
declare global {
  interface Window {
    __SSTPA_BACKEND_URL__?: string;
    __TAURI__?: { core: { invoke: <T>(command: string, args?: Record<string, unknown>) => Promise<T> } };
  }
}
export const desktop = typeof window !== "undefined" ? window.__TAURI__?.core : undefined;
const sessionKey = "sstpa.v3.session";
function read<T>(key: string, fallback: T, session = false): T {
  try {
    return (
      JSON.parse((session ? window.sessionStorage : window.localStorage).getItem(key) ?? "null") ?? fallback
    );
  } catch {
    return fallback;
  }
}
function save(key: string, value: unknown, session = false) {
  try {
    const storage = session ? window.sessionStorage : window.localStorage;
    if (value === null) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify(value));
  } catch {
    /* Browser storage may be disabled. Keep the in-memory session. */
  }
}
const session = read<Session | null>(sessionKey, null, true);
const prefs = (user: UserSession | null) => "sstpa.v3.panels." + (user?.uuid ?? "guest");
const panels = (user: UserSession | null) => read<WorkspaceState["modelPanels"]>(prefs(user), {});
const main: WorkspaceTab = {
  id: "workspace",
  slug: "workspace",
  title: "Workspace",
  soiHID: "",
  closable: false,
};
const reset = () => ({
  soiHID: "",
  soiName: "",
  tabs: [main],
  activeTabId: main.id,
  splitTabId: null,
  selectedNodeHID: null,
  drawerOpen: false,
  stagedEdits: {},
  hasUnsavedChanges: false,
  modelTextEditActive: false,
  toasts: [],
  commandPaletteOpen: false,
});
const dirty = (s: WorkspaceState) => s.hasUnsavedChanges || s.modelTextEditActive;
export function defaultModelPanel(slug: ToolSlug, label?: NodeLabel | null): ModelPanelState {
  const languages = getToolManifest(slug)?.modelTextLanguages ?? ["SYSML", "KERML"];
  const domain = label ? NODE_SCHEMA[label].domain : "NONE";
  return {
    collapsed: true,
    width: 400,
    language: domain !== "NONE" && languages.includes(domain) ? domain : (languages[0] ?? "SYSML"),
    scope: "SOI",
  };
}
export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  ...reset(),
  token: session?.token ?? null,
  user: session?.user ?? null,
  setSession(token, user) {
    save(sessionKey, { token, user }, true);
    set({ ...(get().user?.uuid !== user.uuid ? reset() : {}), token, user, modelPanels: panels(user) });
  },
  clearSession() {
    save(sessionKey, null, true);
    set({ ...reset(), token: null, user: null, modelPanels: {} });
  },
  setSoI(soiHID, soiName) {
    if (get().soiHID === soiHID) {
      set({ soiName });
      return true;
    }
    if (dirty(get())) return false;
    set({
      soiHID,
      soiName,
      selectedNodeHID: null,
      drawerOpen: false,
      tabs: get().tabs.map((t) => ({ ...t, soiHID, focusNodeHID: null, focusNodeLabel: null })),
    });
    return true;
  },
  openTool(slug, opts = {}) {
    const s = get(),
      manifest = getToolManifest(slug);
    if (manifest?.adminOnly && !s.user?.isAdmin) return s.activeTabId;
    const old = s.tabs.find(
      (t) =>
        t.slug === slug &&
        (slug === "workspace" ||
          (!opts.newTab &&
            (!opts.focusNodeHID || opts.focusNodeHID === t.focusNodeHID) &&
            opts.launchMode === t.launchMode)),
    );
    if (old) {
      s.setActiveTab(old.id);
      return old.id;
    }
    const { newTab, ...focus } = opts;
    const tab = {
      id: crypto.randomUUID(),
      slug,
      soiHID: s.soiHID,
      title: manifest?.name ?? "Workspace",
      ...focus,
    };
    set({ tabs: [...s.tabs, tab], activeTabId: tab.id });
    return tab.id;
  },
  closeTab(id) {
    const s = get();
    if (id === main.id || !s.tabs.some((t) => t.id === id) || dirty(s)) return false;
    const tabs = s.tabs.filter((t) => t.id !== id);
    const activeTabId = s.activeTabId === id ? (s.splitTabId ?? tabs.at(-1)!.id) : s.activeTabId;
    set({
      tabs,
      activeTabId,
      splitTabId: s.splitTabId === id || s.splitTabId === activeTabId ? null : s.splitTabId,
    });
    return true;
  },
  setActiveTab(id) {
    const s = get();
    if (s.tabs.some((t) => t.id === id))
      set({ activeTabId: id, splitTabId: s.splitTabId === id ? s.activeTabId : s.splitTabId });
  },
  toggleSplit(id) {
    const s = get();
    if (s.splitTabId && (!id || id === s.splitTabId)) {
      set({ splitTabId: null });
      return;
    }
    const tab =
      s.tabs.find((t) => t.id !== s.activeTabId && t.id === id) ?? s.tabs.find((t) => t.id !== s.activeTabId);
    set({ splitTabId: tab?.id ?? null });
  },
  async popOutTab(id) {
    const s = get(),
      tab = s.tabs.find((t) => t.id === id);
    if (!tab || dirty(s) || typeof window === "undefined") return false;
    const context = { tab, soiName: s.soiName };
    if (desktop) await desktop.invoke("pop_out", { context, session: { token: s.token, user: s.user } });
    else {
      // Same-origin child inherits sessionStorage. No bearer in the URL.
      save("sstpa.v3.popout", context, true);
      try {
        if (!window.open(location.pathname + "?popout=1", "_blank", "popup")) return false;
      } finally {
        save("sstpa.v3.popout", null, true);
      }
    }
    return true;
  },
  setSelectedNode(selectedNodeHID) {
    if (!dirty(get())) set({ selectedNodeHID });
  },
  openDrawer(hid) {
    if (dirty(get()) && get().selectedNodeHID !== hid) return false;
    set({ selectedNodeHID: hid, drawerOpen: true });
    return true;
  },
  closeDrawer() {
    if (get().hasUnsavedChanges) return false;
    set({ drawerOpen: false, selectedNodeHID: null });
    return true;
  },
  setStagedEdits(stagedEdits) {
    if (get().modelTextEditActive) return false;
    const hasUnsavedChanges = Object.values(stagedEdits).some((v) => Array.isArray(v) && v.length > 0);
    set({ stagedEdits, hasUnsavedChanges });
    return true;
  },
  clearStagedEdits() {
    set({ stagedEdits: {}, hasUnsavedChanges: false });
  },
  setModelTextEditActive(active) {
    if (active && get().hasUnsavedChanges) return false;
    set({ modelTextEditActive: active });
    return true;
  },
  sidebarCollapsed: false,
  toggleSidebar() {
    set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed }));
  },
  setSidebarCollapsed(sidebarCollapsed) {
    set({ sidebarCollapsed });
  },
  modelPanels: panels(session?.user ?? null),
  setModelPanel(slug, patch) {
    const s = get(),
      panel = { ...(s.modelPanels[slug] ?? defaultModelPanel(slug)), ...patch };
    const modelPanels = { ...s.modelPanels, [slug]: panel };
    save(prefs(s.user), modelPanels);
    set({ modelPanels });
  },
  theme: read<Theme>("sstpa.v3.theme", "system"),
  setTheme(theme) {
    save("sstpa.v3.theme", theme);
    set({ theme });
  },
  setCommandPaletteOpen(commandPaletteOpen) {
    set({ commandPaletteOpen });
  },
  toast(message, kind = "info") {
    const id = crypto.randomUUID();
    set((s) => ({ toasts: [...s.toasts, { id, message, kind }] }));
    return id;
  },
  dismissToast(id) {
    set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
  },
}));
type Popout = { tab: WorkspaceTab; soiName: string };
function restore(context: Popout) {
  const s = useWorkspaceStore.getState(),
    t = context.tab;
  s.setSoI(t.soiHID, context.soiName);
  s.openTool(t.slug, {
    title: t.title,
    focusNodeHID: t.focusNodeHID,
    focusNodeLabel: t.focusNodeLabel,
    launchMode: t.launchMode,
  });
}
if (typeof window !== "undefined" && new URLSearchParams(location.search).has("popout")) {
  const context = read<Popout | null>("sstpa.v3.popout", null, true);
  if (context) restore(context);
}
export const sessionReady = desktop
  ?.invoke<{ session?: Session; context?: Popout } | null>("take_session")
  .then((data) => {
    if (data?.session) useWorkspaceStore.getState().setSession(data.session.token, data.session.user);
    if (data?.context) restore(data.context);
  })
  .catch(() => useWorkspaceStore.getState().toast("Could not receive the desktop session.", "error"));
export const shutdownWorkspace = () => desktop?.invoke("shutdown");
