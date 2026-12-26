import type { ModelLanguage } from "@/types/models";

/** Reserved words from SysML v2.0 §8.2.2.1.2 and KerML 1.0 §8.2.2.6. */
const SYSML = `about abstract accept action actor after alias all allocate allocation analysis and as assert assign
assume at attribute bind binding by calc case comment concern connect connection constant constraint crosses decide
def default defined dependency derived do doc else end entry enum event exhibit exit expose false filter first flow
for fork frame from hastype if implies import in include individual inout interface istype item join language library
locale loop merge message meta metadata nonunique not null objective occurrence of or ordered out package parallel
part perform port private protected public redefines ref references render rendering rep require requirement return
satisfy send snapshot specializes stakeholder standard state subject subsets succession terminate then timeslice to
transition true until use variant variation verification verify via view viewpoint when while xor`;

const KERML = `about abstract alias all and as assign assoc behavior binding bool by chains class classifier comment
composite conjugate conjugates conjugation connector datatype default dependency derived differences disjoining
disjoint doc else end expr false feature featured featuring filter first flow for from function hastype if intersects
implies import in inout interaction inv inverse inverting istype language member metaclass metadata multiplicity
namespace nonunique not null of or ordered out package portion predicate private protected public readonly redefines
redefinition references rep return specialization specializes step struct subclassifier subset subsets subtype
succession then to true type typed typing unions xor library standard`;

const KEYWORDS: Record<ModelLanguage, ReadonlySet<string>> = {
  SYSML: new Set(SYSML.split(/\s+/)),
  KERML: new Set(KERML.split(/\s+/)),
};

export type TokenKind =
  | "plain"
  | "keyword"
  | "metadata"
  | "shortname"
  | "name"
  | "string"
  | "number"
  | "comment"
  | "operator";

export interface Token {
  kind: TokenKind;
  text: string;
}

const TOKEN = new RegExp(
  [
    /(?<comment>\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*)/,
    /(?<shortname><\s*(?:'(?:\\.|[^'\\\n])*'|[A-Za-z_]\w*)\s*>)/,
    /(?<string>"(?:\\.|[^"\\\n])*"?)/,
    /(?<name>'(?:\\.|[^'\\\n])*'?)/,
    /(?<metadata>[#@][A-Za-z_]\w*)/,
    /(?<word>[A-Za-z_]\w*)/,
    /(?<number>\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/,
    /(?<operator>::>|:>>|:>|::|[=<>:*+\-/^~|&!?.]+)/,
  ]
    .map((part) => part.source)
    .join("|"),
  "g",
);

/** Tokens per line. Block comments may span lines, so the whole text is scanned once. */
export function tokenizeLines(text: string, language: ModelLanguage): Token[][] {
  const keywords = KEYWORDS[language];
  const lines: Token[][] = [[]];
  const push = (kind: TokenKind, value: string) => {
    const parts = value.split("\n");
    parts.forEach((part, index) => {
      if (index > 0) lines.push([]);
      if (part) lines[lines.length - 1].push({ kind, text: part });
    });
  };

  let position = 0;
  for (const match of text.matchAll(TOKEN)) {
    if (match.index > position) push("plain", text.slice(position, match.index));
    const groups = match.groups as Record<string, string | undefined>;
    const [group] = Object.keys(groups).filter((key) => groups[key] !== undefined);
    const kind: TokenKind = group === "word" ? (keywords.has(match[0]) ? "keyword" : "plain") : (group as TokenKind);
    push(kind, match[0]);
    position = match.index + match[0].length;
  }
  if (position < text.length) push("plain", text.slice(position));
  return lines;
}
