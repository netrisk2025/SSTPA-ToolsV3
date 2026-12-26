# SSTPA Tools V3 — Developer Guide

Clean-slate Model-Based System Security Engineering (MBSSE) suite implementing
the SSTPA methodology per `SSTPA Tool SRS V7.md` and
`SSTPA_Methodology_White_Paper_v17.docx`.

## Non-Negotiable Engineering Rules

1. **Zero legacy V2 code**: Build strictly from SRS V7, the extracted contracts
   in `docs/spec/`, and `/home/netrisk/Projects/SysML_Vault`. Never copy or
   reference V2 source code.
2. **Native SysML v2 / KerML 1.0 presentation**: Every Add-on Tool presents
   graph data directly in authentic SysML v2 and/or KerML 1.0 graphical and
   textual notation (via the canonical G2M/M2G translator and `SSTPAProfile`)
   rather than inventing paraphrased abstractions.
3. **Strict domain/UI boundary**:
   - Backend (`backend/`), pure domain/graph/math/translation logic
     (`frontend/src/domain/`), Docker stack (`deploy/`), Sustainment
     (`sustainment/`), and Example Data (`example-data/`) own all business
     rules, derivations, validation, and security logic.
   - UI components (`frontend/src/components/`, `frontend/src/tools/*/View.tsx`,
     `frontend/src/styles/`) own layout, visual presentation, and interaction
     only—no invented business rules, no silent fallbacks, no hardcoded mocks.
4. **Apple-minimalist aesthetic, zero AI slop**:
   - Clean neutral light/dark surfaces following system appearance, crisp
     hairlines, restrained cobalt accent (`#3448D8` / `#4F64F2`), system UI
     sans + monospace for SysML v2 / KerML 1.0 code and HIDs.
   - Concise, direct labels. No marketing buzzwords, no decorative gradients,
     no emoji icons, no tutorial hand-holding banners.
5. **Single ACID mutation path**: All Core Data mutations flow through
   `POST /api/commit` with server-side HID assignment, schema validation,
   Tool Authority enforcement, Trace supersession, and derivation recomputation.
