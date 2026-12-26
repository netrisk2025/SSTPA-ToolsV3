import type { CapabilitiesPayload, HealthPayload, ProductPayload } from "@/types/models";
import { EmptyState, Modal } from "../ui/Primitives";

export interface AboutModalProps {
  open: boolean;
  product: ProductPayload | null;
  health?: HealthPayload | null;
  capabilities?: CapabilitiesPayload | null;
  onClose: () => void;
}

export function AboutModal({ open, product, health, capabilities, onClose }: AboutModalProps) {
  return (
    <Modal open={open} title="About" size="sm" onClose={onClose}>
      {product ? (
        <div className="shell-about">
          <img src="/sstpa-app-icon-1024.png" alt="" width={64} height={64} />
          <h3>{product.name}</h3>
          <p className="ui-mono">
            {product.version} ({product.build})
          </p>
          <dl className="ui-properties">
            <dt>Released</dt>
            <dd>{product.releaseDate}</dd>
            <dt>License</dt>
            <dd>{product.license}</dd>
            {capabilities && (
              <>
                <dt>API</dt>
                <dd className="ui-mono">{capabilities.apiVersion}</dd>
                <dt>Schema</dt>
                <dd className="ui-mono">{capabilities.schemaVersion}</dd>
              </>
            )}
            {health && (
              <>
                <dt>Store</dt>
                <dd className="ui-mono">
                  {health.storeDriver}
                  {health.neo4jVersion && ` ${health.neo4jVersion}`}
                </dd>
              </>
            )}
            <dt>Contact</dt>
            <dd className="ui-selectable">{product.ownerEmail}</dd>
          </dl>
          <p className="shell-about-copyright">{product.dataCopyright}</p>
        </div>
      ) : (
        <EmptyState title="Product data unavailable" />
      )}
    </Modal>
  );
}
