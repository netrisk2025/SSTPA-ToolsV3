"""Deterministic educational FireSat graph. All dates and measurements are fictional."""

import json
from collections import Counter
from uuid import uuid5, NAMESPACE_URL

PREFIX = dict(
    zip(
        "CAP SYS ENV CNN INT FUN EL PUR ST CS AST CST REQ VAL CTRL CM VER CAL PM ACT FB CP HAZ CBL LOS ATK REG G SGY CX ASM JUS SOL UC PRS SEC FF".split(),
        "Project System Environment Connection Interface SystemFunction Component Purpose State ControlStructure Asset Constraint Requirement Validation SecurityControl Countermeasure Verification ControlAlgorithm ProcessModel ControlAction Feedback ControlledProcess Hazard ControlsBaseline Loss Attack Regime GsnGoal GsnStrategy GsnContext GsnAssumption GsnJustification GsnSolution UseCase Perspective Security FunctionalFlow".split(),
        strict=True,
    )
)
NOW = "2026-07-04T00:00:00Z"
OWNER = "SSTPA Tools"
EMAIL = "examples@sstpa.invalid"
PAYLOAD = "1.1.2"
CRITICALITY = ["Safety", "Mission", "Flight", "Security"]
ASSURANCE = "Confidentiality Availability Authenticity NonRepudiation Certifiable Privacy Trustworthy".split()
TRACE = ["HOLDS", "USES", "TRANSPORTS"]
FLOW = ["PARTICIPATES_IN", "CONNECTS", "FLOWS_TO_FUNCTION", "FLOWS_TO_INTERFACE"]
VIEW = dict(centerX=450, centerY=300, zoom=1.0)


def encoded(obj):
    return json.dumps(obj, sort_keys=True, ensure_ascii=False, separators=(",", ":"))


def uid(key):
    return str(uuid5(NAMESPACE_URL, "https://sstpa.invalid/examples/firesat/" + key))


def soi(hid):
    return hid.split("_")[1]


def protection(assets):
    fields = {key: any(a[key] for a in assets) for key in ASSURANCE}
    for kind in CRITICALITY:
        level = max(
            (a[kind + "Level"] for a in assets if a[kind + "Level"] is not None),
            default=None,
        )
        fields[kind + "Critical"] = level is not None
        fields[kind + "Level"] = level
        fields[kind + "Description"] = None
    return fields


class Model:
    def __init__(self):
        self.nodes = {}
        self.rels = []
        self.sequence = Counter()

    def props(self, h):
        return self.nodes[h]["properties"]

    def name(self, h):
        return self.props(h)["Name"]

    def link(self, a, rel, b, **fields):
        if rel in FLOW:
            fields = (
                dict(
                    RelationshipNature="BOTH",
                    PhysicalType="Spacecraft data bus",
                    LogicalLayer="Layer 7: Application",
                    Protocol="CCSDS Space Packet",
                    FlowDirectionality="Unidirectional",
                    TimingClass="Per observation",
                    SecurityClass="Mission",
                    **fields,
                )
                if not fields
                else fields
            )
        self.rels.append(dict(sourceId=a, targetId=b, type=rel, properties=fields))

    def add(self, prefix, name, parent=None, rel=None, index=PAYLOAD, **fields):
        self.sequence[index, prefix] += 1
        seq = 0 if prefix == "SYS" else self.sequence[index, prefix]
        hid = "CAP_0" if prefix == "CAP" else f"{prefix}_{index}_{seq}"
        label = PREFIX[prefix]
        p = dict(
            Name=name,
            HID=hid,
            uuid=uid(hid),
            TypeName=label,
            Owner=OWNER,
            OwnerEmail=EMAIL,
            Creator=OWNER,
            CreatorEmail=EMAIL,
            Created=NOW,
            LastTouch=NOW,
            VersionID="7.0",
            ShortDescription=name,
            LongDescription=None,
        )
        if prefix in ["EL", "INT", "FUN", "CNN", "AST", "LOS", "REG"]:
            p.update(protection([]))
        if prefix == "REG":
            for k in ASSURANCE:
                del p[k]
        if label.startswith("Gsn"):
            p[label[3:] + "ID"] = seq
            p[label[3:] + "Statement"] = name
        p.update(fields)
        self.nodes[hid] = dict(id=hid, label=label, properties=p)
        if parent:
            self.link(parent, rel, hid)
        return hid

    def system(self, index, name, action, means):
        if "." in index:
            pi, num = index.rsplit(".", 1)
            parent = self.add(
                "EL",
                name,
                "SYS_" + pi + "_0",
                "HAS_ELEMENT",
                pi,
                TechnologyType=means,
                DeploymentContext=self.name("SYS_" + pi + "_0"),
            )
            if parent != f"EL_{pi}_{num}":
                raise ValueError("Component order mismatch")
        else:
            parent = "CAP_0"
        s = self.add(
            "SYS",
            name,
            parent,
            "HAS_SYSTEM" if parent == "CAP_0" else "PARENTS",
            index,
            MissionAction=action,
            MissionMeans=means,
            MissionContribution="Deliver timely and trustworthy wildfire alerts",
        )
        self.add("PUR", action, s, "REALIZES", index)
        p = self.add("PRS", name + " Perspectives", s, "HAS_PERSPECTIVE", index)
        self.add("SEC", name + " Security", p, "HAS_SECURITY", index)
        if index != PAYLOAD:
            e = self.add(
                "ENV",
                name + " Operating Environment",
                s,
                "ACTS_IN",
                index,
                Context=means,
            )
            st = self.add(
                "ST", "Operational", s, "EXHIBITS", index, StateSequence=0, Priority=1
            )
            self.link(st, "VALID_IN", e)
        return s

    def requirement(self, holder, name, text, procedure=None, parent=None):
        index = soi(holder)
        r = self.add(
            "REQ",
            name,
            holder,
            "HAS_REQUIREMENT",
            index,
            RStatement=text,
            VMethod="Test" if procedure else "Inspection",
            VStatement=procedure or "Inspect design records for assigned protection.",
            Baseline="FireSat A",
            Orphan=False,
            Barren=True,
        )
        self.link(f"PUR_{index}_1", "HAS_REQUIREMENT", r)
        if parent:
            self.link(parent, "PARENTS", r)
            self.props(parent)["Barren"] = False
        if procedure:
            self.add(
                "VER",
                name + " verification",
                r,
                "VERIFIED_BY",
                index,
                Procedure=procedure,
                VStatus="PASSED",
            )
        return r

    def diagram(self, ids):
        return dict(
            schemaVersion="7.0",
            viewport=VIEW,
            layoutTimestamp=NOW,
            nodes=[
                dict(hid=h, label=self.name(h), x=(i % 4) * 235, y=(i // 4) * 130)
                for i, h in enumerate(ids)
            ],
            edges=[
                dict(sourceId=e["sourceId"], targetId=e["targetId"], type=e["type"])
                for e in self.rels
                if e["sourceId"] in ids and e["targetId"] in ids
            ],
        )


def hierarchy(m):
    m.add(
        "CAP",
        "FireSat Capability",
        MissionAction="Detect emerging wildfires",
        MissionMeans="Spaceborne thermal imaging and ground confirmation",
        MissionContribution="Earlier response by regional fire services",
    )
    for args in [
        (
            "1",
            "Space Segment",
            "Observe fire-prone terrain",
            "Low Earth orbit constellation",
        ),
        (
            "2",
            "Ground Segment",
            "Receive and validate event packets",
            "Tracking stations and processing centers",
        ),
        (
            "3",
            "Operations Segment",
            "Plan observations and command spacecraft",
            "Mission operations console",
        ),
        (
            "4",
            "User Segment",
            "Coordinate response to verified alerts",
            "Emergency dispatch network",
        ),
        (
            "1.1",
            "FireSat Spacecraft",
            "Host and operate sensing payloads",
            "Stabilized spacecraft platform",
        ),
        (
            "1.1.1",
            "Spacecraft Bus",
            "Support instrument operation",
            "Power, attitude and timing services",
        ),
        (
            PAYLOAD,
            "Fire Detection Payload",
            "Detect and report thermal anomalies",
            "Multispectral imagery and onboard classification",
        ),
        (
            "1.1.2.1",
            "Optical Sensor Subsystem",
            "Measure infrared radiance",
            "Dual-band focal plane",
        ),
        (
            "1.1.2.2",
            "Onboard Processing Unit",
            "Classify thermal events",
            "Radiometric calibration and event filtering",
        ),
        (
            "1.1.2.3",
            "Telemetry & Encryption Module",
            "Protect detection reports",
            "Authenticated packet service",
        ),
        (
            "2.1",
            "Ground Receiving Station",
            "Ingest observation frames",
            "S-band antenna and frame decoder",
        ),
        (
            "3.1",
            "Mission Planning Center",
            "Schedule imaging windows",
            "Ephemeris and target list",
        ),
        (
            "4.1",
            "Wildfire Dispatch Center",
            "Assign response resources",
            "Operator-confirmed hotspot map",
        ),
    ]:
        m.system(*args)


def build():
    from .analysis import security

    m = Model()
    hierarchy(m)
    s = "SYS_1.1.2_0"
    purpose = "PUR_1.1.2_1"
    elems = [f"EL_{PAYLOAD}_{i}" for i in (1, 2, 3)]
    for el, surface in zip(
        elems, ["Calibration port", "Image processing queue", "Telemetry boundary"]
    ):
        m.props(el).update(
            ThreatSurface=surface,
            ReferenceAssumption="Flight configuration is frozen before launch.",
            ReferenceExposureDescription="Access is mediated by spacecraft services.",
            ReferenceApplicabilityStatement="Review during payload integration.",
        )
    orbit = m.add(
        "ENV",
        "Payload Operating Environment",
        s,
        "ACTS_IN",
        Context="Low Earth orbit with thermal cycling and intermittent ground contact.",
    )
    lab = m.add(
        "ENV",
        "Ground Integration & Test Environment",
        s,
        "ACTS_IN",
        Context="Shielded bench with a calibrated blackbody and simulated ground station.",
    )
    standby, imaging, safe, down = [
        m.add(
            "ST",
            name,
            s,
            "EXHIBITS",
            StateSequence=i,
            Priority=p,
            ResidualRiskNote=note,
        )
        for i, (name, p, note) in enumerate(
            [
                ("Standby", 3, "Retain the last confirmed pointing window."),
                ("Imaging", 1, "Cloud cover can hide small fires."),
                ("Safe Mode", 2, "Observation gaps require ground review."),
                ("Downlink", 1, "Retry deferred packets at next contact."),
            ]
        )
    ]
    for st in [standby, imaging, safe, down]:
        m.link(st, "VALID_IN", orbit)
        if st != down:
            m.link(st, "VALID_IN", lab)
    functions = [
        m.add("FUN", name, s, "HAS_FUNCTION")
        for name in [
            "Capture thermal frame",
            "Classify hotspot",
            "Authenticate detection report",
            "Schedule exposure",
            "Estimate detector health",
        ]
    ]
    ports = [
        m.add("INT", name, s, "HAS_INTERFACE")
        for name in [
            "Observation command input",
            "Detection telemetry output",
            "Detector sample output",
            "Processor sample input",
        ]
    ]
    for obj, el in zip(functions + ports, [0, 1, 2, 1, 0, 2, 2, 0, 1]):
        m.link(obj, "ALLOCATED_TO", elems[el])
    for a, b in [(3, 0), (0, 1), (1, 2), (0, 4), (4, 3)]:
        m.link(functions[a], "FLOWS_TO_FUNCTION", functions[b])
    m.link(ports[0], "CONNECTS", functions[3])
    m.link(ports[3], "CONNECTS", functions[1])
    m.link(functions[0], "FLOWS_TO_INTERFACE", ports[2])
    m.link(functions[2], "FLOWS_TO_INTERFACE", ports[1])
    ground = m.add(
        "INT", "Ground detection receiver", "SYS_2.1_0", "HAS_INTERFACE", "2.1"
    )
    command = m.add(
        "INT", "Observation command transmitter", "SYS_3.1_0", "HAS_INTERFACE", "3.1"
    )
    conns = []
    for name, a, b, payload, carrier in [
        (
            "Detection Downlink",
            ports[1],
            ground,
            "Authenticated hotspot coordinates, acquisition time and confidence",
            "S-band radio",
        ),
        (
            "Observation Uplink",
            command,
            ports[0],
            "Approved capture windows",
            "S-band radio",
        ),
        (
            "Sensor Sample Bus",
            ports[2],
            ports[3],
            "Calibrated infrared samples",
            "SpaceWire",
        ),
    ]:
        c = m.add(
            "CNN",
            name,
            s,
            "HAS_CONNECTION",
            Connection_Description="Transfer " + payload.lower(),
            ConnectionType=carrier,
            OSILayer=7,
            Protocol="CCSDS Space Packet",
            Directionality="Unidirectional",
            TimingClass="Per observation",
            SecurityClass="Mission",
            PayloadDescription=payload,
        )
        conns.append(c)
        for port in [a, b]:
            m.link(port, "PARTICIPATES_IN", c)
            m.rels[-1]["properties"]["PhysicalType"] = carrier
    constraint = m.add(
        "CST",
        "Report integrity",
        purpose,
        "HAS_CONSTRAINT",
        CStatement="Release only authenticated reports from a valid observation window.",
    )
    val = m.add(
        "VAL",
        "Dispatcher acceptance exercise",
        purpose,
        "HAS_VALIDATION",
        VMethod="Demonstration",
        VStatement="Confirm dispatchers can distinguish a verified wildfire alert from a flagged test alert.",
    )
    r0 = m.requirement(
        "EL_1_1",
        "Timely notification",
        "The spacecraft SHALL deliver a confirmed alert within one contact window.",
        "Measure elapsed time in a simulated pass.",
    )
    r1 = m.requirement(
        "EL_1.1_2",
        "Authenticated reports",
        "The payload SHALL authenticate every detection report.",
        "Verify acceptance of valid reports and rejection of altered test fixtures.",
        r0,
    )
    r2 = m.requirement(
        elems[2],
        "Frame acceptance",
        "The telemetry module SHALL withhold reports that fail authentication.",
        "Replay the approved test corpus and compare rejected frame counts.",
        r1,
    )
    m.link(conns[0], "HAS_REQUIREMENT", r2)
    m.requirement(
        "INT_1.1.2_2",
        "Report delivery",
        "The output SHALL queue validated events until ground contact.",
        "Simulate a missed pass and verify deferred delivery.",
        r1,
    )
    m.requirement(
        functions[1],
        "Sensor confidence",
        "The classifier SHALL flag uncertain detections for review.",
        "Compare flagged detections with the reference scene set.",
    )
    m.requirement(
        m.add(
            "EL",
            "Frame acceptance gate",
            "SYS_1.1.2.3_0",
            "HAS_ELEMENT",
            PAYLOAD + ".3",
        ),
        "Frame rejection",
        "The acceptance gate SHALL suppress invalid frames.",
        "Check that rejection leaves the queue unchanged.",
        r2,
    )
    cases = []
    for title, actor, actor_type, port, fs, pre, post, normal, alt, exception in [
        (
            "Report a wildfire",
            "Ground Receiving Station",
            "ExternalSystem",
            ports[1],
            functions[:3],
            "A scheduled pass covers the target.",
            "A verified event is queued for dispatch.",
            "Capture the frame, classify the hotspot and authenticate the report.",
            "Store the report until the next pass.",
            "Quarantine any report with invalid provenance.",
        ),
        (
            "Schedule an observation",
            "Mission planner",
            "Human",
            ports[0],
            functions[3:],
            "Pointing and thermal margins are valid.",
            "A capture window is reserved.",
            "Confirm the target list and schedule the exposure.",
            "Select a later window if the detector is warm.",
            "Reject a command outside approved limits.",
        ),
    ]:
        actor_data = [
            dict(
                ActorID="A1",
                ActorName=actor,
                ActorType=actor_type,
                ActorDescription="Coordinates the observation with FireSat.",
                InterfaceHIDs=[port],
            )
        ]
        uc = m.add(
            "UC",
            title,
            purpose,
            "HAS_USECASE",
            UCStatement=title + " during a planned observation.",
            Precondition=pre,
            Postcondition=post,
            NormalFlow=normal,
            AlternateFlows=alt,
            ExceptionFlows=exception,
            ActorList=encoded(actor_data),
            IsComplete=True,
            ValidationStatus="Valid",
            Priority=1,
            Rationale="Maintain an auditable observation record.",
        )
        cases.append(uc)
        m.link(uc, "INVOLVES", port)
        for f in fs:
            m.link(uc, "INCLUDES", f)
    m.link(cases[0], "INCLUDES_UC", cases[1])
    for i, u in enumerate(cases):
        ids = [u] + [r["targetId"] for r in m.rels if r["sourceId"] == u]
        diagram = m.diagram(ids)
        diagram.update(
            useCaseHID=u,
            useCaseUUID=uid(u),
            soiHID=s,
            soiName=m.name(s),
            actors=[
                dict(
                    actorId="A1",
                    label=json.loads(m.props(u)["ActorList"])[0]["ActorName"],
                    x=-220,
                    y=0,
                )
            ],
        )
        m.props(u)["UseCaseDiagramJSON"] = encoded(diagram)
    ff = m.add("FF", "Observation to alert", purpose, "HAS_FUNCTIONAL_FLOW")
    items = functions + ports + conns + elems
    for obj in items:
        m.link(ff, "CONTAINS", obj)
    m.props(ff)["FunctionalFlowJSON"] = encoded(m.diagram(items))
    cs = m.add("CS", "Exposure control loop", "PRS_1.1.2_1", "HAS_CONTROL_STRUCTURE")
    m.link(purpose, "HAS_CONTROL_STRUCTURE", cs)
    roles = [
        m.add(t, name, cs, "HAS_" + rel)
        for t, name, rel in [
            ("CAL", "Exposure scheduler", "CONTROL_ALGORITHM"),
            ("ACT", "Enable integration", "CONTROL_ACTION"),
            ("CP", "Focal plane integration", "CONTROLLED_PROCESS"),
            ("FB", "Saturation and temperature flags", "FEEDBACK"),
            ("PM", "Detector health estimate", "PROCESS_MODEL"),
        ]
    ]
    for a, kind, b in zip(
        roles,
        ["GENERATES", "COMMANDS", "PRODUCES", "INFORMS", "TUNES"],
        roles[1:] + roles[:1],
    ):
        m.link(a, kind, b)
    for f, i in [(3, 0), (0, 2), (4, 4)]:
        m.link(functions[f], "IMPLEMENTS", roles[i])
    m.props(cs)["ControlStructureJSON"] = encoded(m.diagram(roles))
    security(
        m,
        s,
        orbit,
        elems,
        ports,
        functions,
        constraint,
        val,
        roles,
        [standby, imaging, safe, down],
    )
    m.requirement(
        functions[0],
        "Thermal frame provenance",
        "The payload SHALL timestamp each thermal frame before classification.",
        "Compare frame timestamps with the simulated observation clock.",
        r1,
    )
    m.requirement(
        functions[4],
        "Detector readiness",
        "The payload SHALL check detector health before scheduling an exposure.",
        "Simulate a detector fault and verify that exposure is deferred.",
        r0,
    )
    return dict(nodes=list(m.nodes.values()), relationships=m.rels)
