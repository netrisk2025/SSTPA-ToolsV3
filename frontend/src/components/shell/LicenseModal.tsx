import { useMemo, useState } from "react";
import type { ProductPayload } from "@/types/models";
import { Badge, EmptyState, Input, Modal } from "../ui/Primitives";

export interface LicenseModalProps {
  open: boolean;
  product: ProductPayload | null;
  onClose: () => void;
}

export function LicenseModal({ open, product, onClose }: LicenseModalProps) {
  const [query, setQuery] = useState("");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const components = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return (product?.thirdPartyComponents ?? [])
      .map((component, index) => ({ ...component, key: `${component.name}@${component.version}@${index}` }))
      .filter((component) => !needle || `${component.name} ${component.license}`.toLowerCase().includes(needle))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [product, query]);

  const selected = components.find((component) => component.key === selectedKey) ?? components[0];

  return (
    <Modal open={open} title="Third-Party Licenses" size="lg" onClose={onClose} flush>
      <div className="shell-licenses">
        <div className="shell-licenses-list">
          <Input type="search" aria-label="Filter components" placeholder="Filter" value={query} onChange={(event) => setQuery(event.target.value)} />
          <ul>
            {components.map((component) => (
              <li key={component.key}>
                <button
                  type="button"
                  className="shell-license-row"
                  aria-current={component === selected || undefined}
                  onClick={() => setSelectedKey(component.key)}
                >
                  <span>{component.name}</span>
                  <span className="ui-mono">{component.version}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
        {selected ? (
          <article className="shell-license-detail">
            <h3>{selected.name}</h3>
            <dl className="ui-properties">
              <dt>Version</dt>
              <dd className="ui-mono">{selected.version}</dd>
              <dt>License</dt>
              <dd>
                <Badge mono>{selected.license}</Badge>
              </dd>
              <dt>Source</dt>
              <dd className="ui-mono ui-selectable">{selected.source}</dd>
              {selected.coveredSourceUrl && (
                <>
                  <dt>Covered source</dt>
                  <dd>
                    <a className="ui-link ui-mono" href={selected.coveredSourceUrl} target="_blank" rel="noreferrer">
                      {selected.coveredSourceUrl}
                    </a>
                  </dd>
                </>
              )}
            </dl>
            {selected.notice && <pre className="shell-license-notice">{selected.notice}</pre>}
          </article>
        ) : (
          <EmptyState title={product ? "No matching components" : "Product data unavailable"} />
        )}
      </div>
    </Modal>
  );
}
