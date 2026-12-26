import type { CommitRequest } from "@/types/models";
import type { GraphIndex, PropertyDelta } from "../assets/toolkit";
import { commitRequest } from "../assets/toolkit";

export type LinkType = "VALID_IN" | "HAS_HAZARD";

/** Uncommitted changes. Every entry differs from the stored graph. */
export interface ContextDraft {
  properties: Record<string, PropertyDelta>;
  /** `type/source/target` to whether the relationship should exist. */
  links: Record<string, boolean>;
  /** Loss HID to Environment HID, or null to remove the allocation. */
  allocations: Record<string, string | null>;
}

export const EMPTY_DRAFT: Pick<ContextDraft, "links" | "allocations"> = { links: {}, allocations: {} };

const linkKey = (type: LinkType, source: string, target: string) => `${type}/${source}/${target}`;
const storedLink = (index: GraphIndex, type: LinkType, source: string, target: string) =>
  index.out(source, type).find((relationship) => relationship.targetHID === target);
export const storedEnvironment = (index: GraphIndex, loss: string): string | null => index.out(loss, "HAS_ENVIRONMENT")[0]?.targetHID ?? null;

/** Reads the graph with the staged changes applied. */
export function stagedView(index: GraphIndex, draft: Pick<ContextDraft, "links" | "allocations">) {
  return {
    linked: (type: LinkType, source: string, target: string) =>
      draft.links[linkKey(type, source, target)] ?? Boolean(storedLink(index, type, source, target)),
    changed: (type: LinkType, source: string, target: string) => linkKey(type, source, target) in draft.links,
    environmentOf: (loss: string) => (loss in draft.allocations ? draft.allocations[loss] : storedEnvironment(index, loss)),
  };
}
export type StagedView = ReturnType<typeof stagedView>;

export function setLink<T extends Pick<ContextDraft, "links">>(draft: T, index: GraphIndex, type: LinkType, source: string, target: string, present: boolean): T {
  const { [linkKey(type, source, target)]: _previous, ...links } = draft.links;
  const stored = Boolean(storedLink(index, type, source, target));
  return { ...draft, links: present === stored ? links : { ...links, [linkKey(type, source, target)]: present } };
}

export function setAllocation<T extends Pick<ContextDraft, "allocations">>(draft: T, index: GraphIndex, loss: string, environment: string | null): T {
  const { [loss]: _previous, ...allocations } = draft.allocations;
  return { ...draft, allocations: environment === storedEnvironment(index, loss) ? allocations : { ...allocations, [loss]: environment } };
}

export function contextRequest(soiHID: string, draft: ContextDraft, index: GraphIndex): CommitRequest | null {
  const createRelationships: NonNullable<CommitRequest["createRelationships"]> = [];
  const deleteRelationships: NonNullable<CommitRequest["deleteRelationships"]> = [];
  for (const [key, present] of Object.entries(draft.links)) {
    const [type, source, target] = key.split("/") as [LinkType, string, string];
    const stored = storedLink(index, type, source, target);
    if (present && !stored) createRelationships.push({ sourceId: source, targetId: target, type });
    if (!present && stored) deleteRelationships.push({ id: stored.id });
  }
  for (const [loss, environment] of Object.entries(draft.allocations)) {
    deleteRelationships.push(...index.out(loss, "HAS_ENVIRONMENT").map(({ id }) => ({ id })));
    if (environment) createRelationships.push({ sourceId: loss, targetId: environment, type: "HAS_ENVIRONMENT" });
  }
  return commitRequest(
    { toolId: "sstpa.context", soiHID },
    {
      updateNodes: Object.entries(draft.properties).map(([id, properties]) => ({ id, properties })),
      createRelationships,
      deleteRelationships,
    },
  );
}

/** One line per staged change, for the commit dialog. */
export function draftItems(draft: ContextDraft): string[] {
  return [
    ...Object.entries(draft.properties).flatMap(([hid, delta]) => Object.entries(delta).map(([key, value]) => `${hid} ${key} = ${value ?? "Null"}`)),
    ...Object.entries(draft.links).map(([key, present]) => {
      const [type, source, target] = key.split("/");
      return `${present ? "Add" : "Remove"} ${source} ${type} ${target}`;
    }),
    ...Object.entries(draft.allocations).map(([loss, environment]) => `${loss} HAS_ENVIRONMENT ${environment ?? "removed"}`),
  ];
}
