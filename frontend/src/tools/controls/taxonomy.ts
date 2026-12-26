import { useQueries } from "@tanstack/react-query";
import { useMemo } from "react";
import type { ReferenceNode } from "@/types/models";
import { api } from "@/api/client";
import { compareReference, referenceKey, splitReferenceKey, useFramework } from "../reference/referenceData";

/** CREF tiers, SRS §6.5.17.5A. */
export const TIERS = ["strategic", "structural", "technique", "approach"] as const;
export type Tier = (typeof TIERS)[number];
export const TIER_LABEL: Record<Tier, string> = {
  strategic: "Strategic Principle",
  structural: "Structural Principle",
  technique: "Technique",
  approach: "Approach",
};
const TIER_TYPE: Record<Tier, RegExp> = {
  strategic: /StrategicDesignPrinciple$/,
  structural: /StructuralDesignPrinciple$/,
  technique: /Technique$/,
  approach: /Approach$/,
};
const DOWN = /_GUIDES$|_USES_TECHNIQUE$|_HAS_APPROACH$/;

export interface Taxonomy {
  tiers: Record<Tier, ReferenceNode[]>;
  csa: ReferenceNode[];
  /** NIST SP 800-53 item by ExternalID. */
  nist: (controlId: string) => ReferenceNode | undefined;
  nistItems: ReferenceNode[];
  overlays: ReferenceNode[];
  find: (key: string) => ReferenceNode | undefined;
  /** CREF hierarchy steps between reference keys. */
  children: (key: string) => string[];
  parents: (key: string) => string[];
  /** Mapped CSA or NIST ExternalIDs, sorted. */
  mapped: (key: string, framework: "CSA" | "NIST_800_53_R5") => string[];
  /** CREF Approaches that map to a CSA. */
  approachesOf: (csaKey: string) => ReferenceNode[];
  isLoading: boolean;
  error: Error | null;
}

/** CREF, CSA and NIST Reference Data joined by their reference relationships. */
export function useTaxonomy(): Taxonomy {
  const cref = useFramework("CREF");
  const csa = useFramework("CSA");
  const nist = useFramework("NIST_800_53_R5");
  const cnssi = useFramework("CNSSI_1253");
  const items = useMemo(() => [...cref.items, ...csa.items], [cref.items, csa.items]);
  const details = useQueries({
    queries: items.map((node) => ({
      queryKey: ["reference", "node", node.externalId, node.frameworkName],
      queryFn: () => api.reference.node(node.externalId, node.frameworkName),
      staleTime: Infinity,
    })),
    combine: (results) => ({
      data: results.map((result) => result.data),
      pending: results.some((result) => result.isPending),
      error: results.find((result) => result.error)?.error ?? null,
    }),
  });
  return useMemo(() => {
    const outgoing = new Map<string, Array<{ type: string; targetId: string }>>();
    const parents = new Map<string, string[]>();
    items.forEach((node, at) => {
      const edges = details.data[at]?.outgoing ?? [];
      outgoing.set(referenceKey(node), edges);
      for (const edge of edges)
        if (DOWN.test(edge.type)) parents.set(edge.targetId, [...(parents.get(edge.targetId) ?? []), referenceKey(node)]);
    });
    const find = (key: string) => cref.byKey.get(key) ?? csa.byKey.get(key) ?? nist.byKey.get(key);
    const mapped = (key: string, framework: string) =>
      (outgoing.get(key) ?? [])
        .map((edge) => splitReferenceKey(edge.targetId))
        .filter((target) => target.framework === framework)
        .map((target) => target.externalId)
        .sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
    const tier = (name: Tier) => cref.items.filter((node) => TIER_TYPE[name].test(node.externalType)).sort(compareReference);
    const approaches = tier("approach");
    return {
      tiers: { strategic: tier("strategic"), structural: tier("structural"), technique: tier("technique"), approach: approaches },
      csa: csa.items.filter((node) => /^CSA-\d+$/.test(node.externalId)).sort(compareReference),
      nist: (controlId) => nist.byKey.get(`NIST_800_53_R5:${controlId}`),
      nistItems: nist.items.filter((node) => /^NIST_(Control|Enhancement)$/.test(node.externalType)).sort(compareReference),
      overlays: cnssi.items.filter((node) => /Overlay/.test(node.externalType)).sort(compareReference),
      find,
      children: (key) => (outgoing.get(key) ?? []).filter((edge) => DOWN.test(edge.type)).map((edge) => edge.targetId),
      parents: (key) => parents.get(key) ?? [],
      mapped,
      approachesOf: (csaKey) => approaches.filter((node) => mapped(referenceKey(node), "CSA").includes(splitReferenceKey(csaKey).externalId)),
      isLoading: cref.isLoading || csa.isLoading || nist.isLoading || details.pending,
      error: cref.error ?? csa.error ?? nist.error ?? cnssi.error ?? details.error,
    };
  }, [items, details, cref, csa, nist, cnssi]);
}
