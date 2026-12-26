import type { CommitRequest, CoreNode } from "@/types/models";
import { assuranceLabel, assurancesOf, criticalitiesOf, CRITICALITY_KEYS, type GraphIndex } from "../assets/toolkit/graph";

/** One `(Asset, Criticality, Assurance, Environment)` combination without a Loss (§6.5.8.6). */
export interface MissingTuple {
  key: string;
  asset: CoreNode;
  criticality: string;
  assurance: string;
  environment: CoreNode;
  name: string;
  goalStatement: string;
  /** Unallocated Loss of the same Asset, Criticality and Assurance to allocate instead of creating one. */
  reuse?: CoreNode;
  /** The root Goal is already present on the Asset. */
  goalExists: boolean;
}

export interface GenerationScope {
  environment?: string;
  asset?: string;
}

const pairOf = (loss: CoreNode, criticality: string, assurance: string) =>
  loss.properties[`${criticality}Critical`] === true && loss.properties[assurance] === true;

/** Appends ` 2`, ` 3`, … until the name is unused, then reserves it. */
function uniqueName(base: string, used: Set<string>): string {
  let name = base;
  for (let suffix = 2; used.has(name); suffix++) name = `${base} ${suffix}`;
  used.add(name);
  return name;
}

export function missingTuples(index: GraphIndex, { environment, asset }: GenerationScope = {}): MissingTuple[] {
  const environments = index.list("Environment").filter((node) => !environment || node.hid === environment);
  const names = new Set(index.list("Loss").map((loss) => loss.name));
  const tuples: MissingTuple[] = [];
  for (const owner of index.list("Asset")) {
    if (asset && owner.hid !== asset) continue;
    const losses = index.targets(owner.hid, "HAS_LOSS").map((loss) => ({
      loss,
      environments: new Set(index.out(loss.hid, "HAS_ENVIRONMENT").map((relationship) => relationship.targetHID)),
    }));
    const goals = new Set(index.targets(owner.hid, "HAS_GOAL").map((goal) => goal.properties.GoalStatement));
    for (const criticality of criticalitiesOf(owner.properties)) {
      for (const assurance of assurancesOf(owner.properties)) {
        const matching = losses.filter(({ loss }) => pairOf(loss, criticality, assurance));
        const unallocated = matching.filter((item) => item.environments.size === 0).map((item) => item.loss);
        for (const target of environments) {
          if (matching.some((item) => item.environments.has(target.hid))) continue;
          const label = assuranceLabel(assurance);
          const goalStatement = `The ${criticality} of ${label} of ${owner.name} in ${target.name} is acceptable.`;
          const reuse = unallocated.shift();
          tuples.push({
            key: [owner.hid, criticality, assurance, target.hid].join("/"),
            asset: owner,
            criticality,
            assurance,
            environment: target,
            name: reuse?.name ?? uniqueName(`Compromise ${owner.name} ${criticality} ${label} in ${target.name}`, names),
            goalStatement,
            reuse,
            goalExists: goals.has(goalStatement),
          });
        }
      }
    }
  }
  return tuples;
}

/**
 * Commit delta that creates, or allocates, one Loss and root Goal per tuple.
 * The Attack Tree properties are Backend-managed and start at their defaults.
 */
export function generationDelta(tuples: MissingTuple[]): Pick<CommitRequest, "createNodes" | "createRelationships"> {
  const createNodes: NonNullable<CommitRequest["createNodes"]> = [];
  const createRelationships: NonNullable<CommitRequest["createRelationships"]> = [];
  tuples.forEach((tuple, position) => {
    const { asset, criticality, assurance, environment, name, goalStatement, reuse, goalExists } = tuple;
    const lossId = reuse?.hid ?? `$loss${position}`;
    if (!reuse) {
      const levels = CRITICALITY_KEYS.filter((key) => key.startsWith(criticality) && !key.endsWith("Critical"));
      createNodes.push({
        tempId: lossId,
        label: "Loss",
        parentId: asset.hid,
        parentRelType: "HAS_LOSS",
        properties: {
          Name: name,
          ShortDescription: `Loss of ${assuranceLabel(assurance)} of ${asset.name} (${criticality}) in the ${environment.name} environment.`,
          [`${criticality}Critical`]: true,
          ...Object.fromEntries(levels.flatMap((key) => (asset.properties[key] == null ? [] : [[key, asset.properties[key]]]))),
          [assurance]: true,
        },
      });
    }
    createRelationships.push({ sourceId: lossId, targetId: environment.hid, type: "HAS_ENVIRONMENT" });
    if (!goalExists)
      createNodes.push({
        tempId: `$goal${position}`,
        label: "GsnGoal",
        parentId: asset.hid,
        parentRelType: "HAS_GOAL",
        properties: { Name: `${name} is acceptable`, GoalStatement: goalStatement },
      });
  });
  return { createNodes, createRelationships };
}
