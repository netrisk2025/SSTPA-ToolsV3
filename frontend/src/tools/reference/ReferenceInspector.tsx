import type { ReferenceNode } from "@/types/models";
import { useReferenceNode } from "@/api/queries";
import { Badge, EmptyState } from "@/components/ui/Primitives";
import { errorText } from "../loss/support/toolSupport";
import { externalRefText, splitReferenceKey } from "./referenceData";

export const LICENSED_NOTICE = "Licensed reference content — not translated (Section 3.7.2)";
const SHOWN = new Set([
  "FrameworkName",
  "FrameworkVersion",
  "FrameworkDomain",
  "ExternalID",
  "ExternalType",
  "Name",
  "ShortDescription",
  "LongDescription",
  "SourceURI",
  "IsDeprecated",
  "IsRevoked",
  "RawData",
  "_ReadOnly",
]);
const show = (value: unknown) =>
  Array.isArray(value) ? value.join(", ") : value !== null && typeof value === "object" ? JSON.stringify(value) : String(value);
const isWebUri = (uri: string) => /^https?:\/\//i.test(uri);

export function ExternalRefPreview({ node }: { node: ReferenceNode }) {
  return (
    <section className="sa-section">
      <h3>KerML annotation</h3>
      <pre className="sa-code">{externalRefText(node)}</pre>
      <p className="ui-muted">{LICENSED_NOTICE}</p>
    </section>
  );
}

/** Read-only view of one reference item and its reference edges. */
export function ReferenceInspector({
  node,
  onNavigate,
}: {
  node: ReferenceNode | null;
  onNavigate: (framework: string, externalId: string) => void;
}) {
  const detail = useReferenceNode(node?.externalId, node?.frameworkName);
  if (!node) return <EmptyState title="Select a reference item" />;
  const specific = Object.entries(node.properties).filter(
    ([key, value]) => !SHOWN.has(key) && value !== null && value !== "" && !(Array.isArray(value) && value.length === 0),
  );
  const related = [
    ...(detail.data?.outgoing ?? []).map((edge) => ({ type: edge.type, key: edge.targetId, direction: "to" })),
    ...(detail.data?.incoming ?? []).map((edge) => ({ type: edge.type, key: edge.sourceId, direction: "from" })),
  ];
  return (
    <div className="ui-selectable">
      <div className="sa-title">
        <h2>{node.name}</h2>
        <span className="ui-mono">
          {node.externalType} {node.externalId}
        </span>
      </div>
      <div className="sa-row">
        <Badge outline>Read-only</Badge>
        {node.isDeprecated && <Badge tone="warning">Deprecated</Badge>}
        {node.isRevoked && <Badge tone="error">Revoked</Badge>}
      </div>
      <section className="sa-section">
        <dl className="ui-properties">
          <dt>ExternalID</dt>
          <dd className="ui-mono">{node.externalId}</dd>
          <dt>Framework</dt>
          <dd>{node.frameworkName}</dd>
          <dt>Version</dt>
          <dd>{node.frameworkVersion || "Not stated"}</dd>
          {node.frameworkDomain && (
            <>
              <dt>Domain</dt>
              <dd>{node.frameworkDomain}</dd>
            </>
          )}
          <dt>Name</dt>
          <dd>{node.name}</dd>
          <dt>ShortDescription</dt>
          <dd>{node.shortDescription || "Null"}</dd>
          <dt>LongDescription</dt>
          <dd>{node.longDescription || "Null"}</dd>
          <dt>SourceURI</dt>
          <dd>
            {isWebUri(node.sourceUri ?? "") ? (
              <a className="ui-link" href={node.sourceUri} target="_blank" rel="noreferrer noopener">
                {node.sourceUri}
              </a>
            ) : (
              node.sourceUri || "Null"
            )}
          </dd>
        </dl>
      </section>
      {specific.length > 0 && (
        <section className="sa-section">
          <h3>Framework properties</h3>
          <dl className="ui-properties">
            {specific.map(([key, value]) => (
              <div key={key} style={{ display: "contents" }}>
                <dt>{key}</dt>
                <dd>{show(value)}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      <section className="sa-section">
        <h3>Reference relationships {detail.data && <span className="ui-count">{related.length}</span>}</h3>
        {detail.error ? (
          <p className="ui-field-error">{errorText(detail.error)}</p>
        ) : detail.isLoading ? (
          <p className="ui-muted">Loading</p>
        ) : (
          <ul className="sa-list">
            {related.map((edge, index) => {
              const { framework, externalId } = splitReferenceKey(edge.key);
              return (
                <li key={index}>
                  <span className="ui-mono ui-muted">
                    {edge.type} {edge.direction}
                  </span>
                  <button type="button" className="ui-link ui-mono" onClick={() => onNavigate(framework, externalId)}>
                    {framework === node.frameworkName ? externalId : edge.key}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <ExternalRefPreview node={node} />
    </div>
  );
}
