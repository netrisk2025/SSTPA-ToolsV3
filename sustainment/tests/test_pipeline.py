import json
import sys
import tarfile
import tempfile
import unittest
from pathlib import Path
from jsonschema import ValidationError

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from sstpa_sustainment import normalize, package, pipeline, validate
from sstpa_sustainment.common import (
    ATTRIBUTIONS,
    DEFAULT_VERSION as V,
    SCHEMAS,
    read,
    sha,
    write,
)

ROOT = Path(__file__).resolve().parents[1]


class PipelineTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.out = Path(temp.name)
        self.work = self.out / "work" / V
        self.bundle = pipeline.run(ROOT / "offline.yml", self.out, V, True)

    def test_determinism_attribution_and_inventory(self):
        with tarfile.open(self.bundle) as tar:
            script = tar.extractfile(f"sstpa-ref-load-{V}.cypher").read()
            self.assertEqual(script, (ROOT / "seed/reference-seed.cypher").read_bytes())
            note = tar.extractfile(f"sstpa-ref-data-{V}.md").read().decode()
            for line in ATTRIBUTIONS:
                self.assertIn("// " + line, script.decode().splitlines()[:6])
                self.assertIn(line, note)
            report = json.load(tar.extractfile("validation-report.json"))
            self.assertEqual(report["status"], "VALIDATED: PASS")
            self.assertEqual(set(report["frameworks"]), set(SCHEMAS))
            self.assertIn(b" MERGE ", script)
            self.assertNotIn(b" CREATE ", script)
            self.assertIn(b"n._ReadOnly = true", script)
        self.assertEqual(
            sha(self.bundle),
            sha(pipeline.run(ROOT / "offline.yml", self.out / "again", V, True)),
        )

    def test_invalid_inf_and_edges(self):
        inf = read(self.work / "inf" / "nist-800-53-r5.json")
        inf["nodes"][0]["properties"]["_ReadOnly"] = False
        with self.assertRaises(ValidationError):
            normalize.validate_inf(inf, "NIST_800_53_R5")
        nodes, edges = normalize.load(self.work / "inf", V)
        self.assertEqual(sum(n["label"] == "NIST_Family" for n in nodes.values()), 20)
        self.assertEqual(sum(n["label"] == "CSA_Attribute" for n in nodes.values()), 10)
        mapping = next(e for e in edges if e["type"] == "AT_MAPS_TO_ATTACK")
        mapping["targetId"] = "NIST_800_53_R5:AC-2"
        with self.assertRaises(ValueError):
            normalize.validate_edges(nodes, edges)

    def test_validation_gate(self):
        with self.assertRaises(ValueError):
            package.run(self.work, self.out, V)
        graph = self.work / "graph"
        write(next(graph.glob("*.cypher")), "changed")
        with self.assertRaises(ValueError):
            validate.run(graph, self.work / "validation", V, True)
        with self.assertRaises(ValueError):
            package.run(self.work, self.out, V, True)
