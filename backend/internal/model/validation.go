package model

import (
	"encoding/json"
	"slices"
	"sort"
	"strings"
)

var fields = map[string]string{
	"Project":         "MissionAction MissionMeans MissionContribution",
	"System":          "MissionAction MissionMeans MissionContribution",
	"Environment":     "Context",
	"Connection":      "Connection_Description ConnectionType OSILayer Protocol Directionality TimingClass SecurityClass PayloadDescription",
	"Component":       "ReferenceApplicabilityStatement ReferenceExposureDescription ReferenceAssumption ThreatSurface TechnologyType DeploymentContext",
	"State":           "StateSequence Priority ResidualRiskNote",
	"Asset":           "AssetType",
	"Constraint":      "CStatement",
	"Requirement":     "RStatement VMethod VStatement Baseline Orphan Barren",
	"Validation":      "VStatement VMethod",
	"Verification":    "Procedure VStatus",
	"SecurityControl": "ControlStatement SatisfactionStatement ReferenceFramework ReferenceID ReferenceURL EvidenceOfImplementation",
	"Countermeasure":  "MetricsJSON",
	"Loss":            "AttackTreeFormat AttackTreeVersion AttackTreeCreated AttackTreeLastModified AttackTreeStatus TreeIsValid TreeHasRVs PathCount LastTreeBuild MetricDefinitionsJSON",
	"Attack":          "AttackLevel IsRVCandidate ReferenceFramework ReferenceID ReferenceURL MetricsJSON",
	"Regime":          "AuthorityName AuthorityTitle AuthorityOrg AuthorityEmail SupInfo DomainGuidance",
	"UseCase":         "UCStatement Precondition Postcondition NormalFlow AlternateFlows ExceptionFlows ActorList IsComplete ValidationStatus Priority Rationale",
	"EXTENDS":         "ExtensionPoint",
	"TRANSITIONS_TO":  "TransitionKind Trigger GuardCondition Rationale RequiredByCountermeasureHID",
	"AT_RELATES_TO":   "LossHID LogicOperator SANDSequence TailoredOut TailorReason CompleteBlock CompleteBlockReason AllowedRV AllowedRVReason",
}
var intFields = words("OSILayer StateSequence Priority SafetyLevel MissionLevel FlightLevel SecurityLevel TraceVersion SANDSequence AttackTreeVersion PathCount GoalID ContextID AssumptionID JustificationID StrategyID SolutionID")

func allowedProperty(label, key string) bool {
	if byLabel[label].syntax != "" && (key == "Name" || key == "LongDescription" || key == "ShortDescription") {
		return true
	}
	if critical[key] && slices.Contains([]string{"Connection", "Component", "Interface", "SystemFunction", "Asset", "Loss", "Regime"}, label) {
		return true
	}
	if suffix, ok := strings.CutPrefix(label, "Gsn"); ok {
		return key == suffix+"ID" || key == suffix+"Statement"
	}
	if isTrace(label) {
		return slices.Contains(strings.Fields("TraceStateHID TraceDate TraceVersion TraceStatus TraceNote AcknowledgedInvalidation"), key)
	}
	switch label {
	case "CONNECTS", "PARTICIPATES_IN", "FLOWS_TO_FUNCTION", "FLOWS_TO_INTERFACE":
		return slices.Contains(strings.Fields("RelationshipNature PhysicalType LogicalLayer Protocol FlowDirectionality TimingClass SecurityClass"), key)
	}
	return slices.Contains(strings.Fields(fields[label]), key)
}

func validateValue(s *parser, t token, key string, val any) {
	if val == nil {
		return
	}
	if intFields[key] {
		switch val.(type) {
		case int64, int:
			return
		}
		s.fail(t, "TYPE", "Expected integer for "+key)
	}
	if _, ok := defaults[key].(bool); ok {
		if _, ok := val.(bool); !ok {
			s.fail(t, "TYPE", "Expected Boolean for "+key)
		}
		return
	}
	if _, ok := val.(string); !ok {
		s.fail(t, "TYPE", "Expected string for "+key)
	}
	if key == "MetricDefinitionsJSON" || key == "MetricsJSON" || key == "ActorList" {
		raw := strings.TrimSpace(str(val))
		if !json.Valid([]byte(raw)) || key == "MetricsJSON" && raw[0] != '{' || key != "MetricsJSON" && raw[0] != '[' {
			s.fail(t, "TYPE", "Invalid JSON for "+key)
		}
	}
}

var endpoints = map[string][2]string{
	"HAS_SYSTEM":  {"Project Sandbox", "System"},
	"HAS_ELEMENT": {"System", "Component"}, "HAS_FUNCTION": {"System", "SystemFunction"}, "HAS_INTERFACE": {"System", "Interface"},
	"HAS_CONNECTION": {"System", "Connection"}, "REALIZES": {"System", "Purpose"}, "ACTS_IN": {"System", "Environment"}, "EXHIBITS": {"System", "State"},
	"HAS_ASSET": {"System", "Asset"}, "HAS_CONTROL": {"Security", "SecurityControl"}, "HAS_COUNTERMEASURE": {"Security", "Countermeasure"},
	"HAS_CONTROL_ALGORITHM": {"ControlStructure", "ControlAlgorithm"}, "HAS_CONTROLLED_PROCESS": {"ControlStructure", "ControlledProcess"},
	"HAS_CONTROL_ACTION": {"ControlStructure", "ControlAction"}, "HAS_FEEDBACK": {"ControlStructure", "Feedback"}, "HAS_PROCESS_MODEL": {"ControlStructure", "ProcessModel"},
	"HAS_REQUIREMENT": {"Project Purpose Connection Interface SystemFunction Component Constraint Countermeasure SecurityControl", "Requirement"},
	"HAS_VALIDATION":  {"Purpose GsnSolution", "Validation"}, "HAS_VERIFICATION": {"GsnSolution", "Verification"},
	"HAS_CONSTRAINT": {"Purpose", "Constraint"}, "HAS_USECASE": {"Purpose", "UseCase"}, "HAS_FUNCTIONAL_FLOW": {"Purpose", "FunctionalFlow"},
	"TRANSITIONS_TO": {"State", "State"}, "CONNECTS": {"Interface", "SystemFunction"}, "PARTICIPATES_IN": {"Interface", "Connection"},
	"ALLOCATED_TO": {"SystemFunction Interface", "Component"}, "FLOWS_TO_FUNCTION": {"SystemFunction", "SystemFunction"},
	"FLOWS_TO_INTERFACE": {"SystemFunction", "Interface"}, "VERIFIED_BY": {"Requirement", "Verification"},
	"CONTAINS": {"FunctionalFlow", "SystemFunction Interface Connection Component Asset"},
	"INCLUDES": {"UseCase", "SystemFunction"}, "INVOLVES": {"UseCase", "Interface"}, "INCLUDES_UC": {"UseCase", "UseCase"}, "EXTENDS": {"UseCase", "UseCase"},
	"VALID_IN": {"State", "Environment"}, "HAS_LOSS": {"Asset GsnSolution", "Loss"}, "HAS_GOAL": {"Asset", "GsnGoal"},
	"HAS_REGIME": {"Asset", "Regime"}, "DERIVES": {"Asset DerivedAsset", "Asset DerivedAsset"}, "HAS_ENVIRONMENT": {"Loss GsnContext", "Environment"},
	"THREATENS": {"Hazard", "Asset"}, "VIOLATES": {"Hazard", "Constraint"}, "USES_ATTACK": {"Hazard", "Attack"},
	"EXPLOITS": {"Attack", "Component Interface SystemFunction"}, "DEFEATS": {"Attack", "Countermeasure"}, "BLOCKS": {"Countermeasure", "Attack"},
	"SUBORDINATE_TO": {"Attack", "Attack"}, "TARGETS_LOSS": {"Attack", "Loss"}, "ENFORCES": {"SecurityControl", "Constraint"},
	"MITIGATES": {"SecurityControl", "Hazard"}, "SATISFIES": {"Countermeasure", "SecurityControl"},
	"SUPPORTED_BY": {"GsnGoal", "GsnGoal GsnStrategy GsnSolution"}, "IN_CONTEXT_OF": {"GsnGoal GsnStrategy", "GsnContext GsnJustification GsnAssumption"},
	"GENERATES": {"ControlAlgorithm", "ControlAction"}, "COMMANDS": {"ControlAction", "ControlledProcess"}, "CAUSES": {"ControlAction", "Hazard"},
	"PRODUCES": {"ControlledProcess", "Feedback"}, "INFORMS": {"Feedback", "ProcessModel"}, "TUNES": {"ProcessModel", "ControlAlgorithm"},
}
var attackTargets = map[string]string{"Loss": "Environment State", "State": "Interface SystemFunction Component", "Interface": "Attack", "SystemFunction": "Attack", "Component": "Attack", "Attack": "Attack Countermeasure", "Countermeasure": "Attack Asset"}

func validEndpoints(typ, a, b string) bool {
	if isTrace(typ) {
		return b == "Asset" && slices.Contains([]string{"State", "Interface", "Component", "SystemFunction"}, a)
	}
	if strings.HasPrefix(typ, "APPLIES_TO_") {
		return a == "Countermeasure" && applies[b] == typ
	}
	switch typ {
	case "PARENTS":
		return a == "Component" && b == "System" || a == "Requirement" && b == "Requirement"
	case "IMPLEMENTS":
		return (a == "Interface" || a == "SystemFunction") && (b == "ControlAlgorithm" || b == "ControlledProcess" || a == "SystemFunction" && b == "ProcessModel")
	case "AT_RELATES_TO":
		return slices.Contains(strings.Fields(attackTargets[a]), b)
	}
	pair := endpoints[typ]
	return slices.Contains(strings.Fields(pair[0]), a) && slices.Contains(strings.Fields(pair[1]), b)
}

// Check cycles against the *resulting* graph, including edges omitted from
// partial input. Iterative topological sorting avoids unbounded recursion.
func (v *validator) checkStructure(derived []link, remaining map[string][]Relationship) {
	all := slices.Clone(v.links)
	if !v.req.AllowDelete {
		for _, key := range keys(remaining) {
			for _, r := range remaining[key] {
				all = append(all, link{Relationship: r, at: v.t})
			}
		}
	}
	dags := map[string][]link{}
	groups := map[string][]link{}
	validation := map[string]string{}
	requirements := map[[2]string]bool{}
	expected := map[[2]string]int{}
	for _, l := range all {
		switch l.Type {
		case "HAS_VALIDATION":
			validation[l.TargetHID] = l.SourceHID
		case "HAS_REQUIREMENT":
			requirements[[2]string{l.SourceHID, l.TargetHID}] = true
		case "PARENTS", "INCLUDES_UC", "EXTENDS", "SUBORDINATE_TO", "SUPPORTED_BY", "AT_RELATES_TO":
			kind := l.Type + ":" + str(l.Properties["LossHID"])
			dags[kind] = append(dags[kind], l)
			if l.Type == "AT_RELATES_TO" {
				if v.node(l.SourceHID).Label == "Loss" && v.node(l.TargetHID).Label == "Environment" {
					if l.Properties["TailoredOut"] == true {
						v.fail(l.at, "GATE", "Environment context edge cannot be tailored out")
					}
					if op := l.Properties["LogicOperator"]; op != nil && op != "AND" {
						v.fail(l.at, "GATE", "Environment context edge must use AND")
					}
					continue
				}
				if l.Properties["TailoredOut"] != true {
					k := kind + ":" + l.SourceHID
					groups[k] = append(groups[k], l)
				}
			}
		}
	}
	for _, k := range keys(dags) {
		edges := dags[k]
		out := map[string][]string{}
		degree := map[string]int{}
		for _, l := range edges {
			out[l.SourceHID] = append(out[l.SourceHID], l.TargetHID)
			degree[l.TargetHID]++
			degree[l.SourceHID] += 0
		}
		var queue []string
		for id, n := range degree {
			if n == 0 {
				queue = append(queue, id)
			}
		}
		for len(queue) > 0 {
			id := queue[0]
			queue = queue[1:]
			delete(degree, id)
			for _, target := range out[id] {
				degree[target]--
				if degree[target] == 0 {
					queue = append(queue, target)
				}
			}
		}
		if len(degree) > 0 {
			for _, l := range edges {
				if degree[l.SourceHID] > 0 {
					v.fail(l.at, "CYCLE", "Cycle in "+l.Type)
				}
			}
		}
	}
	for _, k := range keys(groups) {
		group := groups[k]
		op := group[0].Properties["LogicOperator"]
		sort.SliceStable(group, func(i, j int) bool {
			return integer(group[i].Properties["SANDSequence"]) < integer(group[j].Properties["SANDSequence"])
		})
		for i, l := range group {
			if l.Properties["LogicOperator"] != op {
				v.fail(l.at, "GATE", "Inconsistent sibling gate")
			}
			if op == "SAND" {
				if l.Properties["SANDSequence"] == nil || integer(l.Properties["SANDSequence"]) != i {
					v.fail(l.at, "SAND_SEQUENCE", "Expected contiguous sequence from zero")
				}
				if i > 0 {
					expected[[2]string{group[i-1].TargetHID, l.TargetHID}]++
				}
			}
		}
	}
	for _, l := range derived {
		if l.Type == "objective" {
			if !requirements[[2]string{validation[l.TargetHID], l.SourceHID}] {
				v.fail(l.at, "OBJECTIVE", "Validation must verify an owning Purpose requirement")
			}
		} else {
			pair := [2]string{l.SourceHID, l.TargetHID}
			if expected[pair] == 0 {
				v.fail(l.at, "SAND_SEQUENCE", "Succession does not match SAND order")
			}
			expected[pair]--
		}
	}
}
