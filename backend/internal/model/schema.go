package model

import (
	"encoding/json"
	"fmt"
	"sort"
	"strconv"
	"strings"
)

type kind struct{ prefix, label, syntax, keyword string }

// §3.3.8.1 order, including the reserved CBL position. Empty syntax
// identifies structural or unmapped nodes which cannot appear in text.
var kinds = []kind{
	{"CAP", "Project", "package", "capability"}, {"SB", "Sandbox", "package", "sandbox"},
	{"SYS", "System", "part", "system"}, {"ENV", "Environment", "part", "environment"},
	{"CNN", "Connection", "connection", ""}, {"INT", "Interface", "port", ""},
	{"FUN", "SystemFunction", "action", ""}, {"EL", "Component", "part", "element"},
	{"PUR", "Purpose", "concern", "purpose"}, {"ST", "State", "state", ""},
	{"CS", "ControlStructure", "package", ""}, {"AST", "Asset", "composite feature", ""},
	{"CST", "Constraint", "constraint", ""}, {"REQ", "Requirement", "requirement", ""},
	{"VAL", "Validation", "verification", "validation"}, {"CTRL", "SecurityControl", "composite feature", ""},
	{"CM", "Countermeasure", "composite feature", ""}, {"VER", "Verification", "verification", ""},
	{"CAL", "ControlAlgorithm", "feature", ""}, {"PM", "ProcessModel", "feature", ""},
	{"ACT", "ControlAction", "step", ""}, {"FB", "Feedback", "flow", ""},
	{"CP", "ControlledProcess", "feature", ""}, {"HAZ", "Hazard", "composite feature", ""},
	{"CBL", "ControlsBaseline", "", ""}, {"LOS", "Loss", "composite feature", ""},
	{"ATK", "Attack", "composite feature", ""}, {"REG", "Regime", "composite feature", ""},
	{"G", "GsnGoal", "feature", ""}, {"SGY", "GsnStrategy", "feature", ""},
	{"CX", "GsnContext", "feature", ""}, {"ASM", "GsnAssumption", "feature", ""},
	{"JUS", "GsnJustification", "feature", ""}, {"SOL", "GsnSolution", "feature", ""},
	{"UC", "UseCase", "use case", ""}, {"PRS", "Perspective", "", ""},
	{"SEC", "Security", "package", ""}, {"FF", "FunctionalFlow", "view", ""},
	{"DA", "DerivedAsset", "composite feature", ""},
}

func (k kind) language() string {
	if k.syntax == "" {
		return ""
	}
	if k.syntax == "feature" || k.syntax == "composite feature" || k.syntax == "flow" || k.syntax == "step" || k.label == "Security" || k.label == "ControlStructure" {
		return KerML
	}
	return SysML
}

var byLabel = map[string]kind{}
var rank = map[string]int{}

func init() {
	for i, k := range kinds {
		byLabel[k.label] = k
		rank[k.prefix] = i
	}
}

func splitHID(h string) (string, string, int) {
	pre, rest, _ := strings.Cut(h, "_")
	idx, last, ok := strings.Cut(rest, "_")
	if !ok {
		last, idx = idx, ""
	}
	seq, _ := strconv.Atoi(last)
	return pre, idx, seq
}
func lessHID(a, b string) bool {
	pa, _, sa := splitHID(a)
	pb, _, sb := splitHID(b)
	if rank[pa] != rank[pb] {
		return rank[pa] < rank[pb]
	}
	if sa != sb {
		return sa < sb
	}
	return a < b
}

func keys[V any](m map[string]V) []string {
	list := make([]string, 0, len(m))
	for k := range m {
		list = append(list, k)
	}
	sort.Strings(list)
	return list
}

func words(s string) map[string]bool {
	m := map[string]bool{}
	for _, k := range strings.Fields(s) {
		m[k] = true
	}
	return m
}

var forbidden = words(strings.ToLower(`HID TypeName Owner OwnerEmail Creator CreatorEmail Created LastTouch VersionID SoIHID
 AttackTreeJSON UseCaseDiagramJSON ControlStructureJSON FunctionalFlowJSON GoalStructure GoalStructureJSON MetricCacheJSON LayoutJSON ToolStateJSON
 TraceSessionID AssetParent RawData StixID ImportedAt LastUpdated _ReadOnly AttackTreeCreatedBy AttackTreeCreatedByEmail`))

func excluded(k string) bool {
	key := strings.ToLower(k)
	return forbidden[key] || strings.Contains(key, "uuid") || strings.HasPrefix(key, "_") || strings.HasSuffix(key, "layoutjson")
}

var critical = words(`Criticality Assurance Assurances SafetyCritical SafetyLevel SafetyDescription MissionCritical MissionLevel MissionDescription FlightCritical FlightLevel FlightDescription SecurityCritical SecurityLevel SecurityDescription Confidentiality Availability Authenticity NonRepudiation Certifiable Privacy Trustworthy Integrity`)

var defaults = map[string]any{
	"SafetyCritical": false, "MissionCritical": false, "FlightCritical": false, "SecurityCritical": false,
	"Confidentiality": false, "Availability": false, "Authenticity": false, "NonRepudiation": false,
	"Certifiable": false, "Privacy": false, "Trustworthy": false,
	"RelationshipNature": "LOGICAL", "FlowDirectionality": "Unidirectional", "TransitionKind": "FUNCTIONAL",
	"Baseline": "None", "Orphan": true, "Barren": true, "VStatus": "NOT_RUN",
	"AttackTreeFormat": "SSTPA-ATF-2.0", "AttackTreeVersion": 0, "AttackTreeStatus": "NOT_BUILT",
	"TreeIsValid": false, "TreeHasRVs": false, "AttackLevel": "TACTIC", "IsRVCandidate": false,
	"ActorList": "[]", "IsComplete": false, "ValidationStatus": "NotValidated",
	"TraceStatus": "CURRENT", "TraceVersion": 1, "TraceNote": "Null", "AcknowledgedInvalidation": false,
	"LogicOperator": "AND", "TailoredOut": false, "CompleteBlock": false, "AllowedRV": false,
}

var enums = map[string][]string{
	"RelationshipNature": {"PHYSICAL", "LOGICAL", "BOTH"},
	"FlowDirectionality": {"Unidirectional", "Bidirectional", "Multicast"},
	"Directionality":     {"Unidirectional", "Bidirectional", "Multicast"},
	"TransitionKind":     {"FUNCTIONAL", "COUNTERMEASURE_REQUIRED", "BOTH"},
	"AssetType":          {"Organic", "Horizontal", "Derived"},
	"VMethod":            {"Inspection", "Demonstration", "Analysis", "Test", "Similarity"},
	"VStatus":            {"NOT_RUN", "PASSED", "FAILED", "WAIVED"},
	"AttackTreeStatus":   {"NOT_BUILT", "AUTO_GENERATED", "ANALYST_REFINED", "BASELINED", "EXPORTED", "INVALIDATED"},
	"AttackLevel":        {"STRATEGY", "TACTIC", "PROCEDURE"},
	"TraceStatus":        {"CURRENT", "SUPERSEDED", "INVALIDATED"},
	"ValidationStatus":   {"NotValidated", "Valid", "Invalid", "Warning"},
	"LogicOperator":      {"AND", "OR", "SAND"},
	"ActorType":          {"Human", "System", "ExternalSystem", "Device", "Organization"},
	"LogicalLayer":       {"N/A", "Layer 1: Physical", "Layer2: Data Link", "Layer 3: Network", "Layer 4: Transport", "Layer 5 Session", "Layer 6: Presentation", "Layer 7: Application"},
}

func str(v any) string       { s, _ := v.(string); return s }
func canonical(v any) string { b, _ := json.Marshal(v); return string(b) }
func properties(in map[string]any) map[string]any {
	out := map[string]any{}
	for k, v := range in {
		if excluded(k) || v == nil || k == "Name" {
			continue
		}
		if d, ok := defaults[k]; ok && canonical(v) == canonical(d) {
			continue
		}
		switch k {
		case "ActorList", "MetricDefinitionsJSON", "MetricsJSON":
			var obj any
			if s, ok := v.(string); ok {
				dec := json.NewDecoder(strings.NewReader(s))
				dec.UseNumber()
				if json.Valid([]byte(s)) && dec.Decode(&obj) == nil {
					v = canonical(obj)
				}
			} else {
				v = canonical(v)
			}
			if v == defaults[k] {
				continue
			}
		}
		out[k] = v
	}
	return out
}

func version(g GraphSnapshot) string {
	if g.SchemaVersion != "" {
		return g.SchemaVersion
	}
	var first, schema string
	for _, n := range g.Nodes {
		if v := str(n.Properties["VersionID"]); v != "" && byLabel[n.Label].syntax != "" && !isReference(n) && (schema == "" || lessHID(n.HID, first)) {
			first, schema = n.HID, v
		}
	}
	if schema == "" {
		return DefaultSchemaVersion
	}
	return schema
}

func isTrace(typ string) bool { return typ == "HOLDS" || typ == "TRANSPORTS" || typ == "USES" }
func history(r Relationship) bool {
	return isTrace(r.Type) && (r.Properties["TraceStatus"] == "INVALIDATED" || r.Properties["TraceStatus"] == "SUPERSEDED")
}

var owners = map[string]string{
	"HAS_SYSTEM": "System", "HAS_INTERFACE": "Interface", "HAS_FUNCTION": "SystemFunction", "HAS_CONNECTION": "Connection",
	"HAS_ELEMENT": "Component", "EXHIBITS": "State", "ACTS_IN": "Environment", "REALIZES": "Purpose", "HAS_ASSET": "Asset",
	"HAS_REQUIREMENT": "Requirement", "HAS_VALIDATION": "Validation", "HAS_CONSTRAINT": "Constraint", "HAS_USECASE": "UseCase",
	"HAS_FUNCTIONAL_FLOW": "FunctionalFlow", "HAS_CONTROL": "SecurityControl", "HAS_COUNTERMEASURE": "Countermeasure",
	"HAS_CONTROL_ALGORITHM": "ControlAlgorithm", "HAS_CONTROL_ACTION": "ControlAction", "HAS_PROCESS_MODEL": "ProcessModel",
	"HAS_CONTROLLED_PROCESS": "ControlledProcess", "HAS_FEEDBACK": "Feedback",
}
var association = map[string]string{
	"HOLDS": "Holds", "TRANSPORTS": "Transports", "USES": "Uses", "VALID_IN": "ValidIn",
	"HAS_LOSS": "HasLoss", "HAS_GOAL": "HasGoal", "HAS_REGIME": "HasRegime", "DERIVES": "Derives",
	"HAS_ENVIRONMENT": "LossEnvironment", "THREATENS": "Threatens", "VIOLATES": "Violates", "USES_ATTACK": "UsesAttack",
	"EXPLOITS": "Exploits", "DEFEATS": "Defeats", "BLOCKS": "Blocks", "SUBORDINATE_TO": "SubordinateTo",
	"TARGETS_LOSS": "TargetsLoss", "ENFORCES": "Enforces", "MITIGATES": "Mitigates", "SATISFIES": "Satisfies",
	"SUPPORTED_BY": "SupportedBy", "IN_CONTEXT_OF": "InContextOf", "GENERATES": "Generates", "COMMANDS": "Commands",
	"CAUSES": "Causes", "PRODUCES": "Produces", "INFORMS": "Informs", "TUNES": "Tunes", "IMPLEMENTS": "Implements",
}
var applies = map[string]string{"SystemFunction": "APPLIES_TO_FUNCTION", "Interface": "APPLIES_TO_INTERFACE", "Component": "APPLIES_TO_ELEMENT", "State": "APPLIES_TO_STATE", "Feedback": "APPLIES_TO_FEEDBACK"}
var evidence = map[string]string{"Validation": "HAS_VALIDATION", "Verification": "HAS_VERIFICATION", "Loss": "HAS_LOSS"}
var gates = map[string]string{"AND": "AtAnd", "OR": "AtOr", "SAND": "AtSand"}

func assoc(r Relationship, source string) string {
	if source == "GsnSolution" && (r.Type == "HAS_VALIDATION" || r.Type == "HAS_VERIFICATION" || r.Type == "HAS_LOSS") {
		return "SolutionEvidence"
	}
	if r.Type == "HAS_REQUIREMENT" && (source == "Countermeasure" || source == "SecurityControl") {
		return "HasRequirement"
	}
	if strings.HasPrefix(r.Type, "APPLIES_TO_") {
		return "AppliesTo"
	}
	if r.Type == "AT_RELATES_TO" {
		if op := str(r.Properties["LogicOperator"]); op != "" {
			return gates[op]
		}
		return "AtAnd"
	}
	return association[r.Type]
}

func reverse(m map[string]string, v string) string {
	for k, s := range m {
		if s == v {
			return k
		}
	}
	return ""
}
func integer(v any) int { n, _ := strconv.Atoi(fmt.Sprint(v)); return n }
