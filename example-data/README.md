# FireSat teaching model

Run `python3 example-data/build_firesat.py` to regenerate both seed files and their digests. Run `python3 example-data/validate_firesat.py` to check the complete graph against the generator, references, and Cypher rendering. Run negative cases with `python3 -m unittest discover -s example-data`.

Start in the Fire Detection Payload at `SYS_1.1.2_0`. Follow the observation through the control loop and telemetry downlink, or follow a security trace from the two payload assets to a loss and its verification evidence. Test results and metric values are synthetic. The example creates no users, credentials, or inboxes. Administration and messaging use authenticated backend records.

The model uses stable UUIDv5 identifiers for repeatable imports. `ControlsBaseline` uses the CBL extension and a system-owned `HAS_CONTROLS_BASELINE` relationship because the supplied canonical catalog omits the baseline containment type. Serialized diagram and actor properties are portable JSON strings. Reference IDs use the framework name followed by a colon and the public identifier.
