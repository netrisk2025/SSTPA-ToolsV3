import type { CoreNode, CoreRelationship } from "@/types/models";

export type DrawerValue = string | number | boolean | null;

/** One property row. The domain layer decides what is editable and its options. */
export interface DrawerField {
  key: string;
  label: string;
  section: "id" | "description" | "type";
  /** Property group within Type Properties, e.g. `Criticality`. */
  group?: string;
  kind: "text" | "multiline" | "integer" | "number" | "boolean" | "enum" | "datetime" | "json";
  /** Current value, with any staged edit applied. */
  value: unknown;
  options?: string[];
  editable: boolean;
  staged?: boolean;
  error?: string | null;
}

export interface DrawerRelationshipItem {
  relationship: CoreRelationship;
  /** The node at the far end; null while unresolved. */
  node: CoreNode | null;
  outOfSoI: boolean;
  staged?: "added" | "removed" | "updated";
  /** Relationship properties, e.g. `TransitionKind`, `Trigger`. */
  fields?: DrawerField[];
}

export interface DrawerRelationshipGroup {
  id: string;
  /** Relationship type, e.g. `HAS_REQUIREMENT`. */
  type: string;
  direction: "outgoing" | "incoming";
  items: DrawerRelationshipItem[];
  canAdd?: boolean;
  canAssociate?: boolean;
  canRemove?: boolean;
}

/** Staged delta, computed by the domain layer or a backend dry run. */
export interface CommitPreview {
  creates: number;
  updates: number;
  deletes: number;
  relCreates: number;
  relUpdates?: number;
  relDeletes: number;
  /** One line per change. */
  items: string[];
  orphans: CoreNode[];
  peerOwners: Array<{ owner: string; hids: string[] }>;
  warnings: string[];
}
