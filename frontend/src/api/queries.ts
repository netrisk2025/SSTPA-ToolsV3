import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  api,
  type Scope,
  type LossQuery,
  type ReferenceQuery,
  type ModelQuery,
  type MessageQuery,
  type UsersQuery,
} from "./client";
import { useWorkspaceStore } from "@/store/useWorkspaceStore";
import type { NodeLabel, ModelLanguage, CommitRequest } from "@/types/models";

const key = <T extends unknown[]>(...args: T) => args;
export const queryKeys = {
  health: () => key("health"),
  capabilities: () => key("capabilities"),
  product: () => key("product"),
  hierarchy: (scope: Scope = "hierarchy", sandboxes = true) => key("hierarchy", scope, sandboxes),
  soiGraph: (hid: string, depth = 2, limit = 5000, offset = 0) => key("graph", hid, depth, limit, offset),
  node: (hid: string) => key("node", hid),
  context: (hid: string) => key("context", hid),
  nodesByType: (type: NodeLabel, soi: string, limit = 200, offset = 0) =>
    key("nodes", type, soi, limit, offset),
  search: (q: string, filters?: Parameters<typeof api.search>[1]) => key("search", q, filters),
  traceMatrix: (soi: string, asset: string) => key("trace", soi, asset),
  lossTree: (hid: string) => key("loss", hid, "tree"),
  lossPaths: (hid: string, q: LossQuery = {}) => key("loss", hid, "paths", q),
  goalKeeperList: (soi: string) => key("goalkeeper", "list", soi),
  goalKeeper: (hid: string) => key("goalkeeper", "graph", hid),
  controlsBaseline: (soi: string) => key("controls", soi),
  referenceFrameworks: () => key("reference", "frameworks"),
  referenceNodes: (q: ReferenceQuery) => key("reference", "nodes", q),
  messages: (q: MessageQuery) => key("messages", "list", q),
  unreadCount: () => key("messages", "unread"),
  modelText: (lang: ModelLanguage, q: ModelQuery) => key("model", lang, q),
};
export const keys = queryKeys;
type Id = string | null | undefined;
function usePrivate<T>(
  queryKey: unknown[],
  queryFn: () => Promise<T>,
  enabled = true,
  refetchInterval?: number,
) {
  const uuid = useWorkspaceStore((s) => s.user?.uuid);
  return useQuery({ queryKey: [...queryKey, uuid], queryFn, enabled: !!uuid && enabled, refetchInterval });
}
export const useHealth = () =>
  useQuery({ queryKey: keys.health(), queryFn: api.health, refetchInterval: 30000, retry: 1 });
export const useCapabilities = () => useQuery({ queryKey: keys.capabilities(), queryFn: api.capabilities });
export const useProduct = () => useQuery({ queryKey: keys.product(), queryFn: api.product });
export const useBootstrapStatus = () =>
  useQuery({ queryKey: ["bootstrap"], queryFn: api.auth.bootstrapStatus });
export const useHelp = () => usePrivate(["help"], api.help);
export const useHierarchy = (scope: Scope = "hierarchy", includeSandboxes = true) =>
  usePrivate(keys.hierarchy(scope, includeSandboxes), () => api.hierarchy(scope, includeSandboxes));
export const useSoIGraph = (hid: Id, depth = 2, limit = 5000, offset = 0) =>
  usePrivate(
    keys.soiGraph(hid ?? "", depth, limit, offset),
    () => api.soiGraph(hid!, depth, limit, offset),
    !!hid,
  );
export const useNodeDetail = (hid: Id) => usePrivate(keys.node(hid ?? ""), () => api.node(hid!), !!hid);
export const useNodeContext = (hid: Id) => usePrivate(keys.context(hid ?? ""), () => api.context(hid!), !!hid);
export const useNodesByType = (type: NodeLabel, soi: Id, limit = 200, offset = 0) =>
  usePrivate(
    keys.nodesByType(type, soi ?? "", limit, offset),
    () => api.nodesByType(type, soi!, limit, offset),
    !!soi,
  );
export const useSearch = (q: string, filters?: Parameters<typeof api.search>[1]) =>
  usePrivate(keys.search(q, filters), () => api.search(q, filters), !!q.trim());
export const useTraceMatrix = (soi: Id, asset: Id) =>
  usePrivate(keys.traceMatrix(soi ?? "", asset ?? ""), () => api.trace.matrix(soi!, asset!), !!soi && !!asset);
export const useTraceCriticality = (soi: Id) =>
  usePrivate(["criticality", soi], () => api.trace.criticality(soi!), !!soi);
export const useLossTree = (hid: Id) => usePrivate(keys.lossTree(hid ?? ""), () => api.loss.tree(hid!), !!hid);
export const useLossPaths = (hid: Id, q: LossQuery = {}) =>
  usePrivate(keys.lossPaths(hid ?? "", q), () => api.loss.paths(hid!, q), !!hid);
export const useGoalKeeperList = (soi: Id) =>
  usePrivate(keys.goalKeeperList(soi ?? ""), () => api.goalkeeper.list(soi!), !!soi);
export const useGoalKeeper = (hid: Id) =>
  usePrivate(keys.goalKeeper(hid ?? ""), () => api.goalkeeper.graph(hid!), !!hid);
export const useControlsBaseline = (soi: Id) =>
  usePrivate(keys.controlsBaseline(soi ?? ""), () => api.controls.baseline(soi!), !!soi);
export const useReferenceFrameworks = () => usePrivate(keys.referenceFrameworks(), api.reference.frameworks);
export const useReferenceNodes = (q: ReferenceQuery = {}) =>
  usePrivate(keys.referenceNodes(q), () => api.reference.nodes(q));
export const useReferenceNode = (externalId: Id, framework: Id) =>
  usePrivate(
    ["reference", "node", externalId, framework],
    () => api.reference.node(externalId!, framework!),
    !!externalId && !!framework,
  );
export const useMessages = (q: MessageQuery = {}) => usePrivate(keys.messages(q), () => api.messages.list(q));
export const useMessage = (id: Id) => usePrivate(["messages", "detail", id], () => api.messages.get(id!), !!id);
export const useUnreadCount = () => usePrivate(keys.unreadCount(), api.messages.unreadCount, true, 30000);
export const useReportTypes = () => usePrivate(["reports", "types"], api.reports.types);
export function useAdminUsers(q: UsersQuery = {}) {
  const admin = useWorkspaceStore((s) => s.user?.isAdmin);
  return usePrivate(["admin", "users", q], () => api.admin.users(q), !!admin);
}
export const useModelText = (lang: ModelLanguage, q: ModelQuery, enabled = true) =>
  usePrivate(
    keys.modelText(lang, q),
    () => (lang === "SYSML" ? api.model.sysml(q) : api.model.kerml(q)),
    enabled && (q.scope === "CAPABILITY" || !!q.soi) && (q.scope !== "NODESET" || !!q.nodes?.length),
  );
export const useModelProfile = () => usePrivate(["model", "profile"], api.model.profile);

function useWrite<T, R>(mutationFn: (request: T) => Promise<R>, refresh: (request: T) => boolean = () => true) {
  const client = useQueryClient();
  return useMutation({
    mutationFn,
    retry: false,
    onSuccess: (_, request) => {
      if (refresh(request))
        void client.invalidateQueries({
          predicate: (q) => !["product", "capabilities", "reference", "help"].includes(String(q.queryKey[0])),
        });
    },
  });
}
export const useCommitMutation = () => useWrite(api.commit, (body: CommitRequest) => !body.dryRun);
export const useTraceCommitMutation = () => useWrite(api.trace.commit, (body) => !body.dryRun);
export const useLossCommitMutation = (hid: string) =>
  useWrite((body: Parameters<typeof api.loss.commit>[1]) => api.loss.commit(hid, body));
export const useControlsCommitMutation = () => useWrite(api.controls.commit);
export const useModelCommitMutation = () => useWrite(api.model.commit);
export const useExampleResetMutation = () => useWrite(api.exampleReset);
