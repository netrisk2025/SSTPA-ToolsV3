"""Adapters for pinned releases. RawData retains all source fields."""

from .common import dump, check


class Graph:
    def __init__(self, framework, version, domain, uri, date):
        self.framework, self.version, self.domain, self.uri, self.date = (
            framework,
            version,
            domain,
            uri,
            date,
        )
        self.nodes = {}
        self.edges = []
        self.deprecated = []

    def add(self, label, key, name, raw=None, description=None, **fields):
        check(key and name, "Empty reference identifier or name")
        key = str(key)
        uid = self.framework + ":" + key
        check(uid not in self.nodes, f"Duplicate {uid}")
        text = (
            description
            or f"{name} ({key}) in {self.framework} {self.version}, {self.domain}."
        )
        p = dict(
            FrameworkName=self.framework,
            FrameworkVersion=self.version,
            FrameworkDomain=self.domain,
            ExternalID=key,
            ExternalType=label,
            Name=name,
            ShortDescription=text[:500],
            LongDescription=text,
            SourceURI=self.uri,
            ImportedAt=self.date,
            LastUpdated=self.date,
            RawData=dump(raw or dict(id=key, name=name, **fields)),
            IsDeprecated=False,
            IsRevoked=False,
            _ReadOnly=True,
        )
        p.update(fields)
        self.nodes[uid] = dict(id=uid, label=label, properties=p)
        return key

    def link(self, source, rel, target, framework=None, **props):
        self.edges.append(
            dict(
                sourceId=self.framework + ":" + source,
                type=rel,
                targetId=(framework or self.framework) + ":" + target,
                properties=props,
            )
        )

    def graph(self):
        return dict(nodes=list(self.nodes.values()), relationships=self.edges)


def nist(g, data):
    catalog = data["catalog"]
    root = g.add(
        "NIST_800_53_R5", "SP800-53", "NIST SP 800-53 Rev 5", catalog["metadata"]
    )
    for family in catalog["groups"]:
        code = family["id"].upper()
        g.add(
            "NIST_Family",
            code,
            family["title"],
            {k: v for k, v in family.items() if k != "controls"},
            FamilyCode=code,
        )
        g.link(root, "CONTAINS", code)

        def control(c, parent=None):
            if any(p.get("value") == "withdrawn" for p in c.get("props", [])):
                g.deprecated.append(c)
                return
            key = c["id"].upper()
            if "." in key:
                base, num = key.split(".")
                key = f"{base}({num})"

            def paragraphs(o):
                if o.get("prose"):
                    yield o["prose"]
                for part in o.get("parts", []):
                    yield from paragraphs(part)

            related = [
                link["href"][1:].upper()
                for link in c.get("links", [])
                if link["rel"] == "related" and link["href"].startswith("#")
            ]
            g.add(
                "NIST_Enhancement" if parent else "NIST_Control",
                key,
                c["title"],
                c,
                "\n".join(paragraphs(c)),
                FamilyID=code,
                ControlID=key,
                ParentControlID=parent,
                RelatedControls=related,
            )
            g.link(
                parent or code,
                "NIST_CONTROL_HAS_ENHANCEMENT" if parent else "NIST_FAMILY_CONTAINS",
                key,
            )
            for child in c.get("controls", []):
                control(child, key)

        for c in family["controls"]:
            control(c)
    for node in g.nodes.values():
        for key in node["properties"].get("RelatedControls", []):
            if g.framework + ":" + key in g.nodes:
                g.link(node["properties"]["ExternalID"], "NIST_RELATED_TO", key)


def atlas(g, data):
    root = g.add("ATLAS_5", "ATLAS", "MITRE ATLAS")
    for matrix in data["matrices"]:
        for i, t in enumerate(matrix["tactics"]):
            g.add(
                "AT_Tactic", t["id"], t["name"], t, t.get("description"), TacticOrder=i
            )
            g.link(root, "AT_MATRIX_HAS_TACTIC", t["id"])
        for o in matrix["techniques"]:
            key = o["id"]
            ref = o.get("ATT&CK-reference", {})
            parent = key.rsplit(".", 1)[0] if key.count(".") > 1 else None
            g.add(
                "AT_Technique",
                key,
                o["name"],
                o,
                o.get("description"),
                TacticIDs=o.get("tactics", []),
                ATTACKReference_ID=ref.get("id"),
                ATTACKReference_URL=ref.get("url"),
                IsSubTechnique=bool(parent),
                ParentTechniqueID=parent,
            )
            for tac in o.get("tactics", []):
                g.link(tac, "AT_TACTIC_CONTAINS", key)
            if parent:
                g.link(key, "AT_SUBTECHNIQUE_OF", parent)
            if ref.get("id"):
                g.link(key, "AT_MAPS_TO_ATTACK", ref["id"], "ATT&CK")
        for m in matrix["mitigations"]:
            g.add(
                "AT_Mitigation",
                m["id"],
                m["name"],
                m,
                m.get("description"),
                MLLifecycleStages=m.get("ml-lifecycle", []),
                MitigationCategories=m.get("category", []),
            )
            for t in m.get("techniques", []):
                g.link(m["id"], "AT_MITIGATES", t["id"])
    for c in data.get("case-studies", []):
        ids = [
            s["technique"]
            for s in c.get("procedure", [])
            if isinstance(s.get("technique"), str)
        ]
        g.add(
            "AT_CaseStudy",
            c["id"],
            c["name"],
            c,
            c.get("summary"),
            ReferencedTechniqueIDs=ids,
        )
        for key in set(ids):
            g.link(c["id"], "AT_CASE_USES_TECHNIQUE", key)


AK = {
    "attack-pattern": "Technique",
    "course-of-action": "Mitigation",
    "intrusion-set": "Group",
    "malware": "Software",
    "tool": "Software",
    "campaign": "Campaign",
    **{
        "x-mitre-" + k: v
        for k, v in [
            ("matrix", "Matrix"),
            ("tactic", "Tactic"),
            ("data-source", "DataSource"),
            ("data-component", "DataComponent"),
            ("detection-strategy", "DetectionStrategy"),
            ("analytic", "Analytic"),
            ("asset", "Asset"),
        ]
    },
}
EMB = {
    "vulnerability": "Vulnerability",
    "course-of-action": "CourseOfAction",
    "x-mitre-emb3d-property": "Device",
}


def stix(g, data):
    import stix2

    emb = g.framework == "EMB3D"
    root_label = (
        "EMB3D_21"
        if emb
        else "ATT_CK_" + ("ICS" if g.domain == "ics" else g.domain.title()) + "_19"
    )
    root = g.add(root_label, root_label, "MITRE " + g.framework + " " + g.domain)
    objects = {}
    keys = {}
    for o in data["objects"]:
        if o.get("revoked") or o.get("x_mitre_deprecated"):
            g.deprecated.append(o)
            continue
        if o["type"] not in (EMB if emb else AK):
            continue
        stix2.parse(o, allow_custom=True, version="2.1")
        if emb:
            key = next(
                v
                for k, v in o.items()
                if k.startswith("x_mitre_emb3d_") and k.endswith("_id")
            )
        else:
            key = next(
                (
                    r["external_id"]
                    for r in o.get("external_references", [])
                    if "external_id" in r
                ),
                o["id"],
            )
        keys[o["id"]] = key
        objects[o["id"]] = o
    tactics = {
        o["x_mitre_shortname"]: keys[k]
        for k, o in objects.items()
        if o["type"] == "x-mitre-tactic"
    }
    for uid, o in objects.items():
        key = keys[uid]
        t = o["type"]
        label = "EMB3D_" + EMB[t] if emb else "AK_" + AK[t]
        fields = dict(
            StixID=uid,
            StixType=t,
            StixCreated=o.get("created"),
            StixModified=o.get("modified"),
            StixVersion=o.get("x_mitre_version"),
            Domain=g.domain,
            Platforms=o.get("x_mitre_platforms", []),
        )
        if emb or t == "x-mitre-matrix":
            g.link(root, "CONTAINS", key)
        if t == "x-mitre-matrix":
            for ref in o["tactic_refs"]:
                if ref in keys:
                    g.link(key, "AK_MATRIX_HAS_TACTIC", keys[ref])
        if t == "attack-pattern":
            ids = [
                tactics[p["phase_name"]]
                for p in o.get("kill_chain_phases", [])
                if p["phase_name"] in tactics
            ]
            fields.update(
                TacticIDs=ids,
                IsSubTechnique=o.get("x_mitre_is_subtechnique", False),
                ParentTechniqueID=key.split(".")[0] if "." in key else None,
            )
            for tac in ids:
                g.link(tac, "AK_TACTIC_CONTAINS", key)
        if t == "x-mitre-tactic":
            fields.update(ShortName=o["x_mitre_shortname"])
        g.add(label, key, o["name"], o, o.get("description"), **fields)
    for r in data["objects"]:
        if (
            r["type"] != "relationship"
            or r.get("revoked")
            or r.get("x_mitre_deprecated")
        ):
            continue
        a, b = r["source_ref"], r["target_ref"]
        if a not in keys or b not in keys:
            continue
        kind = r["relationship_type"]
        if emb and kind == "relates-to":
            if objects[a]["type"] != "vulnerability":
                a, b = b, a
            rel = "EMB3D_RELATES_TO_DEVICE"
        elif emb:
            rel = "EMB3D_MITIGATES" if kind == "mitigates" else None
        else:
            rel = {
                "subtechnique-of": "AK_SUBTECHNIQUE_OF",
                "uses": "AK_USES_TECHNIQUE"
                if objects[b]["type"] == "attack-pattern"
                else "AK_USES_SOFTWARE",
                "mitigates": "AK_MITIGATES",
                "detects": "AK_DETECTS",
                "attributed-to": "AK_ATTRIBUTED_TO",
            }.get(kind)
        if rel:
            g.link(keys[a], rel, keys[b], RawData=dump(r))
