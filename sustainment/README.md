# Reference sustainment

Use Python 3.12 or later on a development host. Install the local package with `python -m pip install .`. From this directory run the curated offline test or build a database-validated archive.

```sh
python -m unittest discover -s tests
sstpa-ref-pipeline --input offline.yml --output build --version 2026-07-04-v1 --offline
sstpa-ref-pipeline --input offline.yml --output build --version 2026-07-04-v1
```

The last command requires Docker and Neo4j Community with Cypher 25. Set `NEO4J_IMAGE` to a previously staged image tag on disconnected build machines. The temporary database exposes a randomly assigned Bolt port on loopback and is removed on exit. The `--offline` switch restricts acquisition to local sources and substitutes a static validation pass. Static artifacts carry that status and require explicit offline packaging. The installer build uses the database check.

The pipeline writes `work/<version>/` and `artifacts/` under the chosen output. All stages accept the same four arguments. Each option takes a value except `--dry-run`, which checks arguments and input existence without changing files.

| Command | Input | Output |
|---|---|---|
| sstpa-ref-acquire | YAML manifest or local seed JSON | work directory containing ref-archive/&lt;version&gt; |
| sstpa-ref-normalize | acquired version directory | inf directory |
| sstpa-ref-transform | inf directory | graph directory |
| sstpa-ref-validate | graph directory | validation directory |
| sstpa-ref-package | work directory containing graph and validation | artifacts directory |

A YAML source entry uses `path` relative to the manifest or an HTTPS `url` with a version path component or pinned `sha256`. Include `version`, `license`, `format`, `domain`, and `framework`. Use `release` to distinguish a framework version from a Git commit. Formats include STIX 2.1 JSON (`stix`), ATLAS YAML (`atlas`), OSCAL JSON (`oscal`) and reviewed metadata or crosswalk JSON (`graph`, see the seed for shape). Crosswalks use framework-qualified endpoint IDs. Review unresolved upstream references in `inf/unresolved.json` and retired records in `inf/deprecated.json`. Broken curated links fail validation. Execution dates are anchored to the release date for reproducible archives.

## Curated data

The checked-in example contains public identifiers, names and selected relationships. Its RawData fields preserve the selected metadata. Full source adapters retain source objects in RawData. This is a teaching subset. CREF identifiers are local, and selected CSA and resilience mappings are educational associations. The CNSSI rows capture selected Appendix D baseline marks by objective and separate privacy flags. Use the complete source for tailoring or authorization decisions.

- [ATT&CK Enterprise and ICS 19.1](https://github.com/mitre-attack/attack-stix-data), [ATLAS 5.4](https://github.com/mitre-atlas/atlas-data/tree/v5.4.0), [EMB3D 2.0.1](https://github.com/mitre/emb3d/blob/main/assets/emb3d-stix-2.0.1.json)
- [NIST SP 800-53 Rev 5 OSCAL catalog](https://github.com/usnistgov/oscal-content/tree/main/nist.gov/SP800-53/rev5/json)
- [MITRE MTR210700R1, CREF and CSA](https://www.mitre.org/sites/default/files/2024-01/PR-22-0359-Mapping-Cyber-Resiliency-to-the-CSEIG-CSA-Revision-1.pdf)
- [CNSSI 1253, 2022, Appendix D](https://rmf.org/wp-content/uploads/2022/10/CNSSI_1253_2022.pdf)
