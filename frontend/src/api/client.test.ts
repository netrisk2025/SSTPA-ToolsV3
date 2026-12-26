// @vitest-environment node
import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { api, apiFetch, ApiError } from "./client";
import { useWorkspaceStore as store } from "@/store/useWorkspaceStore";
import type { UserSession } from "@/types/models";

const user: UserSession = {
  userName: "user",
  displayName: "User",
  uuid: "001",
  email: "user@example.com",
  isAdmin: false,
  role: "USER",
};
const http = vi.fn<typeof fetch>();
function memoryStorage() {
  const data = new Map<string, string>();
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
    removeItem: (k: string) => data.delete(k),
    clear: () => data.clear(),
    toJSON: () => Object.fromEntries(data),
  };
}
beforeEach(() => {
  vi.stubGlobal("window", { sessionStorage: memoryStorage(), localStorage: memoryStorage() });
  vi.stubGlobal("fetch", http);
  store.getState().setSession("sample-token", user);
});
afterEach(() => {
  delete window.__SSTPA_BACKEND_URL__;
  store.getState().clearSession();
  window.localStorage.clear();
  http.mockReset();
  vi.unstubAllGlobals();
});

describe("backend transport", () => {
  it("adds authorization and correctly encodes path and query data", async () => {
    window.__SSTPA_BACKEND_URL__ = "http://127.0.0.1:8080/";
    http.mockResolvedValue(new Response("{}"));
    await api.reference.node("id/1", "ATT&CK");
    const [url, init] = http.mock.calls[0];
    expect(url).toBe("http://127.0.0.1:8080/api/reference/nodes/id%2F1?framework=ATT%26CK");
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer sample-token");
  });
  it("sends credentials to the login endpoint without a prior bearer", async () => {
    http.mockResolvedValue(Response.json({ token: "new", user }));
    await api.auth.login(user.userName, "test");
    const [url, init] = http.mock.calls[0];
    expect(url).toBe("/api/auth/login");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).has("Authorization")).toBe(false);
    expect(JSON.parse(String(init?.body))).toEqual({ userName: "user", password: "test" });
    await expect(apiFetch("https://example.invalid/")).rejects.toThrow();
    expect(http).toHaveBeenCalledTimes(1);
  });
  it("retains rule identifiers and structured error details", async () => {
    const error = {
      code: "INVALID_GATE",
      ruleId: "AT-1",
      message: "Inconsistent operators",
      details: ["bad gate"],
    };
    http.mockResolvedValue(Response.json({ error }, { status: 422 }));
    const result = api.loss.tree("test");
    await expect(result).rejects.toBeInstanceOf(ApiError);
    await expect(result).rejects.toMatchObject({ ...error, status: 422 });
  });
  it("accepts empty success bodies, literal model text, and binary exports", async () => {
    http
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(new Response("package test;"))
      .mockResolvedValueOnce(new Response("abcd"));
    expect(await api.auth.logout()).toBeUndefined();
    expect(
      await api.model.kerml({ soi: "x", scope: "NODESET", nodes: ["a", "b"], includeTraceHistory: false }),
    ).toBe("package test;");
    expect(http.mock.calls[1][0]).toContain("nodes=a%2Cb&includeTraceHistory=false");
    expect((await api.reports.generate({ soiHID: "x", reportType: "srtm", format: "docx" })).size).toBe(4);
  });
  it("distinguishes setting a trace from clearing it", async () => {
    http.mockResolvedValue(Response.json({}));
    await api.trace.commit({
      soiHID: "sys",
      assetHID: "asset",
      cells: [
        { entityHID: "one", stateHID: "state", relType: "HOLDS" },
        { entityHID: "two", stateHID: "state", relType: null },
      ],
    });
    expect(JSON.parse(String(http.mock.calls[0][1]?.body)).cells).toMatchObject([
      { type: "HOLDS", clear: false },
      { type: "", clear: true },
    ]);
  });
});
describe("workspace", () => {
  it("persists only the login session in sessionStorage and resets state on sign out", () => {
    expect(window.sessionStorage.getItem("sstpa.v3.session")).toContain("sample-token");
    expect(JSON.stringify(window.localStorage)).not.toContain("sample-token");
    store.getState().setSoI("s", "system");
    store.getState().clearSession();
    expect(window.sessionStorage.getItem("sstpa.v3.session")).toBeNull();
    expect(store.getState()).toMatchObject({ user: null, token: null, soiHID: "" });
  });
  it("protects unsaved changes and enforces exclusive canvas and text edits", () => {
    const s = store.getState(),
      draft = { updateNodes: [{ id: "x", properties: { Name: "new" } }] };
    s.openDrawer("x");
    expect(s.setStagedEdits(draft)).toBe(true);
    expect(s.setModelTextEditActive(true)).toBe(false);
    expect(s.openDrawer("y")).toBe(false);
    expect(s.setSoI("other", "Other")).toBe(false);
    expect(s.closeDrawer()).toBe(false);
    expect(store.getState().stagedEdits).toEqual(draft);
    s.clearStagedEdits();
    expect(s.setModelTextEditActive(true)).toBe(true);
    expect(s.setStagedEdits(draft)).toBe(false);
    expect(store.getState().hasUnsavedChanges).toBe(false);
  });
  it("keeps split tabs distinct while activating and closing tools", () => {
    const s = store.getState(),
      a = s.openTool("trace"),
      b = s.openTool("loss");
    expect(s.openTool("loss")).toBe(b);
    s.toggleSplit(a);
    s.setActiveTab(a);
    expect(store.getState()).toMatchObject({ activeTabId: a, splitTabId: b });
    s.closeTab(a);
    expect(store.getState()).toMatchObject({ activeTabId: b, splitTabId: null });
    expect(s.closeTab("workspace")).toBe(false);
    s.openTool("admin");
    expect(store.getState().activeTabId).toBe(b);
  });
  it("isolates model panel preferences by operator and tool", () => {
    const s = store.getState();
    s.setModelPanel("loss", { width: 540, collapsed: false });
    s.setSession("other", { ...user, uuid: "002" });
    expect(store.getState().modelPanels.loss).toBeUndefined();
    s.setSession("again", user);
    expect(store.getState().modelPanels.loss).toMatchObject({
      language: "KERML",
      width: 540,
      collapsed: false,
    });
    expect(store.getState().modelPanels.trace).toBeUndefined();
  });
});

describe("GraphStore response projections", () => {
  const raw = {
    label: "Asset",
    hid: "AST_1_1",
    uuid: "a1",
    soiHID: "SYS_1_0",
    properties: { Name: "Data", VersionID: "7.0", Owner: "owner" },
  };
  it("projects property bags and trace relationships without changing source values", async () => {
    const rel = {
      id: "r",
      type: "HOLDS",
      sourceId: "EL_1_1",
      targetId: raw.hid,
      properties: { TraceStateHID: "ST_1_1", TraceStatus: "CURRENT", TraceVersion: 3 },
    };
    const entity = { ...raw, hid: rel.sourceId, label: "Component" };
    http.mockResolvedValueOnce(
      Response.json({
        asset: raw,
        entities: [entity],
        states: [],
        cells: [rel],
        readiness: true,
        status: "CURRENT",
      }),
    );
    const result = await api.trace.matrix("SYS_1_0", raw.hid);
    expect(result.asset).toMatchObject({ name: "Data", properties: raw.properties, versionId: "7.0" });
    expect(result.cells[0]).toMatchObject({
      entityHID: "EL_1_1",
      stateHID: "ST_1_1",
      traceVersion: 3,
      relType: "HOLDS",
    });
    expect(result.readiness.ready).toBe(1);
  });
  it("preserves controls mapping and categorization on save", async () => {
    http.mockResolvedValueOnce(
      Response.json({
        categorization: { availabilityImpact: "LOW" },
        controls: [
          {
            ControlID: "AC-1",
            ControlName: "Access",
            Selected: true,
            SelectedBy: [],
            MappedControl: "CTRL_1_1",
            Status: "Implemented",
          },
        ],
      }),
    );
    const result = await api.controls.baseline("SYS_1_0");
    expect(result.controls[0].mappedControlHID).toBe("CTRL_1_1");
    expect(result.categorization.availability).toBe("LOW");
    http.mockResolvedValueOnce(Response.json({ commit: { commitId: "abc" } }));
    expect((await api.controls.commit({ ...result, soiHID: "SYS_1_0" })).commitId).toBe("abc");
    const body = JSON.parse(String(http.mock.calls[1][1]?.body));
    expect(body.controls[0].mappedControl).toBe("CTRL_1_1");
    expect(body.baseline.categorization.availabilityImpact).toBe("LOW");
  });
  it("reads stored metric definitions and retains the optimistic lock on writes", async () => {
    const loss = {
      ...raw,
      hid: "LOS_1_1",
      label: "Loss",
      properties: {
        MetricDefinitionsJSON: '[{"MetricName":"cost","LeafDefault":2,"ANDFormula":"SUM"}]',
        AnalysisProfileJSON: '{"mode":"scenario","scenarioBudget":20}',
      },
    };
    http.mockResolvedValueOnce(
      Response.json({ loss, nodes: [loss], edges: [], capacity: { nodes: 1 }, view: null }),
    );
    const result = await api.loss.tree(loss.hid);
    expect(result.analysisProfile.mode).toBe("SCENARIO");
    expect(result.metricDefinitions[0]).toMatchObject({
      metricName: "cost",
      leafDefault: 2,
      andFormula: "SUM",
    });
    http.mockResolvedValueOnce(Response.json({ commit: { commitId: "ok" } }));
    await api.loss.commit(loss.hid, { expectedVersion: 17, view: result.view });
    expect(JSON.parse(String(http.mock.calls[1][1]?.body))).toMatchObject({
      expectedVersion: 17,
      lossToolView: { direction: "DOWN" },
    });
  });
});
