import { tableExport } from "@/domain/sysmlFormat";
import type { CoreNode } from "@/types/models";
import { compareHid, linked, reaches, readLayout, type ModelGraph } from "../navigator/toolkit";

export const ACTOR_TYPES = ["Human", "System", "ExternalSystem", "Device", "Organization"] as const;
export type ActorType = (typeof ACTOR_TYPES)[number];

export interface Actor {
  ActorID: string;
  ActorName: string;
  ActorType: ActorType;
  ActorDescription: string;
  InterfaceHIDs: string[];
}

export function actorsOf(useCase: CoreNode): Actor[] {
  const stored = useCase.properties.ActorList;
  if (typeof stored !== "string") return [];
  try {
    const list = JSON.parse(stored);
    return Array.isArray(list) ? list.map((actor) => ({ ...actor, InterfaceHIDs: actor.InterfaceHIDs ?? [] })) : [];
  } catch {
    return [];
  }
}

export function nextActorId(actors: Actor[]) {
  const used = new Set(actors.map((actor) => actor.ActorID));
  let index = actors.length + 1;
  while (used.has(`A${index}`)) index += 1;
  return `A${index}`;
}

/** Everything drawn for one Use Case. */
export function membersOf(graph: ModelGraph, useCase: CoreNode) {
  const of = (type: string, direction: "out" | "in" = "out") => linked(graph, useCase.hid, type, direction).map(({ node }) => node);
  const interfaces = of("INVOLVES");
  const functions = of("INCLUDES");
  const requirements = [
    ...new Map(
      [...functions, ...interfaces]
        .flatMap(({ hid }) => linked(graph, hid, "HAS_REQUIREMENT"))
        .map(({ node }) => [node.hid, node] as const),
    ).values(),
  ].sort((a, b) => compareHid(a.hid, b.hid));
  return {
    actors: actorsOf(useCase),
    interfaces,
    functions,
    requirements,
    /** Use Cases that extend or include this one, drawn above it. */
    above: [...of("EXTENDS", "in"), ...of("INCLUDES_UC", "in")],
    /** Use Cases this one includes or extends, drawn below it. */
    below: [...of("INCLUDES_UC"), ...of("EXTENDS")],
  };
}
export type Members = ReturnType<typeof membersOf>;

export interface Finding {
  rule: string;
  severity: "pass" | "warning" | "error";
  /** Nodes or actors at fault. */
  subjects: Array<{ id: string; label: string }>;
  remedy?: string;
}

const filled = (value: unknown) => typeof value === "string" && value.trim() !== "";
const subject = (node: CoreNode) => ({ id: node.hid, label: node.name });
const actorSubject = (actor: Actor) => ({ id: actorNodeId(actor.ActorID), label: actor.ActorName || actor.ActorID });
export const actorNodeId = (actorId: string) => `actor:${actorId}`;

/** The nine completeness conditions of §6.5.12.9. */
export function completeness(graph: ModelGraph, useCase: CoreNode): Finding[] {
  const { actors, interfaces, functions } = membersOf(graph, useCase);
  const { properties } = useCase;
  const involved = new Set(interfaces.map((node) => node.hid));
  const bare = (nodes: CoreNode[]) => nodes.filter((node) => !linked(graph, node.hid, "HAS_REQUIREMENT").length).map(subject);
  const valueOf = (key: string) => (key === "Name" ? properties.Name ?? useCase.name : properties[key]);
  const missing = (...keys: string[]) => keys.filter((key) => !filled(valueOf(key))).map((key) => ({ id: useCase.hid, label: key }));
  const check = (rule: string, ok: boolean, remedy: string, subjects: Finding["subjects"] = []): Finding => ({
    rule,
    severity: ok ? "pass" : "warning",
    subjects: ok ? [] : subjects,
    remedy: ok ? undefined : remedy,
  });
  const text = missing("Name", "UCStatement");
  const conditions = missing("Precondition", "Postcondition");
  const flow = missing("NormalFlow");
  const detached = actors.filter((actor) => !actor.InterfaceHIDs.some((hid) => involved.has(hid))).map(actorSubject);
  const bareFunctions = bare(functions);
  const bareInterfaces = bare(interfaces);
  return [
    check("Name and UCStatement", !text.length, "Set the property", text),
    check("Actor", actors.length > 0, "Add an Actor"),
    check("Actor interacts through an involved Interface", actors.length > 0 && !detached.length, "Associate the Actor with an Interface", detached),
    check("INCLUDES a Function", functions.length > 0, "Associate or create a Function"),
    check("INVOLVES an Interface", interfaces.length > 0, "Associate or create an Interface"),
    check("Functions HAS_REQUIREMENT", functions.length > 0 && !bareFunctions.length, "Associate or create a Requirement", bareFunctions),
    check("Interfaces HAS_REQUIREMENT", interfaces.length > 0 && !bareInterfaces.length, "Associate or create a Requirement", bareInterfaces),
    check("Precondition and Postcondition", !conditions.length, "Set the property", conditions),
    check("NormalFlow", !flow.length, "Set the property", flow),
  ];
}

/** Rules of §6.5.12.17 that block Commit. */
export function hardRules(graph: ModelGraph, useCase: CoreNode): Finding[] {
  const { actors } = membersOf(graph, useCase);
  const involved = new Set(linked(graph, useCase.hid, "INVOLVES").map(({ node }) => node.hid));
  const owners = linked(graph, useCase.hid, "HAS_USECASE", "in");
  const stray = actors.filter((actor) => actor.InterfaceHIDs.some((hid) => !involved.has(hid)));
  const ids = actors.map((actor) => actor.ActorID);
  const malformed = actors.filter(
    (actor, index) => !filled(actor.ActorID) || !filled(actor.ActorName) || !ACTOR_TYPES.includes(actor.ActorType) || ids.indexOf(actor.ActorID) !== index,
  );
  const cyclic = ["EXTENDS", "INCLUDES_UC"].flatMap((type) =>
    linked(graph, useCase.hid, type)
      .filter(({ node }) => reaches(graph, node.hid, useCase.hid, type))
      .map(({ node }) => subject(node)),
  );
  const seen = new Set<string>();
  const duplicates = (graph.out.get(useCase.hid) ?? []).filter((rel) => {
    const key = `${rel.type}|${rel.targetHID}`;
    return seen.has(key) || !seen.add(key);
  });
  const check = (rule: string, faults: Finding["subjects"], remedy: string): Finding => ({
    rule,
    severity: faults.length ? "error" : "pass",
    subjects: faults,
    remedy: faults.length ? remedy : undefined,
  });
  return [
    check("Owned by exactly one Purpose", owners.length === 1 ? [] : [subject(useCase)], "Delete and recreate the Use Case"),
    check("Actor has a unique ActorID, a name and a type", malformed.map(actorSubject), "Correct the Actor"),
    check("Actor Interfaces are involved in the Use Case", stray.map(actorSubject), "Associate the Interface with the Use Case"),
    check("No EXTENDS or INCLUDES_UC cycle", cyclic, "Remove the relationship"),
    check(
      "No duplicate relationships",
      duplicates.map((rel) => ({ id: rel.targetHID, label: `${rel.type} ${rel.targetHID}` })),
      "Remove the relationship",
    ),
  ];
}

/** Persisted layout against the graph: stale entries and nodes it lacks. */
export function layoutDrift(graph: ModelGraph, useCase: CoreNode): Finding {
  const rule = "Diagram layout matches the graph";
  const { actors, interfaces, functions, above, below } = membersOf(graph, useCase);
  const present = new Map([useCase, ...interfaces, ...functions, ...above, ...below].map((node) => [node.hid, node.name]));
  const layout = readLayout(useCase.properties.UseCaseDiagramJSON);
  if (!layout) return { rule, severity: "warning", subjects: [], remedy: "No stored layout. Written on the next Commit" };
  const requirements = new Set(graph.nodes.filter((node) => node.label === "Requirement").map((node) => node.hid));
  const known = new Set(layout.nodes.map(({ hid }) => hid));
  const drawn = new Set((Array.isArray(layout.actors) ? layout.actors : []).map(({ actorId }) => actorId));
  const subjects = [
    ...layout.nodes.filter(({ hid }) => !present.has(hid) && !requirements.has(hid)).map(({ hid, label }) => ({ id: hid, label: `stale: ${label}` })),
    ...[...present].filter(([hid]) => !known.has(hid)).map(([hid, name]) => ({ id: hid, label: `not placed: ${name}` })),
    ...actors.filter((actor) => !drawn.has(actor.ActorID)).map((actor) => ({ id: actorNodeId(actor.ActorID), label: `not placed: ${actor.ActorName}` })),
  ];
  return { rule, severity: subjects.length ? "warning" : "pass", subjects, remedy: subjects.length ? "Move an element and Commit" : undefined };
}

/* ---------------------------------------------------------------- reports */

const line = (value: unknown) => (filled(value) ? String(value) : "Null");

/** Markdown summary of one Use Case (§6.5.12.18). */
export function useCaseMarkdown(graph: ModelGraph, useCase: CoreNode, level = 1): string {
  const { actors, interfaces, functions } = membersOf(graph, useCase);
  const { properties } = useCase;
  const heading = (depth: number, text: string) => `${"#".repeat(level + depth)} ${text}`;
  const requirements = (node: CoreNode) => linked(graph, node.hid, "HAS_REQUIREMENT").map((item) => item.node.hid).join(", ");
  const table = (title: string, rows: unknown[][]) => [heading(1, title), rows.length > 1 ? tableExport(rows, "md") : "None"];
  const failed = completeness(graph, useCase).filter(({ severity }) => severity !== "pass");
  return [
    heading(0, `${useCase.hid} ${useCase.name}`),
    line(properties.UCStatement),
    ...["Precondition", "Postcondition", "NormalFlow", "AlternateFlows", "ExceptionFlows"].flatMap((key) => [heading(1, key), line(properties[key])]),
    ...table("Actors", [
      ["ActorID", "ActorName", "ActorType", "Interfaces"],
      ...actors.map((actor) => [
        actor.ActorID,
        actor.ActorName,
        actor.ActorType,
        actor.InterfaceHIDs.map((hid) => `${hid} ${graph.byHid.get(hid)?.name ?? ""}`.trim()).join(", "),
      ]),
    ]),
    ...table("Interfaces", [
      ["HID", "Name", "Actors", "Requirements"],
      ...interfaces.map((node) => [
        node.hid,
        node.name,
        actors
          .filter((actor) => actor.InterfaceHIDs.includes(node.hid))
          .map((actor) => actor.ActorName)
          .join(", "),
        requirements(node),
      ]),
    ]),
    ...table("Functions", [["HID", "Name", "Requirements"], ...functions.map((node) => [node.hid, node.name, requirements(node)])]),
    heading(1, "Completion"),
    `IsComplete: ${failed.length === 0}`,
    ...(failed.length ? [failed.map(({ rule }) => `- ${rule}`).join("\n")] : []),
  ].join("\n\n");
}

export const useCaseReport = (graph: ModelGraph, soi: string, useCases: CoreNode[]) =>
  [`# Use Cases: ${soi}`, ...useCases.map((useCase) => useCaseMarkdown(graph, useCase, 2))].join("\n\n");
