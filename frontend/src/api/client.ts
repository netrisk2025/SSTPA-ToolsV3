import {
  projectGraph,
  healthPayload,
  lossPayload,
  controlsPayload,
  tracePayload,
  pathsPayload,
  controlsCommitRequest,
  goalPayload,
} from "./wire";
import type {
  UserSession,
  UserAccount,
  ImpactLevel,
  HealthPayload,
  CapabilitiesPayload,
  ProductPayload,
  NodeLabel,
  ToolID,
  CoreNode,
  CommitRequest,
  CommitResponse,
  CommitRelCreate,
  ValidationResult,
  HierarchyPayload,
  GraphPayload,
  NodeDetailPayload,
  NodeContextPayload,
  TraceCell,
  TraceMatrixPayload,
  LossTreePayload,
  LossPathsPayload,
  GsnGraphPayload,
  ControlsBaselinePayload,
  ReferenceNode,
  ReferenceFrameworkSummary,
  MessageItem,
  ModelLanguage,
  ModelValidateResponse,
} from "@/types/models";
import { desktop, sessionReady, useWorkspaceStore, type Session } from "@/store/useWorkspaceStore";

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public ruleId?: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}
export function getBaseUrl() {
  const url = typeof window !== "undefined" ? window.__SSTPA_BACKEND_URL__ : undefined;
  return url?.replace(/\/+$/, "") ?? (desktop ? "http://127.0.0.1:8080" : "");
}
export type FetchOptions = RequestInit & { responseType?: "json" | "text" | "blob"; auth?: boolean };
export async function apiFetch<T>(path: string, options: FetchOptions = {}): Promise<T> {
  if (!/^\/(?:api\/|metrics(?:$|\?))/.test(path)) throw new TypeError("Expected an API path");
  await sessionReady;
  const { responseType = "json", auth = true, ...init } = options;
  const headers = new Headers(init.headers),
    token = useWorkspaceStore.getState().token;
  if (token && auth) headers.set("Authorization", "Bearer " + token);
  if (typeof init.body === "string" && !headers.has("Content-Type"))
    headers.set("Content-Type", "application/json");
  const res = await fetch(getBaseUrl() + path, { ...init, headers, redirect: "error" });
  if (!res.ok) {
    const raw = await res.text();
    let error: { code?: string; message?: string; ruleId?: string; details?: unknown } = {};
    try {
      const obj = JSON.parse(raw);
      error = obj?.error ?? obj ?? {};
    } catch {
      /* Non-JSON proxy error. */
    }
    throw new ApiError(
      res.status,
      error.code ?? "HTTP_" + res.status,
      error.message || raw || res.statusText,
      error.ruleId,
      error.details,
    );
  }
  if (res.status === 204 || res.status === 205) return undefined as T;
  if (responseType === "blob") return (await res.blob()) as T;
  const body = await res.text();
  if (responseType === "text") return body as T;
  if (!body) return undefined as T;
  try {
    return projectGraph(JSON.parse(body)) as T;
  } catch {
    throw new ApiError(res.status, "INVALID_RESPONSE", "Expected a JSON response.");
  }
}
const id = (s: string) => {
  if (!s || s === "." || s === "..") throw new TypeError("Invalid resource identifier");
  return encodeURIComponent(s);
};
function params(q?: object) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(q ?? {})) if (value != null) search.set(key, String(value));
  return search.size ? "?" + search : "";
}
const get = <T>(path: string, q?: object, options?: FetchOptions) =>
  apiFetch<T>("/api/" + path + params(q), options);
const post = <T>(path: string, payload?: unknown, options?: FetchOptions) =>
  apiFetch<T>("/api/" + path, { method: "POST", body: JSON.stringify(payload), ...options });
const del = (path: string, q?: object) => get<void>(path, q, { method: "DELETE" });
export type Page<T> = { items: T[]; total: number };
type PageQuery = { limit?: number; offset?: number };
type Sort = { sortBy?: string; order?: "asc" | "desc" };
export type Credentials = { userName: string; password: string };
export type Registration = Credentials & Pick<UserSession, "displayName" | "email">;
export type Scope = "hierarchy" | "primary" | "full";
export type ModelQuery = {
  scope: "SOI" | "CAPABILITY" | "NODESET";
  soi?: string;
  nodes?: string[] | string;
  includeTraceHistory?: boolean;
};
export type ModelRequest = {
  language: ModelLanguage;
  text: string;
  soiHID: string;
  toolId: ToolID;
  allowDelete?: boolean;
};
export type TraceRequest = {
  soiHID: string;
  assetHID: string;
  dryRun?: boolean;
  cells: Pick<TraceCell, "entityHID" | "stateHID" | "relType" | "traceNote">[];
};
export type LossQuery = Sort & { page?: number; pageSize?: number; filter?: string };
export type LossRequest = Partial<CommitRequest> & {
  expectedVersion: number;
  view?: LossTreePayload["view"];
  metricDefinitions?: LossTreePayload["metricDefinitions"];
  analysisProfile?: LossTreePayload["analysisProfile"];
  edges?: LossTreePayload["edges"];
};
export type ControlsRequest = {
  userAdded?: string[];
  soiHID: string;
  confidentialityImpact: ImpactLevel;
  integrityImpact: ImpactLevel;
  availabilityImpact: ImpactLevel;
  categorizationRationale: string;
  overlayIds?: string[];
  overlayRationale?: string;
  selectedCSA?: ControlsBaselinePayload["survivability"]["selectedCSA"] | string[];
  survivabilityRationale?: string;
  selectedPrinciples?: string[];
  selectedTechniques?: string[];
  selectedApproaches?: ControlsBaselinePayload["resilience"]["selectedApproaches"] | string[];
  resilienceRationale?: string;
};
export type ReferenceQuery = PageQuery & { framework?: string; type?: string; parentId?: string; q?: string };
export type MessageQuery = PageQuery & Sort & { type?: MessageItem["messageType"] | ""; unreadOnly?: boolean };
export type UsersQuery = {
  showDisenrolled?: boolean;
  role?: UserAccount["role"] | "";
  status?: UserAccount["status"] | "";
  q?: string;
  page?: number;
  pageSize?: number;
};
export type ReportRequest = {
  soiHID: string;
  reportType: string;
  format: "md" | "txt" | "html" | "docx";
  includeModelAppendix?: boolean;
};
export type GoalSummary = { rootGoal: CoreNode; asset: CoreNode | null; loss: CoreNode | null; status: string };
export type ReportType = { id: string; name: string; description?: string };
export const auth = {
  bootstrapStatus: () => get<{ needsRootAdmin: boolean }>("auth/bootstrap-status", undefined, { auth: false }),
  bootstrap: (body: Registration) => post<UserSession>("auth/bootstrap", body, { auth: false }),
  login: (user: Credentials | string, password?: string) =>
    post<Session>("auth/login", typeof user === "string" ? { userName: user, password } : user, {
      auth: false,
    }),
  logout: () => post<void>("auth/logout"),
  me: () => get<UserSession>("auth/me"),
};
export const trace = {
  matrix: (soi: string, asset: string) =>
    get<TraceMatrixPayload>("trace/matrix", { soi, asset }).then(tracePayload),
  criticality: (soi: string) =>
    get<{ entity: CoreNode; sources?: CoreNode[]; assets?: Record<string, CoreNode> }[]>("trace/criticality", {
      soi,
    }).then((rows) => rows.map((row) => ({ ...row, sources: row.sources ?? Object.values(row.assets ?? {}) }))),
  commit: (request: TraceRequest) =>
    post<CommitResponse>("trace/commit", {
      ...request,
      cells: request.cells.map(({ relType, ...c }) => ({ ...c, type: relType ?? "", clear: relType === null })),
    }),
  acknowledge: (relationshipId: string) => post<void>("trace/acknowledge", { relationshipId }),
};
const lossPath = (loss: string, action: string) => "loss/" + id(loss) + "/" + action;
function lossCommitRequest({ view, metricDefinitions, analysisProfile, ...rest }: LossRequest) {
  return {
    ...rest,
    lossToolView: view,
    metricDefinitionsJSON: metricDefinitions,
    analysisProfileJSON: analysisProfile,
  };
}
export const loss = {
  tree: (hid: string) => get<LossTreePayload>(lossPath(hid, "tree")).then(lossPayload),
  autobuild: (hid: string, body?: { expectedVersion?: number; rebuild?: boolean; stateGate?: "OR" | "SAND" }) =>
    post<LossTreePayload>(lossPath(hid, "autobuild"), body ?? {}).then(lossPayload),
  validate: (hid: string) => post<Pick<LossTreePayload, "findings" | "loss">>(lossPath(hid, "validate"), {}),
  paths: (hid: string, q: LossQuery = {}) =>
    get<LossPathsPayload>(lossPath(hid, "paths"), q).then((data) => pathsPayload(data, q.page, q.pageSize)),
  commit: (hid: string, body: LossRequest) =>
    post<LossTreePayload & { commit: CommitResponse; attackTreeVersion: number }>(
      lossPath(hid, "commit"),
      lossCommitRequest(body),
    ).then((data) => data.commit),
};
export const goalkeeper = {
  list: (soi: string) =>
    get<(GoalSummary & { validation?: GsnGraphPayload["validation"] })[]>("goalkeeper/list", { soi }).then(
      (rows) =>
        rows.map((row) => ({
          ...row,
          status: row.status ?? (row.validation?.valid ? "Complete" : "Incomplete"),
          asset: row.asset ?? null,
          loss: row.loss ?? null,
        })),
    ),
  graph: (root: string) => get<GsnGraphPayload>("goalkeeper/" + id(root)).then(goalPayload),
  validate: (root: string) => post<GsnGraphPayload["validation"]>("goalkeeper/" + id(root) + "/validate", {}),
};
function generateRequest(body: Partial<ControlsRequest>) {
  return {
    ...body,
    selectedCSA: body.selectedCSA?.map((x) => (typeof x === "string" ? x : x.csaId)),
    selectedApproaches: body.selectedApproaches?.map((x) => (typeof x === "string" ? x : x.approachId)),
  };
}
export const controls = {
  baseline: (soi: string) => get<ControlsBaselinePayload>("controls/baseline", { soi }).then(controlsPayload),
  generate: (body: ControlsRequest) =>
    post<ControlsBaselinePayload>("controls/baseline/generate", generateRequest(body)).then(controlsPayload),
  expand: (body: Partial<ControlsRequest> & { soiHID: string }) =>
    post<ControlsBaselinePayload>("controls/baseline/expand", generateRequest(body)).then(controlsPayload),
  commit: (body: Partial<ControlsBaselinePayload> & { soiHID: string; expectedVersion?: number }) =>
    post<{ commit: CommitResponse }>("controls/baseline/commit", controlsCommitRequest(body)).then(
      (data) => data.commit,
    ),
};
export const reference = {
  frameworks: () =>
    get<(ReferenceFrameworkSummary & { count?: number })[]>("reference/frameworks").then((rows) =>
      rows.map((item) => ({
        ...item,
        nodeCount: item.nodeCount ?? item.count ?? 0,
        attribution: item.attribution ?? item.license,
        version: item.version ?? "",
        domain: item.domain ?? "",
      })),
    ),
  nodes: (q: ReferenceQuery = {}) => get<Page<ReferenceNode>>("reference/nodes", q),
  node: (externalId: string, framework: string) =>
    get<{
      node: ReferenceNode;
      incoming: { type: string; sourceId: string }[];
      outgoing: { type: string; targetId: string }[];
    }>("reference/nodes/" + id(externalId), { framework }),
  clone: (body: {
    soiHID?: string;
    parentRelType?: string;
    targetNodeId?: string;
    refFramework: string;
    refExternalId: string;
    createNewCoreLabel?: NodeLabel;
    parentId?: string;
    overwriteNonNull?: boolean;
  }) => post<CommitResponse>("reference/clone", body),
};
export const reports = {
  types: () => get<ReportType[]>("reports/types"),
  generate: (request: ReportRequest) => post<Blob>("reports/generate", request, { responseType: "blob" }),
};
const items = <T>(result: T[] | Page<T>) => (Array.isArray(result) ? result : result.items);
export const messages = {
  list: (q: MessageQuery = {}) => get<Page<MessageItem>>("messages", q).then(items<MessageItem>),
  unreadCount: () => get<{ count: number }>("messages/unread-count"),
  get: (messageId: string) => get<MessageItem>("messages/" + id(messageId)),
  send: (body: { recipient: string; subject: string; body: string; relatedNodeHIDs?: string[] }) =>
    post<MessageItem>("messages", body),
  reply: (messageId: string, body: string) =>
    post<MessageItem>("messages/" + id(messageId) + "/reply", { body }),
  read: (messageId: string) => post<void>("messages/" + id(messageId) + "/read"),
  delete: (messageId: string) => del("messages/" + id(messageId)),
};
export const admin = {
  users: (q: UsersQuery = {}) => get<Page<UserAccount>>("admin/users", q),
  createUser: (body: Registration & { role: UserAccount["role"]; adminPassword?: string }) =>
    post<UserAccount>("admin/users", body),
  updateUser: (
    name: string,
    body: Partial<Registration & Pick<UserAccount, "status" | "role">> & {
      adminPassword?: string;
      action?: string;
      newUserName?: string;
      newPassword?: string;
    },
  ) => post<UserAccount>("admin/users/" + id(name), body, { method: "PATCH" }),
  disenroll: (name: string, body: { confirm: true; messageDisposition?: string; toUserName?: string }) =>
    post<{ user: UserAccount; export: MessageItem[] }>("admin/users/" + id(name) + "/disenroll", body),
  ownedSummary: (name: string) =>
    get<{
      ownedNodes: number;
      sandboxes: number;
      messages: number;
      byType: Partial<Record<NodeLabel, number>>;
    }>("admin/users/" + id(name) + "/owned-summary"),
  transferOwnership: (body: { fromUserName: string; toUserName: string; nodeTypes?: NodeLabel[] }) =>
    post<{ transferred: number }>("admin/transfer-ownership", body),
  messages: (userName: string, showDeleted = false) =>
    get<Page<MessageItem>>("admin/messages", { userName, showDeleted }).then(items<MessageItem>),
  transferMessage: (messageId: string, toUserName: string) =>
    post<void>("admin/messages/" + id(messageId) + "/transfer", { toUserName }),
  restoreMessage: (messageId: string) => post<void>("admin/messages/" + id(messageId) + "/restore"),
  deleteMessage: (messageId: string, hard = false) => del("admin/messages/" + id(messageId), { hard }),
  sandboxes: (userName: string) => get<Page<CoreNode>>("admin/sandboxes", { userName }).then(items<CoreNode>),
  transferSandbox: (hid: string, toUserName: string) =>
    post<void>("admin/sandboxes/" + id(hid) + "/transfer", { toUserName }),
  deleteSandbox: (hid: string) => del("admin/sandboxes/" + id(hid)),
  status: () => get<HealthPayload>("admin/status").then(healthPayload),
};
export const model = {
  sysml: (q: ModelQuery) => get<string>("model/sysml", q, { responseType: "text" }),
  kerml: (q: ModelQuery) => get<string>("model/kerml", q, { responseType: "text" }),
  profile: () => get<string>("model/profile", undefined, { responseType: "text" }),
  validate: (body: ModelRequest, signal?: AbortSignal) =>
    post<ModelValidateResponse>("model/validate", body, { signal }),
  commit: (body: ModelRequest) => post<CommitResponse>("model/commit", body),
};
export const api = {
  auth,
  trace,
  loss,
  goalkeeper,
  controls,
  reference,
  reports,
  messages,
  admin,
  model,
  health: () => get<HealthPayload>("health").then(healthPayload),
  capabilities: () => get<CapabilitiesPayload>("capabilities"),
  product: () => get<ProductPayload>("product"),
  help: () => get<Record<string, unknown>>("help"),
  exampleReset: () => post<Record<string, number>>("example/reset"),
  metrics: () => apiFetch<string>("/metrics", { responseType: "text" }),
  hierarchy: (scope: Scope = "hierarchy", includeSandboxes = true) =>
    get<HierarchyPayload>("hierarchy", { scope, includeSandboxes }),
  soiGraph: (hid: string, depth = 2, limit = 5000, offset = 0) =>
    get<GraphPayload>("soi/" + id(hid) + "/graph", { depth, limit, offset }),
  node: (hid: string) => get<NodeDetailPayload>("nodes/" + id(hid)),
  nodesByType: (type: NodeLabel, soi: string, limit = 200, offset = 0) =>
    get<Page<CoreNode>>("nodes", { type, soi, limit, offset }),
  search: (q: string, filters: PageQuery & { type?: NodeLabel; soi?: string; exact?: boolean } = {}) =>
    get<Page<CoreNode>>("search", { q, ...filters }),
  context: (hid: string) => get<NodeContextPayload>("context/" + id(hid)),
  validateRel: (body: CommitRelCreate & { toolId: ToolID }) =>
    post<ValidationResult>("relationships/validate", body),
  commit: (body: CommitRequest) => post<CommitResponse>("commit", body),
};
export default api;
