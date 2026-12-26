"""Trace, controls, loss and assurance perspectives over the payload."""

from .model import NOW, OWNER, EMAIL, VIEW, encoded, uid, protection


def reference(m, node, framework, key):
    url = (
        "https://doi.org/10.6028/NIST.SP.800-53r5"
        if framework.startswith("NIST")
        else "https://attack.mitre.org/techniques/" + key.replace(".", "/") + "/"
    )
    m.props(node).update(
        ReferenceID=key, ReferenceFramework=framework, ReferenceURL=url
    )
    m.link(node, "REFERENCES", framework + ":" + key)


def security(m, s, orbit, els, ports, funs, cst, val, roles, states):
    standby, imaging, safe, down = states
    sec = "SEC_1.1.2_1"
    assets = []
    sources = {}
    for name, level, flags, usage in [
        (
            "Fire Detection Telemetry",
            3,
            ["Availability", "Authenticity"],
            [
                (imaging, imaging, "USES"),
                (down, down, "TRANSPORTS"),
                (els[1], imaging, "HOLDS"),
                (funs[1], imaging, "USES"),
                (ports[1], down, "TRANSPORTS"),
                (funs[2], down, "USES"),
            ],
        ),
        (
            "Command Signing Keys",
            4,
            ["Confidentiality", "Authenticity"],
            [
                (standby, standby, "HOLDS"),
                (safe, safe, "HOLDS"),
                (els[2], standby, "HOLDS"),
                (funs[3], standby, "USES"),
                (ports[0], standby, "USES"),
                (els[1], safe, "USES"),
            ],
        ),
    ]:
        a = m.add(
            "AST",
            name,
            s,
            "HAS_ASSET",
            AssetType="Organic" if not assets else "Horizontal",
            AssetParent=None,
            SecurityCritical=True,
            SecurityLevel=level,
            MissionCritical=True,
            MissionLevel=3,
            **dict.fromkeys(flags, True),
        )
        assets.append(a)
        m.add(
            "REG",
            name + " stewardship",
            a,
            "HAS_REGIME",
            AuthorityName="Mission assurance lead",
            AuthorityTitle="Data steward",
            AuthorityOrg="FireSat Operations",
            AuthorityEmail="assurance@firesat.invalid",
            SupInfo="Review at flight readiness.",
            DomainGuidance="Mission data handling plan, revision A",
            SecurityCritical=True,
            SecurityLevel=level,
        )
        for entity, state, kind in usage:
            m.link(
                entity,
                kind,
                a,
                TraceStateHID=state,
                TraceDate=NOW,
                TraceVersion=1,
                TraceStatus="CURRENT",
                TraceNote="Reviewed for " + m.name(state),
                TraceSessionID=uid("trace-" + a),
                AcknowledgedInvalidation=False,
            )
            if entity == state:
                continue
            sources.setdefault(entity, []).append(m.props(a))
            for flag in flags:
                m.requirement(
                    entity,
                    flag + " of " + name,
                    f"{m.name(entity)} SHALL protect the {flag} of {name}.",
                )
    for entity, items in sources.items():
        m.props(entity).update(protection(items))
    for c, n in m.nodes.items():
        if n["label"] == "Connection":
            n["properties"].update(
                protection(
                    [
                        m.props(e["sourceId"])
                        for e in m.rels
                        if e["type"] == "PARTICIPATES_IN"
                        and e["targetId"] == c
                        and e["sourceId"] in sources
                    ]
                )
            )
    controls = []
    for code, title, objective in [
        (
            "SC-8",
            "Transmission Confidentiality and Integrity",
            "Check each received report before release.",
        ),
        (
            "SC-12",
            "Cryptographic Key Establishment and Management",
            "Restrict signing material to the approved custody boundary.",
        ),
        (
            "SI-7",
            "Software, Firmware, and Information Integrity",
            "Compare flight configuration to the approved image.",
        ),
    ]:
        ctrl = m.add(
            "CTRL",
            title,
            sec,
            "HAS_CONTROL",
            ControlID=code,
            ControlName=title,
            ControlStatement=objective,
            SatisfactionStatement="Verified in the integration campaign.",
            EvidenceOfImplementation="FireSat bench log " + code,
        )
        reference(m, ctrl, "NIST_800_53_R5", code)
        m.link(ctrl, "ENFORCES", cst)
        controls.append(ctrl)
    cms = []
    for i, (
        a,
        st,
        entity,
        title,
        loss_name,
        hazard,
        scenario,
        ref,
        procedure,
        action,
        assurance,
    ) in enumerate(
        [
            (
                assets[0],
                imaging,
                funs[1],
                "Report provenance gate",
                "Dispatch based on a false hotspot",
                "Unconfirmed event reported as verified",
                "Misleading fire alert",
                "T1565",
                "Altered observation in test replay",
                "Reject an unconfirmed event and preserve the original sample.",
                "Authenticity",
            ),
            (
                assets[1],
                standby,
                els[2],
                "Signing boundary isolation",
                "Disclosure of command signing material",
                "Key material outside authorized custody",
                "Loss of key custody",
                "T1005",
                "Unexpected key disclosure in audit fixture",
                "Isolate the signing service and suspend command acceptance.",
                "Confidentiality",
            ),
        ]
    ):
        h = m.add("HAZ", hazard, orbit, "HAS_HAZARD")
        m.link(st, "HAS_HAZARD", h)
        m.link(h, "THREATENS", a)
        m.link(h, "VIOLATES", cst)
        m.link(controls[i], "MITIGATES", h)
        if not i:
            m.link(roles[1], "CAUSES", h)
        attacks = []
        for level, name in zip(
            ["STRATEGY", "TACTIC", "PROCEDURE"],
            [
                scenario,
                "Data Manipulation" if not i else "Data from Local System",
                procedure,
            ],
        ):
            atk = m.add(
                "ATK",
                name,
                AttackLevel=level,
                IsRVCandidate=False,
                MetricsJSON=encoded(
                    dict(AttackCost=12000 + 3000 * i, AttackProbability=0.04 + i * 0.01)
                )
                if level == "PROCEDURE"
                else None,
            )
            if attacks:
                m.link(atk, "SUBORDINATE_TO", attacks[-1])
            attacks.append(atk)
            m.link(atk, "EXPLOITS", entity)
            if level == "TACTIC":
                reference(m, atk, "ATT&CK", ref)
        m.link(h, "USES_ATTACK", attacks[0])
        cm = m.add(
            "CM",
            title,
            sec,
            "HAS_COUNTERMEASURE",
            LongDescription=action,
            MetricsJSON=encoded(dict(AttackCost=25000, AttackProbability=0.1)),
        )
        cms.append(cm)
        m.link(cm, "BLOCKS", attacks[-1])
        m.link(cm, "SATISFIES", controls[i])
        m.link(cm, "APPLIES_TO_STATE", st)
        m.link(cm, "APPLIES_TO_ELEMENT" if i else "APPLIES_TO_FUNCTION", entity)
        m.link(cm, "APPLIES_TO_INTERFACE", ports[0 if i else 1])
        req = m.requirement(
            cm,
            title + " response",
            "The payload SHALL " + action[0].lower() + action[1:],
            "Confirm safe handling of the flagged simulation fixture.",
        )
        m.link(controls[i], "HAS_REQUIREMENT", req)
        ver = next(
            e["targetId"]
            for e in m.rels
            if e["sourceId"] == req and e["type"] == "VERIFIED_BY"
        )
        loss = tree(m, a, loss_name, orbit, st, entity, attacks, cm, assurance)
        assurance_case(m, a, loss, orbit, ver, val, title)
    m.link(controls[2], "MITIGATES", "HAZ_1.1.2_1")
    m.link(controls[2], "HAS_REQUIREMENT", "REQ_1.1.2_1")
    controls_baseline(m, s, controls)
    for a, b, kind, trigger, guard, cm in [
        (
            standby,
            imaging,
            "FUNCTIONAL",
            "Observation window opens",
            "Detector ready",
            None,
        ),
        (
            imaging,
            down,
            "FUNCTIONAL",
            "Classification complete",
            "Contact available",
            None,
        ),
        (down, standby, "FUNCTIONAL", "Delivery acknowledged", "Queue empty", None),
        (
            imaging,
            safe,
            "COUNTERMEASURE_REQUIRED",
            "Unconfirmed provenance",
            "Integrity check failed",
            cms[0],
        ),
        (standby, safe, "BOTH", "Custody alarm", "Signing service unavailable", cms[1]),
        (
            safe,
            standby,
            "FUNCTIONAL",
            "Recovery approved",
            "Health checks passed",
            None,
        ),
    ]:
        m.link(
            a,
            "TRANSITIONS_TO",
            b,
            TransitionKind=kind,
            Trigger=trigger,
            GuardCondition=guard,
            Rationale="Maintain a known payload configuration.",
            RequiredByCountermeasureHID=cm,
            RequiredByCountermeasureUUID=uid(cm) if cm else None,
        )


def controls_baseline(m, system, controls):
    baseline = dict(
        schema="SSTPA-CB-1.0",
        categorization=dict(
            confidentialityImpact="HIGH",
            integrityImpact="HIGH",
            availabilityImpact="MODERATE",
            categorizationRationale="False reports can divert emergency resources.",
        ),
        overlays=dict(
            overlayIds=[],
            overlayRationale="Synthetic data excludes personal identifiers.",
        ),
        survivability=dict(
            selectedCSA=["CSA-03", "CSA-04", "CSA-07"],
            survivabilityRationale="Preserve trusted transmissions and monitor state.",
        ),
        resilience=dict(
            selectedPrinciples=["SDP-3"],
            selectedTechniques=["TECH-3"],
            selectedApproaches=["APP-3"],
            resilienceRationale="Verify provenance before dispatch.",
        ),
        controls=[],
    )
    fields = {}
    for section in ("categorization", "overlays", "survivability", "resilience"):
        for key, value in baseline[section].items():
            name = "OverlayIDs" if key == "overlayIds" else key[0].upper() + key[1:]
            fields[name] = value
    hid = m.add(
        "CBL",
        "Payload assurance baseline",
        system,
        "HAS_CONTROLS_BASELINE",
        Active=True,
        Status="REVIEWED",
        **fields,
    )
    for ctrl in controls:
        code = m.props(ctrl)["ControlID"]
        sources, reasons = [], []
        if code == "SC-12":
            sources.append("CNSSI1253")
            for axis in ("Confidentiality", "Integrity"):
                reasons.append(
                    dict(
                        basis=axis,
                        securityObjective=axis,
                        impactLevel=fields[axis + "Impact"],
                        allocationSymbol="X",
                        sourceId="CNSSI_1253:NSS-SC-12",
                    )
                )
        csa = {"SC-8": "CSA-03", "SC-12": "CSA-04"}.get(code)
        if csa:
            sources.append("CSA")
            reasons.append(dict(basis="CSA", sourceId=csa))
        if code in ("SC-8", "SI-7"):
            sources.append("CyberResilience")
            reasons.append(dict(basis="CyberResilience", sourceId="APP-3"))
        m.link(hid, "IMPLEMENTS_BY", ctrl)
        baseline["controls"].append(
            dict(
                controlId=code,
                controlName=m.name(ctrl),
                family=code.split("-")[0],
                sources=sources,
                selectedBy=reasons,
                selected=True,
                tailoredOut=False,
                tailorReason=None,
                mappedControlHID=ctrl,
                requirementCount=sum(
                    e["sourceId"] == ctrl and e["type"] == "HAS_REQUIREMENT"
                    for e in m.rels
                ),
                status="Implemented",
            )
        )
    m.props(hid)["ControlsBaselineJSON"] = encoded(baseline)


def tree(m, a, name, env, st, entity, attacks, cm, assurance):
    definitions = []
    for key, direction, formula, alt, default, threshold, test, description in [
        (
            "AttackCost",
            "MINIMIZE",
            "SUM",
            "MIN",
            0,
            30000,
            "ABOVE",
            "Illustrative effort in USD",
        ),
        (
            "AttackProbability",
            "MAXIMIZE",
            "PRODUCT",
            "MAX",
            1,
            0.01,
            "BELOW",
            "Illustrative conditional probability",
        ),
    ]:
        definitions.append(
            dict(
                MetricName=key,
                MetricDirection=direction,
                LeafDefault=default,
                ANDFormula=formula,
                ORFormula=alt,
                SANDFormula=formula,
                AcceptanceThreshold=threshold,
                ThresholdDirection=test,
                Description=description,
            )
        )
    loss = m.add(
        "LOS",
        name,
        a,
        "HAS_LOSS",
        SecurityCritical=True,
        SecurityLevel=m.props(a)["SecurityLevel"],
        AttackTreeFormat="SSTPA-ATF-2.0",
        AttackTreeVersion=1,
        AttackTreeCreated=NOW,
        AttackTreeLastModified=NOW,
        AttackTreeCreatedBy=OWNER,
        AttackTreeCreatedByEmail=EMAIL,
        AttackTreeStatus="ANALYST_REFINED",
        TreeIsValid=True,
        TreeHasRVs=False,
        PathCount=1,
        LastTreeBuild=NOW,
        MetricDefinitionsJSON=encoded(definitions),
        **{assurance: True},
    )
    m.link(loss, "HAS_ENVIRONMENT", env)
    for atk in attacks:
        m.link(atk, "TARGETS_LOSS", loss)
    chain = [loss, st, entity, *attacks, cm]
    pairs = [(loss, env), *zip(chain, chain[1:])]
    for source, target in pairs:
        m.link(
            source,
            "AT_RELATES_TO",
            target,
            LossHID=loss,
            Lossuuid=uid(loss),
            LogicOperator="OR" if target == st else "AND",
            SANDSequence=None,
            TailoredOut=False,
        )
    layout = dict(
        viewport=VIEW,
        nodes=[
            dict(
                nodeKey=k,
                nodeType=m.nodes[k]["label"],
                tier=i,
                xPosition=240,
                yPosition=i * 135,
                isExpanded=True,
            )
            for i, k in enumerate(chain)
        ],
        edges=[
            dict(sourceKey=x, targetKey=y, lossHID=loss, curvePoints=[])
            for x, y in pairs
        ],
        metricDisplayEnabled=True,
        visibleMetrics=["AttackCost", "AttackProbability"],
        tierLabelVisible=True,
    )
    layout["nodes"].append(
        dict(
            nodeKey=env,
            nodeType="Environment",
            tier=1,
            xPosition=0,
            yPosition=135,
            isExpanded=True,
        )
    )
    states = []
    for e in m.rels:
        if e["targetId"] != a or not e["sourceId"].startswith("ST_"):
            continue
        key = e["sourceId"]
        entities = []
        for r in m.rels:
            obj = r["sourceId"]
            if (
                r["targetId"] == a
                and obj != key
                and r["properties"].get("TraceStateHID") == key
            ):
                entities.append(
                    dict(
                        entityHID=obj,
                        entityType=m.nodes[obj]["label"],
                        entityName=m.name(obj),
                        traceRelType=r["type"],
                        traceStatus="CURRENT",
                    )
                )
        states.append(
            dict(
                stateHID=key,
                stateName=m.name(key),
                stateSequence=m.props(key)["StateSequence"],
                validInEnvironment=True,
                traceEntities=entities,
            )
        )
    snap = dict(
        snapshotAt=NOW,
        environmentHID=env,
        environmentName=m.name(env),
        states=states,
        attacks=[
            dict(
                attackHID=k,
                attackName=m.name(k),
                exploitsHIDs=[entity],
                metricsSnapshot=m.props(k)["MetricsJSON"],
            )
            for k in attacks
        ],
        countermeasures=[
            dict(
                countermeasureHID=cm,
                countermeasureName=m.name(cm),
                blocksAttackHIDs=[attacks[-1]],
                metricsSnapshot=m.props(cm)["MetricsJSON"],
            )
        ],
    )
    m.props(loss)["AttackTreeJSON"] = encoded(
        dict(
            schema="SSTPA-ATF-2.0",
            schemaVersion="1.0",
            pathCountExact="1",
            pathCountSaturated=False,
            lossHID=loss,
            lossuuid=uid(loss),
            assetHID=a,
            environmentHID=env,
            builtAt=NOW,
            attackTreeVersion=1,
            layout=layout,
            validationSnapshot=snap,
            validationFindings=[],
        )
    )
    return loss


def assurance_case(m, a, loss, env, ver, val, title):
    root = m.add("G", m.name(a) + " is adequately protected in flight", a, "HAS_GOAL")
    strategy = m.add(
        "SGY", "Argue from containment and test evidence", root, "SUPPORTED_BY"
    )
    claim = m.add("G", title + " contains the modeled hazard", root, "SUPPORTED_BY")
    cx = m.add(
        "CX", "Flight configuration during an observation pass", root, "IN_CONTEXT_OF"
    )
    m.link(cx, "HAS_ENVIRONMENT", env)
    asm = m.add(
        "ASM",
        "The ground station uses the approved configuration",
        strategy,
        "IN_CONTEXT_OF",
    )
    jus = m.add(
        "JUS",
        "Bench tests reproduce the relevant boundary conditions",
        strategy,
        "IN_CONTEXT_OF",
    )
    sol = m.add("SOL", "Acceptance campaign and loss analysis", claim, "SUPPORTED_BY")
    for kind, target in [
        ("HAS_VERIFICATION", ver),
        ("HAS_VALIDATION", val),
        ("HAS_LOSS", loss),
    ]:
        m.link(sol, kind, target)
    m.props(root)["GoalStructure"] = encoded(
        m.diagram([root, strategy, claim, cx, asm, jus, sol])
    )
