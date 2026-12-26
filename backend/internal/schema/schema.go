// Package schema defines the V7 Core graph vocabulary.
package schema

import (
	"encoding/json"
	"fmt"
	"math"
	"slices"
	"strconv"
	"strings"
)

type ModelDomain string

const (
	SYSML ModelDomain = "SYSML"
	KERML ModelDomain = "KERML"
	NONE  ModelDomain = "NONE"
)

type Property struct {
	Kind    string
	Enum    []string
	Default any
	Fixed   bool
}
type Label struct {
	Name, Prefix string
	Domain       ModelDomain
	Order        int
	Properties   map[string]Property
}

var Labels = map[string]Label{}
var Order []string
var Criticalities = strings.Fields("Safety Mission Flight Security")
var Assurances = strings.Fields("Confidentiality Availability Authenticity NonRepudiation Certifiable Privacy Trustworthy")
var AssuranceLabels = map[string]string{"NonRepudiation": "Non-Repudiation", "Trustworthy": "Trustworthiness"}
var Inherited = map[string]bool{}
var Flow = map[string]Property{}
var RelProperties = map[string]map[string]Property{}

func add(p map[string]Property, names, kind string, def any, fixed bool, enum ...string) {
	for _, name := range strings.Fields(names) {
		p[name] = Property{kind, enum, def, fixed}
	}
}

func init() {
	for i, t := range strings.Fields("CAP:Project SB:Sandbox SYS:System ENV:Environment CNN:Connection INT:Interface FUN:SystemFunction EL:Component PUR:Purpose ST:State CS:ControlStructure AST:Asset CST:Constraint REQ:Requirement VAL:Validation CTRL:SecurityControl CM:Countermeasure VER:Verification CAL:ControlAlgorithm PM:ProcessModel ACT:ControlAction FB:Feedback CP:ControlledProcess HAZ:Hazard CBL:ControlsBaseline LOS:Loss ATK:Attack REG:Regime G:GsnGoal SGY:GsnStrategy CX:GsnContext ASM:GsnAssumption JUS:GsnJustification SOL:GsnSolution UC:UseCase PRS:Perspective SEC:Security FF:FunctionalFlow DA:DerivedAsset") {
		prefix, n, _ := strings.Cut(t, ":")
		d := KERML
		if i < 10 || slices.Contains(strings.Fields("Constraint Requirement Validation Verification UseCase FunctionalFlow"), n) {
			d = SYSML
		}
		if n == "Perspective" {
			d = NONE
		}
		p := map[string]Property{}
		Order = append(Order, n)
		Labels[n] = Label{n, prefix, d, i, p}
		add(p, "HID uuid TypeName Owner OwnerEmail Creator CreatorEmail Created LastTouch VersionID", "string", nil, true)
		add(p, "Name", "string", "New", false)
		add(p, "ShortDescription LongDescription", "string", nil, false)
		if strings.HasPrefix(n, "Gsn") {
			k := n[3:]
			add(p, k+"ID", "int", nil, true)
			add(p, k+"Statement", "string", nil, false)
		}
		if len(CloneRules[n]) > 0 {
			add(p, "ReferenceFramework ReferenceID ReferenceURL", "string", nil, true)
		}
	}
	fields := func(names, keys, kind string, def any, fixed bool, enum ...string) {
		for _, name := range strings.Fields(names) {
			add(Labels[name].Properties, keys, kind, def, fixed, enum...)
		}
	}
	str := func(names, keys string) { fields(names, keys, "string", nil, false) }
	enum := func(n, k string, d any, v string) { fields(n, k, "string", d, false, strings.Split(v, "|")...) }
	ca := "Connection Interface SystemFunction Component Asset Loss"
	for _, c := range Criticalities {
		fields(ca+" Regime", c+"Critical", "bool", false, false)
		fields(ca+" Regime", c+"Level", "int", nil, false)
		str(ca+" Regime", c+"Description")
		for _, suffix := range []string{"Critical", "Level", "Description"} {
			Inherited[c+suffix] = true
		}
	}
	for _, a := range Assurances {
		fields(ca, a, "bool", false, false)
		Inherited[a] = true
	}
	str("Project System", "MissionAction MissionMeans MissionContribution")
	str("Environment", "Context")
	str("Connection", "Connection_Description ConnectionType Protocol TimingClass SecurityClass PayloadDescription")
	fields("Connection", "OSILayer", "int", nil, false)
	enum("Connection", "Directionality", nil, "Unidirectional|Bidirectional|Multicast")
	str("Component", "ReferenceApplicabilityStatement ReferenceExposureDescription ReferenceAssumption ThreatSurface TechnologyType DeploymentContext")
	fields("State", "StateSequence", "int", nil, false)
	fields("State UseCase", "Priority", "int", nil, false)
	str("State", "ResidualRiskNote")
	enum("Asset", "AssetType", nil, "Organic|Horizontal|Derived")
	str("Asset", "AssetParent")
	fields("Asset", "IsPrimary", "bool", true, false)
	str("Constraint", "CStatement")
	str("Requirement", "RStatement")
	str("Requirement Validation", "VStatement")
	enum("Requirement Validation", "VMethod", nil, "Inspection|Demonstration|Analysis|Test|Similarity")
	fields("Requirement", "Baseline", "string", "None", true)
	fields("Requirement", "Orphan Barren", "bool", true, true)
	str("SecurityControl", "ControlID ControlName ControlStatement SatisfactionStatement EvidenceOfImplementation")
	str("Verification", "Procedure")
	enum("Verification", "VStatus", "NOT_RUN", "NOT_RUN|PASSED|FAILED|WAIVED")
	fields("Countermeasure Attack Asset DerivedAsset", "MetricsJSON", "object", nil, false)
	enum("Attack", "AttackLevel", "TACTIC", "STRATEGY|TACTIC|PROCEDURE")
	enum("Attack", "AttackEventKind", "hostile", "hostile|stochastic")
	fields("Attack", "IsRVCandidate", "bool", false, false)
	str("Regime", "AuthorityName AuthorityTitle AuthorityOrg AuthorityEmail SupInfo DomainGuidance")
	str("UseCase", "UCStatement Precondition Postcondition NormalFlow AlternateFlows ExceptionFlows Rationale")
	fields("UseCase", "ActorList", "array", "[]", false)
	fields("UseCase", "IsComplete", "bool", false, true)
	fields("UseCase", "ValidationStatus", "string", "NotValidated", true, "NotValidated", "Valid", "Invalid", "Warning")
	for n, k := range map[string]string{"UseCase": "UseCaseDiagramJSON", "ControlStructure": "ControlStructureJSON", "FunctionalFlow": "FunctionalFlowJSON", "GsnGoal": "GoalStructure", "ControlsBaseline": "ControlsBaselineJSON", "Loss": "AttackTreeJSON"} {
		fields(n, k, "object", nil, true)
	}
	fields("Loss", "AttackTreeFormat", "string", "SSTPA-ATF-2.0", true)
	fields("Loss", "AttackTreeVersion", "int", 0, true)
	fields("Loss", "AttackTreeCreated AttackTreeLastModified AttackTreeCreatedBy AttackTreeCreatedByEmail LastTreeBuild", "string", nil, true)
	enum("Loss", "AttackTreeStatus", "NOT_BUILT", "NOT_BUILT|AUTO_GENERATED|ANALYST_REFINED|BASELINED|EXPORTED|INVALIDATED")
	fields("Loss", "TreeIsValid TreeHasRVs", "bool", false, true)
	fields("Loss", "PathCount", "int", nil, true)
	fields("Loss", "MetricDefinitionsJSON", "array", nil, false)
	fields("Loss", "AnalysisProfileJSON", "object", nil, false)
	enum("ControlsBaseline", "ConfidentialityImpact IntegrityImpact AvailabilityImpact", "NONE", "NONE|LOW|MODERATE|HIGH")
	enum("ControlsBaseline", "Status", "DRAFT", "DRAFT|REVIEWED|BASELINED|APPROVED")
	str("ControlsBaseline", "CategorizationRationale OverlayRationale SurvivabilityRationale ResilienceRationale")
	fields("ControlsBaseline", "OverlayIDs SelectedCSA SelectedPrinciples SelectedTechniques SelectedApproaches", "array", "[]", false)
	add(Flow, "RelationshipNature", "string", "LOGICAL", false, "PHYSICAL", "LOGICAL", "BOTH")
	add(Flow, "PhysicalType Protocol TimingClass SecurityClass", "string", nil, false)
	add(Flow, "FlowDirectionality", "string", "Unidirectional", false, "Unidirectional", "Bidirectional", "Multicast")
	add(Flow, "LogicalLayer", "string", nil, false, "N/A", "Layer 1: Physical", "Layer2: Data Link", "Layer 3: Network", "Layer 4: Transport", "Layer 5 Session", "Layer 6: Presentation", "Layer 7: Application")
	for _, t := range strings.Fields("PARTICIPATES_IN CONNECTS FLOWS_TO_FUNCTION FLOWS_TO_INTERFACE") {
		RelProperties[t] = Flow
	}
	p := map[string]Property{}
	RelProperties["TRANSITIONS_TO"] = p
	add(p, "TransitionKind", "string", "FUNCTIONAL", false, "FUNCTIONAL", "COUNTERMEASURE_REQUIRED", "BOTH")
	add(p, "Trigger GuardCondition Rationale RequiredByCountermeasureHID RequiredByCountermeasureUUID", "string", nil, false)
	RelProperties["EXTENDS"] = map[string]Property{"ExtensionPoint": {Kind: "string"}}
	p = map[string]Property{}
	RelProperties["AT_RELATES_TO"] = p
	add(p, "LossHID Lossuuid TailorReason CompleteBlockReason AllowedRVReason", "string", nil, false)
	add(p, "TailoredOut CompleteBlock AllowedRV", "bool", false, false)
	add(p, "LogicOperator", "string", "AND", false, "AND", "OR", "SAND")
	add(p, "SANDSequence", "int", nil, false)
	add(p, "MetricCacheJSON", "object", nil, true)
	p = map[string]Property{}
	for _, t := range strings.Fields("USES HOLDS TRANSPORTS") {
		RelProperties[t] = p
	}
	add(p, "TraceStateHID TraceNote", "string", nil, false)
	add(p, "TraceDate TraceSessionID", "string", nil, true)
	add(p, "TraceVersion", "int", 1, true)
	add(p, "TraceStatus", "string", "CURRENT", true, "CURRENT", "SUPERSEDED", "INVALIDATED")
	add(p, "AcknowledgedInvalidation", "bool", false, false)
}

func Defaults(defs map[string]Property) map[string]any {
	p := map[string]any{}
	for k, d := range defs {
		p[k] = d.Default
	}
	return p
}

func Validate(defs map[string]Property, values map[string]any, system bool) error {
	for k, v := range values {
		d, ok := defs[k]
		if !ok || d.Fixed && !system {
			return fmt.Errorf("unknown or managed property %s", k)
		}
		if v == nil {
			if d.Default != nil {
				return fmt.Errorf("%s cannot be null", k)
			}
			continue
		}
		switch d.Kind {
		case "string":
			s, is := v.(string)
			ok = is && (len(d.Enum) == 0 || slices.Contains(d.Enum, s))
		case "int":
			switch x := v.(type) {
			case int, int64:
			case float64:
				ok = x == math.Trunc(x) && math.Abs(x) < 1<<53
			default:
				ok = false
			}
		case "bool":
			_, ok = v.(bool)
		case "object", "array":
			s, is := v.(string)
			if !is {
				b, err := json.Marshal(v)
				if err != nil {
					return err
				}
				s = string(b)
			}
			s = strings.TrimSpace(s)
			ok = json.Valid([]byte(s)) && ((d.Kind == "object" && s[0] == '{') || (d.Kind == "array" && s[0] == '['))
			values[k] = s
		}
		if !ok {
			return fmt.Errorf("invalid %s for %s", d.Kind, k)
		}
	}
	return nil
}

func HID(label, index string, seq int) string {
	if label == "System" {
		seq = 0
	}
	if label == "Project" {
		index = "null"
	}
	return fmt.Sprintf("%s_%s_%d", Labels[label].Prefix, index, seq)
}

func Index(hid string) string {
	_, tail, _ := strings.Cut(hid, "_")
	index, _, _ := strings.Cut(tail, "_")
	return index
}

func Sequence(hid string) int { n, _ := strconv.Atoi(hid[strings.LastIndex(hid, "_")+1:]); return n }
