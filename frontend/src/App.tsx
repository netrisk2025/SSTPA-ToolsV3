import { useCallback, useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/api/client";
import {
  useBootstrapStatus,
  useCapabilities,
  useCommitMutation,
  useExampleResetMutation,
  useHealth,
  useHierarchy,
  useModelCommitMutation,
  useModelText,
  useNodeDetail,
  useProduct,
  useSearch,
  useSoIGraph,
  useUnreadCount,
} from "@/api/queries";
import { NODE_SCHEMA, PRIMARY_SECTIONS, REL_SCHEMA, nodePropertyFields } from "@/domain/schema";
import { TOOL_MANIFESTS, getToolManifest } from "@/domain/manifests";
import { downloadText } from "@/domain/sysmlFormat";
import { sessionReady, shutdownWorkspace, useWorkspaceStore, type WorkspaceTab } from "@/store/useWorkspaceStore";
import type {
  CommitRequest,
  CoreNode,
  ModelLanguage,
  ModelValidateResponse,
  NodeLabel,
  ToolID,
  ToolLaunchContext,
  ToolSlug,
} from "@/types/models";
import { WorkspaceShell } from "@/components/shell/WorkspaceShell";
import { TopBar, type BackendStatus } from "@/components/shell/TopBar";
import { Sidebar } from "@/components/shell/Sidebar";
import { TabBar } from "@/components/shell/TabBar";
import { CommandPalette } from "@/components/shell/CommandPalette";
import { LoginScreen } from "@/components/shell/LoginScreen";
import { MainArchitectureView, type ArchitectureSection } from "@/components/workspace/MainArchitectureView";
import {
  DataDrawer,
  type CommitPreview,
  type DrawerRelationshipGroup,
  type DrawerValue,
} from "@/components/drawer/DataDrawer";
import { ModelTextPanel } from "@/components/model/ModelTextPanel";
import { Button, ConfirmDialog, Input, Modal, Select, SplitPane, ToastStack } from "@/components/ui/Primitives";
import { TOOL_REGISTRY } from "@/tools/registry";

const getNotation = (label: NodeLabel) => NODE_SCHEMA[label];

function parseBackendAddress(): string {
  const base = typeof window !== "undefined" ? window.__SSTPA_BACKEND_URL__ : undefined;
  if (base) {
    try {
      const u = new URL(base);
      return u.host;
    } catch {
      return base;
    }
  }
  return typeof window !== "undefined" ? window.location.host : "127.0.0.1:8080";
}

function readPopoutParams(): { slug: ToolSlug; soi: string; focus?: string; mode?: string } | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const slug = params.get("popout") as ToolSlug | null;
  if (!slug || (slug !== "workspace" && !(slug in TOOL_REGISTRY))) return null;
  return {
    slug,
    soi: params.get("soi") ?? "",
    focus: params.get("focus") ?? undefined,
    mode: params.get("mode") ?? undefined,
  };
}

export function App() {
  const qc = useQueryClient();
  const [ready, setReady] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const token = useWorkspaceStore((s) => s.token);
  const user = useWorkspaceStore((s) => s.user);
  const setSession = useWorkspaceStore((s) => s.setSession);
  const clearSession = useWorkspaceStore((s) => s.clearSession);

  const soiHID = useWorkspaceStore((s) => s.soiHID);
  const soiName = useWorkspaceStore((s) => s.soiName);
  const setSoI = useWorkspaceStore((s) => s.setSoI);

  const tabs = useWorkspaceStore((s) => s.tabs);
  const activeTabId = useWorkspaceStore((s) => s.activeTabId);
  const splitTabId = useWorkspaceStore((s) => s.splitTabId);
  const openTool = useWorkspaceStore((s) => s.openTool);
  const closeTab = useWorkspaceStore((s) => s.closeTab);
  const setActiveTab = useWorkspaceStore((s) => s.setActiveTab);
  const toggleSplit = useWorkspaceStore((s) => s.toggleSplit);
  const popOutTab = useWorkspaceStore((s) => s.popOutTab);

  const selectedNodeHID = useWorkspaceStore((s) => s.selectedNodeHID);
  const drawerOpen = useWorkspaceStore((s) => s.drawerOpen);
  const openDrawer = useWorkspaceStore((s) => s.openDrawer);
  const closeDrawer = useWorkspaceStore((s) => s.closeDrawer);
  const hasUnsavedChanges = useWorkspaceStore((s) => s.hasUnsavedChanges);
  const setStagedEdits = useWorkspaceStore((s) => s.setStagedEdits);
  const clearStagedEdits = useWorkspaceStore((s) => s.clearStagedEdits);
  const modelTextEditActive = useWorkspaceStore((s) => s.modelTextEditActive);
  const setModelTextEditActive = useWorkspaceStore((s) => s.setModelTextEditActive);

  const sidebarCollapsed = useWorkspaceStore((s) => s.sidebarCollapsed);
  const setSidebarCollapsed = useWorkspaceStore((s) => s.setSidebarCollapsed);
  const theme = useWorkspaceStore((s) => s.theme);
  const setTheme = useWorkspaceStore((s) => s.setTheme);
  const commandPaletteOpen = useWorkspaceStore((s) => s.commandPaletteOpen);
  const setCommandPaletteOpen = useWorkspaceStore((s) => s.setCommandPaletteOpen);
  const toasts = useWorkspaceStore((s) => s.toasts);
  const toast = useWorkspaceStore((s) => s.toast);
  const dismissToast = useWorkspaceStore((s) => s.dismissToast);
  const modelPanels = useWorkspaceStore((s) => s.modelPanels);
  const setModelPanel = useWorkspaceStore((s) => s.setModelPanel);

  // Sync theme to document root
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "system") {
      delete root.dataset.theme;
    } else {
      root.dataset.theme = theme;
    }
  }, [theme]);

  // Wait for Tauri session pipe if desktop
  useEffect(() => {
    let active = true;
    Promise.resolve(sessionReady).finally(() => {
      if (active) setReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  // Global Cmd+K / Ctrl+K shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandPaletteOpen(!useWorkspaceStore.getState().commandPaletteOpen);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setCommandPaletteOpen]);

  const popout = useMemo(() => readPopoutParams(), []);

  // Public & authenticated queries
  const bootstrapStatus = useBootstrapStatus();
  const health = useHealth();
  const capabilities = useCapabilities();
  const product = useProduct();
  const hierarchy = useHierarchy("hierarchy", true);
  const soiGraph = useSoIGraph(soiHID || null, 2);
  const nodeDetail = useNodeDetail(drawerOpen ? selectedNodeHID : null);
  const unread = useUnreadCount();

  // Command palette search
  const [paletteQuery, setPaletteQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  useEffect(() => {
    const id = window.setTimeout(() => setDebouncedQuery(paletteQuery.trim()), 180);
    return () => window.clearTimeout(id);
  }, [paletteQuery]);
  const paletteSearch = useSearch(debouncedQuery, { limit: 40 });

  // Auto-select default FireSat Fire Detection Payload (SYS_1.1.2_0) or first System
  const systems = useMemo(() => hierarchy.data?.systems ?? [], [hierarchy.data]);
  useEffect(() => {
    if (!token || !systems.length) return;
    if (popout?.soi) {
      const match = systems.find((s) => s.hid === popout.soi);
      if (match && soiHID !== match.hid) {
        setSoI(match.hid, match.name);
      }
      return;
    }
    if (!soiHID || !systems.some((s) => s.hid === soiHID)) {
      const preferred = systems.find((s) => s.hid === "SYS_1.1.2_0") ?? systems[0];
      if (preferred) setSoI(preferred.hid, preferred.name);
    }
  }, [token, systems, soiHID, setSoI, popout]);

  const currentSoI = useMemo(
    () => systems.find((s) => s.hid === soiHID) ?? soiGraph.data?.soi ?? null,
    [systems, soiHID, soiGraph.data],
  );

  // Compute SoI ancestry and children from hierarchy
  const { ancestors, parentSystem, childSystems } = useMemo(() => {
    const hNodes = hierarchy.data?.nodes ?? [];
    const hRels = hierarchy.data?.relationships ?? [];
    const byId = new Map<string, CoreNode>();
    for (const n of [...hNodes, ...systems]) {
      byId.set(n.uuid, n);
      byId.set(n.hid, n);
    }
    if (hierarchy.data?.project) {
      byId.set(hierarchy.data.project.uuid, hierarchy.data.project);
      byId.set(hierarchy.data.project.hid, hierarchy.data.project);
    }
    // Map System -> parent System (via Component-[:PARENTS]->System or Project-[:HAS_SYSTEM]->System)
    const parentSysOf = new Map<string, CoreNode>();
    const childrenOf = new Map<string, CoreNode[]>();
    for (const r of hRels) {
      if (r.type === "PARENTS" && r.targetLabel === "System") {
        const comp = byId.get(r.sourceId) ?? byId.get(r.sourceHID);
        const child = byId.get(r.targetId) ?? byId.get(r.targetHID);
        if (comp && child) {
          const owning = systems.find((s) => s.hid === comp.soiHID);
          if (owning) {
            parentSysOf.set(child.hid, owning);
            const list = childrenOf.get(owning.hid) ?? [];
            if (!list.some((x) => x.hid === child.hid)) list.push(child);
            childrenOf.set(owning.hid, list);
          }
        }
      }
    }
    const anc: CoreNode[] = [];
    if (currentSoI) {
      let cur: CoreNode | undefined = parentSysOf.get(currentSoI.hid);
      const seen = new Set<string>([currentSoI.hid]);
      while (cur && !seen.has(cur.hid)) {
        seen.add(cur.hid);
        anc.unshift(cur);
        cur = parentSysOf.get(cur.hid);
      }
      if (hierarchy.data?.project) {
        anc.unshift(hierarchy.data.project);
      }
    }
    return {
      ancestors: anc,
      parentSystem: currentSoI ? (parentSysOf.get(currentSoI.hid) ?? null) : null,
      childSystems: currentSoI ? (childrenOf.get(currentSoI.hid) ?? []) : systems.filter((s) => !parentSysOf.has(s.hid)),
    };
  }, [hierarchy.data, systems, currentSoI]);

  // Backend status badge
  const backendStatus = useMemo<BackendStatus>(() => {
    const address = parseBackendAddress();
    if (health.isLoading && !health.data) return { address, state: "connecting" };
    if (health.isError) return { address, state: "disconnected" };
    if (health.data?.status === "DEGRADED") return { address, state: "degraded" };
    return { address, state: "connected" };
  }, [health.isLoading, health.isError, health.data]);

  // Mutations
  const commitMut = useCommitMutation();
  const resetMut = useExampleResetMutation();
  const modelCommitMut = useModelCommitMutation();
  const [modelValidating, setModelValidating] = useState(false);

  // Auth handlers
  const handleLogin = useCallback(
    async ({ userName, password }: { userName: string; password: string }) => {
      setAuthBusy(true);
      setAuthError(null);
      try {
        const res = await api.auth.login({ userName, password });
        setSession(res.token, res.user);
        await qc.invalidateQueries();
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : "Sign in failed");
      } finally {
        setAuthBusy(false);
      }
    },
    [setSession, qc],
  );

  const handleBootstrap = useCallback(
    async (input: { userName: string; displayName: string; email: string; password: string }) => {
      setAuthBusy(true);
      setAuthError(null);
      try {
        await api.auth.bootstrap(input);
        const res = await api.auth.login({ userName: input.userName, password: input.password });
        setSession(res.token, res.user);
        await qc.invalidateQueries();
      } catch (err) {
        setAuthError(err instanceof Error ? err.message : "Bootstrap failed");
      } finally {
        setAuthBusy(false);
      }
    },
    [setSession, qc],
  );

  const handleSignOut = useCallback(async () => {
    try {
      await api.auth.logout();
    } catch {
      /* ignore logout errors */
    }
    clearSession();
    qc.clear();
  }, [clearSession, qc]);

  const handleShutdown = useCallback(async () => {
    toast("Shutting down workspace…", "info");
    try {
      await api.auth.logout();
    } catch {
      /* ignore */
    }
    await shutdownWorkspace();
    clearSession();
  }, [clearSession, toast]);

  const handleResetExample = useCallback(async () => {
    await resetMut.mutateAsync();
    clearStagedEdits();
    closeDrawer();
    toast("FireSat example restored", "success");
  }, [resetMut, clearStagedEdits, closeDrawer, toast]);

  // Data Drawer state
  const [drawerWidth, setDrawerWidth] = useState(380);
  const [draftProps, setDraftProps] = useState<Record<string, DrawerValue>>({});
  const [pendingRemovals, setPendingRemovals] = useState<string[]>([]);
  const [confirmingCommit, setConfirmingCommit] = useState(false);
  const [commitPreview, setCommitPreview] = useState<CommitPreview | null>(null);
  const [commitError, setCommitError] = useState<string | null>(null);

  // Reset local drawer draft when switching selected node
  useEffect(() => {
    setDraftProps({});
    setPendingRemovals([]);
    setConfirmingCommit(false);
    setCommitPreview(null);
    setCommitError(null);
    clearStagedEdits();
  }, [selectedNodeHID, drawerOpen, clearStagedEdits]);

  const drawerNode = nodeDetail.data?.node ?? null;
  const drawerDirty = Object.keys(draftProps).length > 0 || pendingRemovals.length > 0;

  useEffect(() => {
    if (drawerDirty && drawerNode) {
      setStagedEdits({
        toolId: "sstpa.main",
        soiHID,
        updateNodes: Object.keys(draftProps).length > 0 ? [{ id: drawerNode.hid, properties: draftProps }] : [],
        deleteRelationships: pendingRemovals.map((id) => ({ id })),
      });
    } else if (!drawerDirty && hasUnsavedChanges) {
      clearStagedEdits();
    }
  }, [drawerDirty, drawerNode, draftProps, pendingRemovals, soiHID, setStagedEdits, clearStagedEdits, hasUnsavedChanges]);

  const drawerOutOfSoI = Boolean(
    drawerNode &&
      soiHID &&
      drawerNode.soiHID &&
      drawerNode.soiHID !== soiHID &&
      drawerNode.label !== "Project" &&
      drawerNode.label !== "Sandbox",
  );

  const isPureAdmin = Boolean(user && user.role === "ADMIN");
  const drawerReadOnly = drawerOutOfSoI || isPureAdmin || modelTextEditActive;

  const soiNodesById = useMemo(() => {
    const map = new Map<string, CoreNode>();
    for (const n of soiGraph.data?.nodes ?? []) {
      map.set(n.uuid, n);
      map.set(n.hid, n);
    }
    for (const n of hierarchy.data?.nodes ?? []) {
      map.set(n.uuid, n);
      map.set(n.hid, n);
    }
    return map;
  }, [soiGraph.data, hierarchy.data]);

  const drawerFields = useMemo(() => {
    if (!drawerNode) return [];
    const outgoing = nodeDetail.data?.outgoing ?? [];
    const traced = outgoing.some(
      (r) =>
        (r.type === "HOLDS" || r.type === "TRANSPORTS" || r.type === "USES") &&
        (r.properties.TraceStatus === "CURRENT" || r.properties.TraceStatus == null),
    );
    return nodePropertyFields(
      drawerNode,
      { traced, semanticLeaf: true, controlsTool: false, readOnly: drawerReadOnly },
      draftProps,
    );
  }, [drawerNode, nodeDetail.data, drawerReadOnly, draftProps]);

  const drawerRelationships = useMemo<DrawerRelationshipGroup[]>(() => {
    if (!drawerNode || !nodeDetail.data) return [];
    const outGroups = new Map<string, DrawerRelationshipGroup>();
    const inGroups = new Map<string, DrawerRelationshipGroup>();

    for (const rule of REL_SCHEMA) {
      if (rule.sources.includes(drawerNode.label) && rule.type !== "AT_RELATES_TO") {
        if (!outGroups.has(rule.type)) {
          outGroups.set(rule.type, {
            id: `out:${rule.type}`,
            type: rule.type,
            direction: "outgoing",
            items: [],
            canAdd: !drawerReadOnly && rule.targets.some((t) => t !== "Reference"),
            canAssociate: !drawerReadOnly,
            canRemove: !drawerReadOnly,
          });
        }
      }
    }

    for (const r of nodeDetail.data.outgoing) {
      let grp = outGroups.get(r.type);
      if (!grp) {
        grp = {
          id: `out:${r.type}`,
          type: r.type,
          direction: "outgoing",
          items: [],
          canAdd: false,
          canAssociate: false,
          canRemove: !drawerReadOnly && r.type !== "AT_RELATES_TO",
        };
        outGroups.set(r.type, grp);
      }
      const target = soiNodesById.get(r.targetId) ?? soiNodesById.get(r.targetHID) ?? null;
      grp.items.push({
        relationship: r,
        node: target,
        outOfSoI: Boolean(target?.soiHID && soiHID && target.soiHID !== soiHID),
        staged: pendingRemovals.includes(r.id) ? "removed" : undefined,
      });
    }

    for (const r of nodeDetail.data.incoming) {
      let grp = inGroups.get(r.type);
      if (!grp) {
        grp = {
          id: `in:${r.type}`,
          type: r.type,
          direction: "incoming",
          items: [],
          canAdd: false,
          canAssociate: false,
          canRemove: false,
        };
        inGroups.set(r.type, grp);
      }
      const source = soiNodesById.get(r.sourceId) ?? soiNodesById.get(r.sourceHID) ?? null;
      grp.items.push({
        relationship: r,
        node: source,
        outOfSoI: Boolean(source?.soiHID && soiHID && source.soiHID !== soiHID),
      });
    }

    return [
      ...[...outGroups.values()].filter((g) => g.items.length > 0 || g.canAdd),
      ...inGroups.values(),
    ];
  }, [drawerNode, nodeDetail.data, drawerReadOnly, soiNodesById, soiHID, pendingRemovals]);

  const buildDrawerCommitRequest = useCallback((): CommitRequest | null => {
    if (!drawerNode) return null;
    return {
      toolId: "sstpa.main",
      soiHID,
      updateNodes: Object.keys(draftProps).length > 0 ? [{ id: drawerNode.hid, properties: draftProps }] : [],
      deleteRelationships: pendingRemovals.map((id) => ({ id })),
    };
  }, [drawerNode, soiHID, draftProps, pendingRemovals]);

  const handleRequestCommit = useCallback(async () => {
    const req = buildDrawerCommitRequest();
    if (!req || !drawerNode) return;
    setCommitError(null);
    const items: string[] = [];
    for (const [k, v] of Object.entries(draftProps)) {
      items.push(`${drawerNode.hid}.${k} = ${v === null ? "Null" : String(v)}`);
    }
    for (const id of pendingRemovals) {
      items.push(`Remove relationship ${id}`);
    }
    const peerOwners =
      user && drawerNode.owner && drawerNode.owner !== user.userName && drawerNode.owner !== "SSTPA Tools"
        ? [{ owner: drawerNode.owner, hids: [drawerNode.hid] }]
        : [];
    let warnings: string[] = [];
    try {
      const dry = await commitMut.mutateAsync({ ...req, dryRun: true });
      warnings = dry.warnings ?? [];
    } catch (err) {
      setCommitError(err instanceof Error ? err.message : "Validation failed");
    }
    setCommitPreview({
      creates: 0,
      updates: Object.keys(draftProps).length > 0 ? 1 : 0,
      deletes: 0,
      relCreates: 0,
      relDeletes: pendingRemovals.length,
      items,
      orphans: [],
      peerOwners,
      warnings,
    });
    setConfirmingCommit(true);
  }, [buildDrawerCommitRequest, drawerNode, draftProps, pendingRemovals, user, commitMut]);

  const handleConfirmCommit = useCallback(async () => {
    const req = buildDrawerCommitRequest();
    if (!req) return;
    setCommitError(null);
    try {
      const res = await commitMut.mutateAsync(req);
      setDraftProps({});
      setPendingRemovals([]);
      setConfirmingCommit(false);
      setCommitPreview(null);
      clearStagedEdits();
      const note =
        res.notifications.messagesGenerated > 0
          ? ` (${res.notifications.messagesGenerated} owner notification${res.notifications.messagesGenerated === 1 ? "" : "s"} sent)`
          : "";
      toast(`Committed${note}`, "success");
    } catch (err) {
      setCommitError(err instanceof Error ? err.message : "Commit failed");
    }
  }, [buildDrawerCommitRequest, commitMut, clearStagedEdits, toast]);

  // Quick Add Node / Associate / Delete modals for MainArchitectureView & DataDrawer
  const [addModal, setAddModal] = useState<{
    parentId: string;
    parentLabel: string;
    relType: string;
    label: NodeLabel;
    name: string;
    shortDescription: string;
  } | null>(null);
  const [assocModal, setAssocModal] = useState<{
    source: CoreNode;
    relType: string;
    targetHID: string;
    candidates: CoreNode[];
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CoreNode | null>(null);
  const [modalBusy, setModalBusy] = useState(false);

  const openAddFromSection = useCallback(
    (section: ArchitectureSection) => {
      if (!currentSoI) return;
      let parentId = currentSoI.hid;
      let parentLabel = currentSoI.name;
      if (section.label === "Security") {
        const persp = (soiGraph.data?.nodes ?? []).find((n) => n.label === "Perspective");
        if (persp) {
          parentId = persp.hid;
          parentLabel = persp.name;
        }
      }
      setAddModal({
        parentId,
        parentLabel,
        relType: section.relType,
        label: section.label,
        name: "",
        shortDescription: "",
      });
    },
    [currentSoI, soiGraph.data],
  );

  const openAddRelated = useCallback((source: CoreNode, relType: string) => {
    const rule = REL_SCHEMA.find((r) => r.type === relType && r.sources.includes(source.label));
    const targetLabel = (rule?.targets.find((t) => t !== "Reference") ?? "Component") as NodeLabel;
    setAddModal({
      parentId: source.hid,
      parentLabel: `${source.hid} ${source.name}`,
      relType,
      label: targetLabel,
      name: "",
      shortDescription: "",
    });
  }, []);

  const openAssociate = useCallback(
    (source: CoreNode, relType: string) => {
      const rule = REL_SCHEMA.find((r) => r.type === relType && r.sources.includes(source.label));
      const allowed = new Set(rule?.targets ?? []);
      const pool = [...(soiGraph.data?.nodes ?? []), ...(hierarchy.data?.nodes ?? [])];
      const seen = new Set<string>();
      const candidates = pool.filter((n) => {
        if (n.hid === source.hid || seen.has(n.hid)) return false;
        if (!allowed.has(n.label)) return false;
        if (!rule?.crossSoI && n.soiHID && source.soiHID && n.soiHID !== source.soiHID) return false;
        seen.add(n.hid);
        return true;
      });
      setAssocModal({
        source,
        relType,
        targetHID: candidates[0]?.hid ?? "",
        candidates,
      });
    },
    [soiGraph.data, hierarchy.data],
  );

  const submitAddNode = useCallback(async () => {
    if (!addModal || !addModal.name.trim()) return;
    setModalBusy(true);
    try {
      const props: Record<string, unknown> = { Name: addModal.name.trim() };
      if (addModal.shortDescription.trim()) props.ShortDescription = addModal.shortDescription.trim();
      const res = await commitMut.mutateAsync({
        toolId: "sstpa.main",
        soiHID,
        createNodes: [
          {
            tempId: "$1",
            label: addModal.label,
            parentId: addModal.parentId,
            parentRelType: addModal.relType,
            properties: props,
          },
        ],
      });
      const created = res.createdNodes[0];
      setAddModal(null);
      if (created) openDrawer(created.hid);
      toast(`Created ${created?.hid ?? addModal.label}`, "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Create failed", "error");
    } finally {
      setModalBusy(false);
    }
  }, [addModal, commitMut, soiHID, openDrawer, toast]);

  const submitAssociate = useCallback(async () => {
    if (!assocModal || !assocModal.targetHID) return;
    setModalBusy(true);
    try {
      await commitMut.mutateAsync({
        toolId: "sstpa.main",
        soiHID,
        createRelationships: [
          { sourceId: assocModal.source.hid, targetId: assocModal.targetHID, type: assocModal.relType },
        ],
      });
      setAssocModal(null);
      toast(`Linked ${assocModal.relType}`, "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Associate failed", "error");
    } finally {
      setModalBusy(false);
    }
  }, [assocModal, commitMut, soiHID, toast]);

  const submitDeleteNode = useCallback(async () => {
    if (!deleteTarget) return;
    setModalBusy(true);
    try {
      await commitMut.mutateAsync({
        toolId: "sstpa.main",
        soiHID,
        deleteNodes: [{ id: deleteTarget.hid, confirmOrphans: true }],
      });
      if (selectedNodeHID === deleteTarget.hid) closeDrawer();
      setDeleteTarget(null);
      toast(`Deleted ${deleteTarget.hid}`, "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Delete failed", "error");
    } finally {
      setModalBusy(false);
    }
  }, [deleteTarget, commitMut, soiHID, selectedNodeHID, closeDrawer, toast]);

  // Workspace-level SysML/KerML Model Text Panel
  const wsModelState = modelPanels.workspace ?? {
    collapsed: true,
    width: 440,
    language: "SYSML" as ModelLanguage,
    scope: "SOI" as const,
  };
  const wsModelLang: ModelLanguage = wsModelState.language;
  const wsModelScope = wsModelState.scope === "NODESET" && selectedNodeHID ? "NODESET" : "SOI";
  const wsModelQuery = useModelText(
    wsModelLang,
    {
      scope: wsModelScope,
      soi: soiHID || undefined,
      nodes: wsModelScope === "NODESET" && selectedNodeHID ? [selectedNodeHID] : undefined,
    },
    Boolean(token && !wsModelState.collapsed && soiHID),
  );
  const [modelDraft, setModelDraft] = useState("");
  const [modelValidatedText, setModelValidatedText] = useState<string | null>(null);
  const [modelValidation, setModelValidation] = useState<ModelValidateResponse | null>(null);

  useEffect(() => {
    if (!modelTextEditActive && wsModelQuery.data) {
      setModelDraft(wsModelQuery.data);
    }
  }, [wsModelQuery.data, modelTextEditActive]);

  const handleModelModeChange = useCallback(
    (mode: "read" | "edit") => {
      if (mode === "edit") {
        if (!setModelTextEditActive(true)) {
          toast("Commit or discard canvas changes before editing model text", "warning");
          return;
        }
        setModelDraft(wsModelQuery.data ?? "");
        setModelValidation(null);
        setModelValidatedText(null);
      } else {
        setModelTextEditActive(false);
        setModelValidation(null);
        setModelValidatedText(null);
      }
    },
    [setModelTextEditActive, wsModelQuery.data, toast],
  );

  const handleModelValidate = useCallback(async () => {
    if (!soiHID) return;
    setModelValidating(true);
    try {
      const res = await api.model.validate({
        language: wsModelLang,
        text: modelDraft,
        soiHID,
        toolId: "sstpa.main",
        allowDelete: false,
      });
      setModelValidation(res);
      setModelValidatedText(modelDraft);
    } catch (err) {
      toast(err instanceof Error ? err.message : "Validation failed", "error");
    } finally {
      setModelValidating(false);
    }
  }, [soiHID, wsModelLang, modelDraft, toast]);

  const handleModelCommit = useCallback(async () => {
    if (!soiHID) return;
    await modelCommitMut.mutateAsync({
      language: wsModelLang,
      text: modelDraft,
      soiHID,
      toolId: "sstpa.main",
      allowDelete: false,
    });
    setModelTextEditActive(false);
    setModelValidation(null);
    setModelValidatedText(null);
    toast("Model text committed", "success");
  }, [soiHID, wsModelLang, modelDraft, modelCommitMut, setModelTextEditActive, toast]);

  // Unavailable tool reasons from capability discovery
  const unavailableTools = useMemo(() => {
    const feats = capabilities.data?.features ?? {};
    const map: Partial<Record<ToolID, string>> = {};
    for (const m of TOOL_MANIFESTS) {
      const missing = m.requiredBackendCapabilities.filter((c) => feats[c] === false);
      if (missing.length > 0) map[m.toolId] = `Missing capability: ${missing.join(", ")}`;
    }
    return map;
  }, [capabilities.data]);

  const handleOpenToolById = useCallback(
    (toolId: ToolID) => {
      if (toolId === "sstpa.main") {
        openTool("workspace");
        return;
      }
      const m = TOOL_MANIFESTS.find((t) => t.toolId === toolId);
      if (m) openTool(m.slug, { focusNodeHID: selectedNodeHID });
    },
    [openTool, selectedNodeHID],
  );

  const handleSelectSoIByHid = useCallback(
    (hid: string) => {
      const found = systems.find((s) => s.hid === hid);
      if (found) setSoI(found.hid, found.name);
    },
    [systems, setSoI],
  );

  const renderTabContent = useCallback(
    (tab: WorkspaceTab) => {
      if (!user) return null;
      if (tab.slug === "workspace") {
        return (
          <div style={{ display: "flex", height: "100%", minHeight: 0 }}>
            <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column" }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  padding: "8px 16px",
                  borderBottom: "1px solid var(--border-subtle)",
                  background: "var(--surface-panel)",
                }}
              >
                <span style={{ fontSize: 12, color: "var(--ink-secondary)" }}>
                  <span className="ui-mono">{currentSoI?.hid ?? "CAP_0"}</span>
                  {" · "}
                  SysML 2.0 &amp; KerML 1.0 Architecture Outline
                </span>
                <Button
                  size="sm"
                  variant={wsModelState.collapsed ? "secondary" : "primary"}
                  onClick={() => setModelPanel("workspace", { collapsed: !wsModelState.collapsed })}
                >
                  {wsModelState.collapsed ? "Show SysML / KerML" : "Hide SysML / KerML"}
                </Button>
              </div>
              <div style={{ flex: 1, minHeight: 0, overflow: "auto" }}>
                <MainArchitectureView
                  soi={currentSoI}
                  nodes={soiGraph.data?.nodes ?? []}
                  relationships={soiGraph.data?.relationships ?? []}
                  sections={PRIMARY_SECTIONS}
                  getNotation={getNotation}
                  getRelationshipOptions={(node) =>
                    REL_SCHEMA.filter(
                      (r) =>
                        r.sources.includes(node.label) &&
                        r.type !== "AT_RELATES_TO" &&
                        r.targets.some((t) => t !== "Reference"),
                    ).map((r) => ({ type: r.type, canAdd: !isPureAdmin, canAssociate: !isPureAdmin }))
                  }
                  selectedHID={selectedNodeHID}
                  loading={soiGraph.isLoading}
                  error={soiGraph.error instanceof Error ? soiGraph.error.message : null}
                  readOnly={isPureAdmin}
                  onInspect={(n) => openDrawer(n.hid)}
                  onAdd={openAddFromSection}
                  onAddRelated={openAddRelated}
                  onAssociate={openAssociate}
                  onDelete={(n) => setDeleteTarget(n)}
                />
              </div>
            </div>
            <ModelTextPanel
              open={!wsModelState.collapsed}
              onOpenChange={(open) => setModelPanel("workspace", { collapsed: !open })}
              width={wsModelState.width}
              onWidthChange={(width) => setModelPanel("workspace", { width })}
              languages={["SYSML", "KERML"]}
              language={wsModelLang}
              onLanguageChange={(language) => setModelPanel("workspace", { language })}
              scope={wsModelScope}
              onScopeChange={(scope) => setModelPanel("workspace", { scope })}
              hasSelection={Boolean(selectedNodeHID)}
              mode={modelTextEditActive ? "edit" : "read"}
              onModeChange={handleModelModeChange}
              editable={Boolean(capabilities.data?.features?.["model.translate.write"] && !isPureAdmin)}
              canvasStaging={drawerDirty}
              text={wsModelQuery.data ?? ""}
              draft={modelDraft}
              onDraftChange={setModelDraft}
              validatedText={modelValidatedText}
              loading={wsModelQuery.isLoading}
              error={wsModelQuery.error instanceof Error ? wsModelQuery.error.message : null}
              validation={modelValidation}
              validating={modelValidating}
              committing={modelCommitMut.isPending}
              onValidate={handleModelValidate}
              onCommit={handleModelCommit}
              onExport={(lang, text) =>
                downloadText(
                  text,
                  `${soiHID || "model"}-${lang.toLowerCase()}${lang === "SYSML" ? ".sysml" : ".kerml"}`,
                  "text/plain",
                )
              }
            />
          </div>
        );
      }

      const ToolComponent = TOOL_REGISTRY[tab.slug];
      const launchCtx: ToolLaunchContext = {
        user,
        soiHID: soiHID || tab.soiHID,
        soiName: soiName || currentSoI?.name || "",
        focusNodeHID: tab.focusNodeHID ?? selectedNodeHID,
        focusNodeLabel: tab.focusNodeLabel ?? drawerNode?.label ?? null,
        launchMode: tab.launchMode,
        readOnly: isPureAdmin,
      };
      return (
        <ToolComponent
          context={launchCtx}
          onOpenNode={(hid) => openDrawer(hid)}
          onOpenTool={(slug, focusHid, mode) => openTool(slug, { focusNodeHID: focusHid, launchMode: mode })}
          onSelectSoI={(hid, name) => setSoI(hid, name)}
        />
      );
    },
    [
      user,
      currentSoI,
      soiGraph.data,
      soiGraph.isLoading,
      soiGraph.error,
      selectedNodeHID,
      isPureAdmin,
      openDrawer,
      openAddFromSection,
      openAddRelated,
      openAssociate,
      wsModelState.collapsed,
      wsModelState.width,
      wsModelLang,
      wsModelScope,
      setModelPanel,
      modelTextEditActive,
      handleModelModeChange,
      capabilities.data,
      drawerDirty,
      wsModelQuery.data,
      wsModelQuery.isLoading,
      wsModelQuery.error,
      modelDraft,
      modelValidatedText,
      modelValidation,
      modelValidating,
      modelCommitMut.isPending,
      handleModelValidate,
      handleModelCommit,
      soiHID,
      soiName,
      drawerNode?.label,
      openTool,
      setSoI,
    ],
  );

  const [splitRatio, setSplitRatio] = useState(0.5);

  // Loading / Sign-in gate
  if (!ready) return null;
  if (!token || !user) {
    return (
      <LoginScreen
        mode={bootstrapStatus.data?.needsRootAdmin ? "bootstrap" : "login"}
        onLogin={handleLogin}
        onBootstrap={handleBootstrap}
        busy={authBusy}
        error={authError}
        backend={backendStatus}
        version={product.data?.version}
      />
    );
  }

  // Standalone pop-out window mode
  if (popout) {
    const popTab: WorkspaceTab = {
      id: `popout:${popout.slug}`,
      slug: popout.slug,
      title: popout.slug === "workspace" ? "Architecture" : (getToolManifest(popout.slug)?.name ?? popout.slug),
      soiHID: popout.soi || soiHID,
      focusNodeHID: popout.focus ?? null,
      launchMode: popout.mode,
    };
    return (
      <div style={{ height: "100vh", display: "flex", flexDirection: "column", background: "var(--surface-canvas)" }}>
        {renderTabContent(popTab)}
        <ToastStack toasts={toasts} onDismiss={dismissToast} />
      </div>
    );
  }

  const activeTab = tabs.find((t) => t.id === activeTabId) ?? tabs[0];
  const secondaryTab = splitTabId ? tabs.find((t) => t.id === splitTabId) ?? null : null;
  const activeToolId: ToolID =
    activeTab?.slug === "workspace"
      ? "sstpa.main"
      : (getToolManifest(activeTab?.slug ?? "navigator")?.toolId ?? "sstpa.main");

  return (
    <WorkspaceShell
      panelId="workspace-main-panel"
      topBar={
        <TopBar
          soi={currentSoI}
          ancestors={ancestors}
          systems={systems}
          onSelectSoI={handleSelectSoIByHid}
          onOpenPalette={() => setCommandPaletteOpen(true)}
          backend={backendStatus}
          unreadMessages={unread.data?.count ?? 0}
          onOpenMessages={() => openTool("messagecenter")}
          theme={theme}
          onThemeChange={setTheme}
          user={user}
          onSignOut={handleSignOut}
          onShutdown={handleShutdown}
          onResetExample={capabilities.data?.features?.["example.reset"] ? handleResetExample : undefined}
          hasStagedChanges={hasUnsavedChanges}
          product={product.data ?? null}
          health={health.data ?? null}
          capabilities={capabilities.data ?? null}
        />
      }
      sidebar={
        <Sidebar
          collapsed={sidebarCollapsed}
          onCollapsedChange={setSidebarCollapsed}
          soi={currentSoI}
          project={hierarchy.data?.project ?? null}
          parent={parentSystem}
          childSystems={childSystems}
          onSelectSoI={handleSelectSoIByHid}
          tools={TOOL_MANIFESTS}
          role={user.role}
          activeToolId={activeToolId}
          onOpenTool={handleOpenToolById}
          unavailable={unavailableTools}
          counts={{ "sstpa.messagecenter": unread.data?.count ?? 0 }}
        />
      }
      tabBar={
        <TabBar
          tabs={tabs.map((t) => ({ ...t, dirty: t.slug === "workspace" && drawerDirty }))}
          activeId={activeTab?.id ?? null}
          secondaryId={secondaryTab?.id ?? null}
          panelId="workspace-main-panel"
          onSelect={setActiveTab}
          onClose={(id) => closeTab(id)}
          splitActive={Boolean(secondaryTab)}
          onSplitChange={(split) => {
            if (!split) {
              if (splitTabId) toggleSplit(splitTabId);
              return;
            }
            const other = tabs.find((t) => t.id !== activeTab?.id);
            if (other) {
              toggleSplit(other.id);
            } else {
              const id = openTool("navigator");
              toggleSplit(id);
            }
          }}
          onPopOut={(id) => {
            void popOutTab(id);
          }}
        />
      }
      drawer={
        drawerOpen ? (
          <DataDrawer
            node={drawerNode}
            getNotation={getNotation}
            fields={drawerFields}
            relationships={drawerRelationships}
            outOfSoI={drawerOutOfSoI}
            readOnly={drawerReadOnly}
            dirty={drawerDirty}
            loading={nodeDetail.isLoading}
            error={nodeDetail.error instanceof Error ? nodeDetail.error.message : null}
            width={drawerWidth}
            onWidthChange={setDrawerWidth}
            onFieldChange={(key, value) => setDraftProps((prev) => ({ ...prev, [key]: value }))}
            onAddRelated={(group) => drawerNode && openAddRelated(drawerNode, group.type)}
            onAssociate={(group) => drawerNode && openAssociate(drawerNode, group.type)}
            onRemoveRelationship={(_group, item) =>
              setPendingRemovals((prev) =>
                prev.includes(item.relationship.id)
                  ? prev.filter((x) => x !== item.relationship.id)
                  : [...prev, item.relationship.id],
              )
            }
            onOpenNode={(n) => openDrawer(n.hid)}
            onRequestCommit={handleRequestCommit}
            confirming={confirmingCommit}
            commitPreview={commitPreview}
            committing={commitMut.isPending}
            commitError={commitError}
            onConfirmCommit={handleConfirmCommit}
            onDismissCommit={() => setConfirmingCommit(false)}
            onCancel={() => {
              setDraftProps({});
              setPendingRemovals([]);
              clearStagedEdits();
            }}
            onClose={() => closeDrawer()}
          />
        ) : null
      }
      overlays={
        <>
          <CommandPalette
            open={commandPaletteOpen}
            onClose={() => setCommandPaletteOpen(false)}
            query={paletteQuery}
            onQueryChange={setPaletteQuery}
            tools={TOOL_MANIFESTS.filter(
              (t) => !t.adminOnly || user.role === "ADMIN" || user.role === "ROOT_ADMIN",
            )}
            systems={systems}
            results={paletteSearch.data?.items ?? []}
            searching={paletteSearch.isFetching}
            searchError={paletteSearch.error instanceof Error ? paletteSearch.error.message : null}
            getNotation={getNotation}
            onOpenTool={handleOpenToolById}
            onSelectSoI={handleSelectSoIByHid}
            onSelectNode={(n) => openDrawer(n.hid)}
          />

          <Modal
            open={Boolean(addModal)}
            title={addModal ? `New ${NODE_SCHEMA[addModal.label].stereotype}` : "New Node"}
            onClose={() => !modalBusy && setAddModal(null)}
            size="sm"
            footer={
              <>
                <Button variant="ghost" onClick={() => setAddModal(null)} disabled={modalBusy}>
                  Cancel
                </Button>
                <Button variant="primary" onClick={submitAddNode} busy={modalBusy} disabled={!addModal?.name.trim()}>
                  Create
                </Button>
              </>
            }
          >
            {addModal && (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ fontSize: 12, color: "var(--ink-secondary)" }}>
                  Parent: <span className="ui-mono">{addModal.parentLabel}</span> ({addModal.relType})
                </div>
                <Input
                  label="Name"
                  value={addModal.name}
                  onChange={(e) => setAddModal({ ...addModal, name: e.target.value })}
                  autoFocus
                />
                <Input
                  label="Short Description"
                  value={addModal.shortDescription}
                  onChange={(e) => setAddModal({ ...addModal, shortDescription: e.target.value })}
                />
              </div>
            )}
          </Modal>

          <Modal
            open={Boolean(assocModal)}
            title={assocModal ? `Associate ${assocModal.relType}` : "Associate"}
            onClose={() => !modalBusy && setAssocModal(null)}
            size="sm"
            footer={
              <>
                <Button variant="ghost" onClick={() => setAssocModal(null)} disabled={modalBusy}>
                  Cancel
                </Button>
                <Button
                  variant="primary"
                  onClick={submitAssociate}
                  busy={modalBusy}
                  disabled={!assocModal?.targetHID}
                >
                  Associate
                </Button>
              </>
            }
          >
            {assocModal && (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ fontSize: 12, color: "var(--ink-secondary)" }}>
                  From <span className="ui-mono">{assocModal.source.hid}</span> ({assocModal.source.name})
                </div>
                <Select
                  label="Target"
                  value={assocModal.targetHID}
                  onChange={(e) => setAssocModal({ ...assocModal, targetHID: e.target.value })}
                  options={
                    assocModal.candidates.length > 0
                      ? assocModal.candidates.map((c) => ({
                          value: c.hid,
                          label: `${c.hid} — ${c.name} (${NODE_SCHEMA[c.label].stereotype})`,
                        }))
                      : [{ value: "", label: "No compatible targets" }]
                  }
                />
              </div>
            )}
          </Modal>

          <ConfirmDialog
            open={Boolean(deleteTarget)}
            title={deleteTarget ? `Delete ${deleteTarget.hid}` : "Delete"}
            message={
              deleteTarget
                ? `Delete ${deleteTarget.name} (${deleteTarget.hid})? WARNING: Cancel and Re-Associate any dependent nodes or they will be deleted.`
                : ""
            }
            confirmLabel="Delete"
            danger
            busy={modalBusy}
            onCancel={() => setDeleteTarget(null)}
            onConfirm={submitDeleteNode}
          />

          <ToastStack toasts={toasts} onDismiss={dismissToast} />
        </>
      }
    >
      {secondaryTab && activeTab ? (
        <SplitPane
          primary={renderTabContent(activeTab)}
          secondary={renderTabContent(secondaryTab)}
          ratio={splitRatio}
          onRatioChange={setSplitRatio}
        />
      ) : activeTab ? (
        renderTabContent(activeTab)
      ) : null}
    </WorkspaceShell>
  );
}
