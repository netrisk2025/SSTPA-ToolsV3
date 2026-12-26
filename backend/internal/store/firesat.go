package store

import (
	"strings"

	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/schema"
)

func fireSat(s *State) {
	cap := s.Add("Project", "CAP_null_1", Props{"Name": "FireSat", "MissionAction": "Detect and report wildfires from orbit"}, author)
	for _, desc := range []string{"1 FireSat Mission", "1.1 Space Segment", "1.1.1 Thermal Payload", "1.1.2 Flight Computer", "1.2 Ground Segment", "1.2.1 Mission Operations", "1.2.2 Alert Distribution"} {
		idx, name, _ := strings.Cut(desc, " ")
		sys := s.Add("System", schema.HID("System", idx, 0), Props{"Name": name, "MissionAction": "Deliver verified fire alerts"}, author)
		if i := strings.LastIndex(idx, "."); i >= 0 {
			s.Link("EL_"+idx[:i]+"_"+idx[i+1:], "PARENTS", sys.ID, nil)
		} else {
			s.Link(cap.ID, "HAS_SYSTEM", sys.ID, nil)
		}
		add := func(parent *Node, typ, label, name string) *Node {
			n := s.Add(label, s.Next(label, idx), Props{"Name": name}, author)
			if parent != nil {
				s.Link(parent.ID, typ, n.ID, nil)
			}
			return n
		}
		link := func(a *Node, t string, b *Node) { s.Link(a.ID, t, b.ID, nil) }
		pur := add(sys, "REALIZES", "Purpose", "Provide timely fire alerts")
		env := add(sys, "ACTS_IN", "Environment", "Nominal operations")
		st := add(sys, "EXHIBITS", "State", "Observing")
		st.Properties["StateSequence"] = 1
		off := add(sys, "EXHIBITS", "State", "Standby")
		off.Properties["StateSequence"] = 0
		link(off, "TRANSITIONS_TO", st)
		link(st, "TRANSITIONS_TO", off)
		link(st, "VALID_IN", env)
		link(off, "VALID_IN", env)
		a := add(sys, "HAS_ASSET", "Asset", "Fire alert data")
		a.Properties["AssetType"] = "Organic"
		a.Properties["Availability"] = true
		a.Properties["Authenticity"] = true
		a.Properties["MissionCritical"] = true
		a.Properties["MissionLevel"] = 3
		add(a, "HAS_REGIME", "Regime", "Mission assurance")
		x := add(sys, "HAS_ELEMENT", "Component", "Imaging subsystem")
		y := add(sys, "HAS_ELEMENT", "Component", "Telemetry processor")
		f := add(sys, "HAS_FUNCTION", "SystemFunction", "Validate fire signature")
		i := add(sys, "HAS_INTERFACE", "Interface", "Sensor uplink")
		j := add(sys, "HAS_INTERFACE", "Interface", "Alert downlink")
		link(i, "ALLOCATED_TO", x)
		link(j, "ALLOCATED_TO", y)
		link(f, "ALLOCATED_TO", y)
		link(i, "CONNECTS", f)
		link(f, "FLOWS_TO_INTERFACE", j)
		c := add(sys, "HAS_CONNECTION", "Connection", "Telemetry bus")
		link(i, "PARTICIPATES_IN", c)
		link(j, "PARTICIPATES_IN", c)
		req := add(pur, "HAS_REQUIREMENT", "Requirement", "Alert latency")
		req.Properties["RStatement"] = "The system SHALL deliver alerts within five minutes."
		link(f, "HAS_REQUIREMENT", req)
		link(i, "HAS_REQUIREMENT", req)
		v := add(req, "VERIFIED_BY", "Verification", "Latency test")
		v.Properties["VStatus"] = "PASSED"
		add(pur, "HAS_VALIDATION", "Validation", "Incident exercise")
		uc := add(pur, "HAS_USECASE", "UseCase", "Report wildfire")
		link(uc, "INVOLVES", i)
		link(uc, "INCLUDES", f)
		uc.Properties["ActorList"] = `[{"ActorID":"A1","ActorName":"Operator","ActorType":"Human","InterfaceHIDs":["` + i.HID + `"]}]`
		for k, val := range map[string]string{"UCStatement": "Report detected fires", "Precondition": "Satellite in range", "Postcondition": "Alert delivered", "NormalFlow": "Observe, validate and notify"} {
			uc.Properties[k] = val
		}
		uc.Properties["IsComplete"] = true
		flow := add(pur, "HAS_FUNCTIONAL_FLOW", "FunctionalFlow", "Data processing")
		for _, n := range []*Node{i, f, j} {
			link(flow, "CONTAINS", n)
		}
		prs := add(sys, "HAS_PERSPECTIVE", "Perspective", "Engineering views")
		sec := add(prs, "HAS_SECURITY", "Security", "Mission security")
		cs := add(prs, "HAS_CONTROL_STRUCTURE", "ControlStructure", "Observation feedback loop")
		alg := add(cs, "HAS_CONTROL_ALGORITHM", "ControlAlgorithm", "Image selection")
		pm := add(cs, "HAS_PROCESS_MODEL", "ProcessModel", "Thermal model")
		act := add(cs, "HAS_CONTROL_ACTION", "ControlAction", "Capture frame")
		cp := add(cs, "HAS_CONTROLLED_PROCESS", "ControlledProcess", "Image acquisition")
		fb := add(cs, "HAS_FEEDBACK", "Feedback", "Sensor status")
		link(alg, "GENERATES", act)
		link(act, "COMMANDS", cp)
		link(cp, "PRODUCES", fb)
		link(fb, "INFORMS", pm)
		link(pm, "TUNES", alg)
		loss := add(a, "HAS_LOSS", "Loss", "Missed fire alert")
		loss.Properties["MissionCritical"] = true
		loss.Properties["Availability"] = true
		link(loss, "HAS_ENVIRONMENT", env)
		loss.Properties["MetricDefinitionsJSON"] = `[{"MetricName":"AttackCost","MetricDirection":"MINIMIZE","LeafDefault":100,"ANDFormula":"SUM","ORFormula":"MIN","SANDFormula":"SUM"}]`
		haz := add(env, "HAS_HAZARD", "Hazard", "Alert suppression")
		link(haz, "THREATENS", a)
		con := add(pur, "HAS_CONSTRAINT", "Constraint", "Authenticate alerts")
		link(haz, "VIOLATES", con)
		atk := add(haz, "USES_ATTACK", "Attack", "Unauthorized command")
		link(atk, "EXPLOITS", i)
		cm := add(sec, "HAS_COUNTERMEASURE", "Countermeasure", "Command authentication")
		link(cm, "BLOCKS", atk)
		link(cm, "APPLIES_TO_INTERFACE", i)
		ctrl := add(sec, "HAS_CONTROL", "SecurityControl", "Access enforcement")
		link(cm, "SATISFIES", ctrl)
		link(ctrl, "ENFORCES", con)
		alt := add(haz, "USES_ATTACK", "Attack", "Lost contact")
		link(alt, "EXPLOITS", f)
		alt.Properties["AttackEventKind"] = "stochastic"
		for n, ref := range map[*Node]string{atk: "ATT&CK:T1078", cm: "ATT&CK:M1032", ctrl: "NIST_800_53_R5:AC-03"} {
			if r := s.Reference.Nodes[ref]; r != nil {
				s.Link(n.ID, "REFERENCES", ref, nil)
				n.Properties["ReferenceID"] = r.S("ExternalID")
				n.Properties["ReferenceFramework"] = r.S("FrameworkName")
			}
		}
		goal := add(a, "HAS_GOAL", "GsnGoal", "Alerts remain available")
		goal.Properties["GoalStatement"] = goal.Name()
		ctx := add(goal, "IN_CONTEXT_OF", "GsnContext", env.Name())
		link(ctx, "HAS_ENVIRONMENT", env)
		add(goal, "IN_CONTEXT_OF", "GsnAssumption", "Ground station available")
		add(goal, "IN_CONTEXT_OF", "GsnJustification", "Mission time budget")
		strategy := add(goal, "SUPPORTED_BY", "GsnStrategy", "Argue by operational test")
		sub := add(strategy, "SUPPORTED_BY", "GsnGoal", "Latency verified")
		sol := add(sub, "SUPPORTED_BY", "GsnSolution", "Exercise results")
		link(sol, "HAS_VERIFICATION", v)
		link(sol, "HAS_LOSS", loss)
		for _, n := range []*Node{i, f, y, c} {
			for _, k := range []string{"Availability", "Authenticity", "MissionCritical", "MissionLevel"} {
				n.Properties[k] = a.Properties[k]
			}
			if n != c {
				s.Link(n.ID, "USES", a.ID, Props{"TraceStateHID": st.ID, "TraceDate": Now(), "TraceSessionID": ID()})
			}
		}
	}
}
