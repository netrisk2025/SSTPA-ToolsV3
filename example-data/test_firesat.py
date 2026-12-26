import json
import unittest
from graphlib import CycleError
from firesat.model import build
from validate_firesat import validate, REFERENCE


class FireSatIntegrity(unittest.TestCase):
    def setUp(self):
        self.graph = build()
        self.refs = json.loads(REFERENCE.read_text())

    def edge(self, kind):
        return next(e for e in self.graph["relationships"] if e["type"] == kind)

    def test_baseline(self):
        validate(self.graph, self.refs)

    def test_missing_reference(self):
        self.edge("REFERENCES")["targetId"] = "NIST_800_53_R5:unknown"
        with self.assertRaises(ValueError):
            validate(self.graph, self.refs)

    def test_illegal_transition(self):
        self.edge("TRANSITIONS_TO")["targetId"] = "ST_2_1"
        with self.assertRaises(ValueError):
            validate(self.graph, self.refs)

    def test_dag_cycle(self):
        e = self.edge("SUBORDINATE_TO")
        self.graph["relationships"].append(
            dict(e, sourceId=e["targetId"], targetId=e["sourceId"])
        )
        with self.assertRaises(CycleError):
            validate(self.graph, self.refs)

    def test_trace_derivation(self):
        entity = next(n for n in self.graph["nodes"] if n["id"] == "EL_1.1.2_2")
        entity["properties"]["SecurityLevel"] = 1
        with self.assertRaises(ValueError):
            validate(self.graph, self.refs)

    def test_invalid_environment_gate(self):
        self.edge("AT_RELATES_TO")["properties"]["LogicOperator"] = "OR"
        with self.assertRaises(ValueError):
            validate(self.graph, self.refs)

    def test_invalid_state_gate(self):
        edge = next(
            e
            for e in self.graph["relationships"]
            if e["type"] == "AT_RELATES_TO" and e["targetId"].startswith("ST_")
        )
        edge["properties"]["LogicOperator"] = "AND"
        with self.assertRaises(ValueError):
            validate(self.graph, self.refs)
