package schema

import (
	"slices"
	"strings"
)

var CloneRules = map[string][]string{
	"Attack":          {"AK_Technique", "AT_Technique", "EMB3D_Vulnerability", "AK_Tactic"},
	"Countermeasure":  {"AK_Mitigation", "AK_DetectionStrategy", "AK_Analytic", "AT_Mitigation", "EMB3D_CourseOfAction"},
	"SecurityControl": {"NIST_Control", "NIST_Enhancement"},
	"Component":       {"AK_Software", "AK_Asset", "EMB3D_Device"},
	"Hazard":          {"AK_Technique", "AT_Technique", "EMB3D_Vulnerability"},
	"System":          {"AK_Group", "AK_Campaign"},
}
var Bearers = strings.Fields("Project Purpose Connection Interface SystemFunction Component Constraint Countermeasure SecurityControl")

type Rule struct {
	Source, Type, Target         string
	Cross, DAG, Cyclic           bool
	MinOut, MaxOut, MinIn, MaxIn int
}

var Rules = map[string][]Rule{}

func Match(src, typ, dst string) (Rule, bool) {
	for _, r := range Rules[typ] {
		if r.Source == src && r.Target == dst {
			return r, true
		}
	}
	return Rule{}, false
}

func Trace(t string) bool { return t == "USES" || t == "HOLDS" || t == "TRANSPORTS" }
func init() {
	add := func(a, t, b string) {
		for _, src := range strings.Fields(a) {
			for _, dst := range strings.Fields(b) {
				r := Rule{Source: src, Type: t, Target: dst}
				r.Cross = slices.Contains(strings.Fields("PARENTS HAS_SYSTEM PARTICIPATES_IN REFERENCES"), t)
				r.DAG = slices.Contains(strings.Fields("PARENTS EXTENDS INCLUDES_UC SUPPORTED_BY SUBORDINATE_TO AT_RELATES_TO DERIVES DERIVED_FROM"), t)
				r.Cyclic = slices.Contains(strings.Fields("TRANSITIONS_TO FLOWS_TO_FUNCTION GENERATES COMMANDS PRODUCES INFORMS TUNES"), t)
				switch t {
				case "ACTS_IN", "REALIZES", "EXHIBITS":
					r.MinOut = 1
				case "HAS_PERSPECTIVE":
					r.MinOut = 1
					r.MaxOut = 1
				case "HAS_CONNECTION", "HAS_USECASE":
					r.MinIn = 1
					r.MaxIn = 1
				case "HAS_LOSS":
					if src == "Asset" {
						r.MinIn = 1
						r.MaxIn = 1
					}
				case "HAS_ENVIRONMENT":
					if src == "Loss" {
						r.MinOut = 1
						r.MaxOut = 1
					}
				case "PARTICIPATES_IN":
					r.MinIn = 2
				case "PARENTS":
					if src == "Component" {
						r.MaxOut = 1
						r.MaxIn = 1
					}
				case "IMPLEMENTS", "HAS_CONTROLS_BASELINE":
					r.MaxOut = 1
				}
				Rules[t] = append(Rules[t], r)
			}
		}
	}
	for _, line := range strings.Split(strings.TrimSpace(catalog), "\n") {
		v := strings.Fields(line)
		add(v[0], v[1], strings.Join(v[2:], " "))
	}
	add("Project Sandbox", "HAS_SYSTEM", "System")
	add("State Environment", "HAS_HAZARD", "Hazard")
	add("Purpose Perspective", "HAS_CONTROL_STRUCTURE", "ControlStructure")
	add("SystemFunction Interface", "ALLOCATED_TO", "Component")
	add("GsnGoal GsnStrategy", "IN_CONTEXT_OF", "GsnContext GsnJustification GsnAssumption")
	add(strings.Join(Bearers, " "), "HAS_REQUIREMENT", "Requirement")
	for _, t := range strings.Fields("HOLDS TRANSPORTS USES") {
		add("State Component Interface SystemFunction", t, "Asset")
	}
	for src, targets := range CloneRules {
		add(src, "REFERENCES", strings.Join(targets, " "))
	}
	for src, dst := range map[string]string{"Loss": "Environment State", "State": "Interface SystemFunction Component", "Interface": "Attack", "SystemFunction": "Attack", "Component": "Attack", "Attack": "Attack Countermeasure", "Countermeasure": "Attack Asset"} {
		add(src, "AT_RELATES_TO", dst)
	}
}

const catalog = `
Component PARENTS System
System ACTS_IN Environment
System HAS_CONNECTION Connection
System HAS_INTERFACE Interface
System HAS_FUNCTION SystemFunction
System HAS_ELEMENT Component
System REALIZES Purpose
System EXHIBITS State
System HAS_ASSET Asset
System HAS_PERSPECTIVE Perspective
System HAS_CONTROLS_BASELINE ControlsBaseline
ControlsBaseline IMPLEMENTS_BY SecurityControl
State TRANSITIONS_TO State
State VALID_IN Environment
Interface PARTICIPATES_IN Connection
Interface CONNECTS SystemFunction
SystemFunction FLOWS_TO_FUNCTION SystemFunction
SystemFunction FLOWS_TO_INTERFACE Interface
FunctionalFlow CONTAINS SystemFunction Interface Connection Component Asset
Purpose HAS_CONSTRAINT Constraint
Purpose HAS_VALIDATION Validation
Purpose HAS_USECASE UseCase
Purpose HAS_FUNCTIONAL_FLOW FunctionalFlow
UseCase INCLUDES SystemFunction
UseCase INVOLVES Interface
UseCase EXTENDS UseCase
UseCase INCLUDES_UC UseCase
Requirement PARENTS Requirement
Requirement VERIFIED_BY Verification
Perspective HAS_SECURITY Security
Security HAS_CONTROL SecurityControl
Security HAS_COUNTERMEASURE Countermeasure
SecurityControl ENFORCES Constraint
SecurityControl MITIGATES Hazard
Countermeasure SATISFIES SecurityControl
Countermeasure APPLIES_TO_FUNCTION SystemFunction
Countermeasure APPLIES_TO_INTERFACE Interface
Countermeasure APPLIES_TO_ELEMENT Component
Countermeasure APPLIES_TO_STATE State
Countermeasure APPLIES_TO_FEEDBACK Feedback
Countermeasure BLOCKS Attack
Hazard VIOLATES Constraint
Hazard THREATENS Asset
Hazard USES_ATTACK Attack
Attack SUBORDINATE_TO Attack
Attack EXPLOITS Component Interface SystemFunction
Attack DEFEATS Countermeasure
Attack TARGETS_LOSS Loss
Asset HAS_REGIME Regime
Asset HAS_LOSS Loss
Asset HAS_GOAL GsnGoal
Loss HAS_ENVIRONMENT Environment
Asset DERIVES Asset DerivedAsset
DerivedAsset DERIVED_FROM Asset Countermeasure
ControlStructure HAS_CONTROL_ALGORITHM ControlAlgorithm
ControlStructure HAS_PROCESS_MODEL ProcessModel
ControlStructure HAS_CONTROLLED_PROCESS ControlledProcess
ControlStructure HAS_CONTROL_ACTION ControlAction
ControlStructure HAS_FEEDBACK Feedback
Interface IMPLEMENTS ControlAlgorithm ControlledProcess
SystemFunction IMPLEMENTS ControlAlgorithm ControlledProcess ProcessModel
ControlAlgorithm GENERATES ControlAction
ControlAction COMMANDS ControlledProcess
ControlAction CAUSES Hazard
ControlledProcess PRODUCES Feedback
Feedback INFORMS ProcessModel
ProcessModel TUNES ControlAlgorithm
GsnGoal SUPPORTED_BY GsnGoal GsnStrategy GsnSolution
GsnStrategy SUPPORTED_BY GsnGoal
GsnContext HAS_ENVIRONMENT Environment
GsnSolution HAS_VALIDATION Validation
GsnSolution HAS_VERIFICATION Verification
GsnSolution HAS_LOSS Loss
`
