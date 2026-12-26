package model

import (
	"fmt"
	"math/rand"
	"slices"
	"strings"
	"testing"
	"time"
)

type props = map[string]any

func fixture() GraphSnapshot {
	g := GraphSnapshot{SchemaVersion: "7.0"}
	fields := map[string]props{
		"Project":      {"MissionAction": "Protect", "MissionMeans": "Telemetry", "MissionContribution": "Evidence"},
		"Component":    {"SafetyLevel": 3, "SafetyCritical": true, "Confidentiality": true, "OwnerEmail": "PRIVATE", "uuid": "PRIVATE", "ShortDescription": "An O'Brien \\ link", "LongDescription": "a */ b\nnew line"},
		"Requirement":  {"Orphan": false, "Barren": true, "RStatement": "Hold */ | \\ pressure > 0", "VMethod": "Test"},
		"UseCase":      {"UCStatement": "Monitor", "ActorList": `[{"ActorName":"O'Brien","ActorID":"A1","ActorDescription":"Pilot","ActorType":"Human","InterfaceHIDs":["INT_1_1"]}]`},
		"Constraint":   {"CStatement": "Ensure separation"},
		"Connection":   {"OSILayer": 3, "Protocol": "IP", "Directionality": "Bidirectional"},
		"Verification": {"Procedure": "Run test", "VStatus": "PASSED"},
		"Loss":         {"AttackTreeJSON": "PRIVATE", "MetricDefinitionsJSON": `[{"MetricName":"Cost","LeafDefault":1.0}]`},
		"Attack":       {"AttackLevel": "TACTIC", "MetricsJSON": `{"cost": 2.5}`},
		"Asset":        {"AssetType": "Organic", "SecurityCritical": true},
		"GsnGoal":      {"GoalStatement": "Safe", "GoalStructure": "PRIVATE"},
	}
	for _, k := range kinds {
		if k.label == "ControlsBaseline" {
			continue
		}
		id := k.prefix + "_1_1"
		if k.label == "System" {
			id = "SYS_1_0"
		}
		name := k.label
		if k.label == "Component" {
			name = "part"
		} else if k.label == "System" {
			name = "O'Brien Radar"
		}
		g.Nodes = append(g.Nodes, Node{Label: k.label, HID: id, Name: name, UUID: "PRIVATE", Properties: fields[k.label]})
	}
	g.Nodes = append(g.Nodes, Node{HID: "INT_1_2", Name: "B", Label: "Interface"}, Node{HID: "ST_1_2", Name: "Off", Label: "State"},
		Node{HID: "REQ_1_2", Name: "Other", Label: "Requirement"}, Node{HID: "UC_1_2", Name: "Other", Label: "UseCase"},
		Node{HID: "ATK_1_2", Name: "Second", Label: "Attack"},
		Node{HID: "REF", Name: "PRIVATE", Label: "AK_Technique", Properties: props{"FrameworkName": "ATT&CK", "ExternalID": "T1", "SourceURI": "https://example.org/T1", "RawData": "PRIVATE"}},
		Node{HID: "USER", Name: "PRIVATE", Label: "User"})
	edge := func(a, typ, b string, properties props) {
		g.Relationships = append(g.Relationships, Relationship{SourceHID: a, TargetHID: b, Type: typ, Properties: properties})
	}
	for _, line := range strings.Split(strings.TrimSpace(`
 CAP HAS_SYSTEM SYS
 SYS ACTS_IN ENV
 SYS HAS_ELEMENT EL
 SYS HAS_INTERFACE INT
 SYS HAS_CONNECTION CNN
 SYS HAS_FUNCTION FUN
 SYS EXHIBITS ST
 SYS REALIZES PUR
 SYS HAS_PERSPECTIVE PRS
 SYS HAS_ASSET AST
 PRS HAS_CONTROL_STRUCTURE CS
 PRS HAS_SECURITY SEC
 SEC HAS_CONTROL CTRL
 SEC HAS_COUNTERMEASURE CM
 CS HAS_CONTROL_ALGORITHM CAL
 CS HAS_PROCESS_MODEL PM
 CS HAS_CONTROL_ACTION ACT
 CS HAS_CONTROLLED_PROCESS CP
 CS HAS_FEEDBACK FB
 PUR HAS_CONSTRAINT CST
 PUR HAS_REQUIREMENT REQ
 EL HAS_REQUIREMENT REQ
 PUR HAS_VALIDATION VAL
 PUR HAS_USECASE UC
 PUR HAS_FUNCTIONAL_FLOW FF
 INT PARTICIPATES_IN CNN
 INT CONNECTS FUN
 FUN ALLOCATED_TO EL
 FUN FLOWS_TO_INTERFACE INT
 FUN FLOWS_TO_FUNCTION FUN
 REQ VERIFIED_BY VER
 UC INCLUDES FUN
 UC INVOLVES INT
 FF CONTAINS FUN
 FF CONTAINS AST
 ST VALID_IN ENV
 AST HAS_LOSS LOS
 AST HAS_GOAL G
 AST HAS_REGIME REG
 AST DERIVES DA
 LOS HAS_ENVIRONMENT ENV
 HAZ THREATENS AST
 HAZ VIOLATES CST
 HAZ USES_ATTACK ATK
 ATK EXPLOITS EL
 ATK DEFEATS CM
 CM BLOCKS ATK
 ATK TARGETS_LOSS LOS
 CTRL ENFORCES CST
 CTRL MITIGATES HAZ
 CM SATISFIES CTRL
 CM HAS_REQUIREMENT REQ
 CM APPLIES_TO_ELEMENT EL
 CM APPLIES_TO_FUNCTION FUN
 CM APPLIES_TO_INTERFACE INT
 CM APPLIES_TO_STATE ST
 CM APPLIES_TO_FEEDBACK FB
 G SUPPORTED_BY SGY
 G IN_CONTEXT_OF CX
 SGY IN_CONTEXT_OF JUS
 SGY IN_CONTEXT_OF ASM
 SOL HAS_VALIDATION VAL
 SOL HAS_VERIFICATION VER
 SOL HAS_LOSS LOS
 CAL GENERATES ACT
 ACT COMMANDS CP
 ACT CAUSES HAZ
 CP PRODUCES FB
 FB INFORMS PM
 PM TUNES CAL
 FUN IMPLEMENTS CAL
 `), "\n") {
		f := strings.Fields(line)
		id := func(s string) string {
			if s == "SYS" {
				return "SYS_1_0"
			}
			return s + "_1_1"
		}
		edge(id(f[0]), f[1], id(f[2]), nil)
	}
	edge("SYS_1_0", "HAS_INTERFACE", "INT_1_2", nil)
	edge("SYS_1_0", "EXHIBITS", "ST_1_2", nil)
	edge("INT_1_2", "PARTICIPATES_IN", "CNN_1_1", props{"Protocol": "TCP", "RelationshipNature": "BOTH"})
	edge("ST_1_1", "TRANSITIONS_TO", "ST_1_2", props{"Trigger": "operator says \"go\"", "GuardCondition": "not at rest"})
	edge("REQ_1_2", "PARENTS", "REQ_1_1", nil)
	edge("UC_1_1", "INCLUDES_UC", "UC_1_2", nil)
	edge("UC_1_1", "EXTENDS", "UC_1_2", props{"ExtensionPoint": "stage A"})
	edge("EL_1_1", "HOLDS", "AST_1_1", props{"TraceStateHID": "ST_1_1", "TraceStatus": "CURRENT", "TraceNote": "now"})
	edge("INT_1_1", "TRANSPORTS", "AST_1_1", props{"TraceStatus": "CURRENT"})
	edge("FUN_1_1", "USES", "AST_1_1", props{"TraceStatus": "SUPERSEDED", "TraceNote": "OLD"})
	edge("ATK_1_1", "SUBORDINATE_TO", "ATK_1_2", nil)
	edge("ATK_1_1", "REFERENCES", "REF", nil)
	edge("EL_1_1", "REFERENCES", "REF", nil)
	edge("LOS_1_1", "AT_RELATES_TO", "ST_1_1", props{"LogicOperator": "SAND", "LossHID": "LOS_1_1", "SANDSequence": 1})
	edge("LOS_1_1", "AT_RELATES_TO", "ST_1_2", props{"LogicOperator": "SAND", "LossHID": "LOS_1_1", "SANDSequence": 0})
	edge("ST_1_1", "AT_RELATES_TO", "EL_1_1", props{"LogicOperator": "AND", "LossHID": "LOS_1_1", "Lossuuid": "PRIVATE"})
	edge("EL_1_1", "AT_RELATES_TO", "ATK_1_1", props{"LogicOperator": "OR", "LossHID": "LOS_1_1", "MetricCacheJSON": "PRIVATE"})
	return g
}

func export(t *testing.T, g GraphSnapshot, opts G2MOptions, lang string) string {
	t.Helper()
	fn := TranslateSysML
	if lang == KerML {
		fn = TranslateKerML
	}
	s, err := fn(g, opts)
	if err != nil {
		t.Fatal(err)
	}
	return s
}
func roundTrip(t *testing.T, g GraphSnapshot, opts G2MOptions, lang string) string {
	t.Helper()
	s := export(t, g, opts, lang)
	res := ValidateM2G(g, M2GRequest{Language: lang, Text: s, SoIHID: opts.SoIHID, AllowDelete: opts.Scope != NodeSet})
	if !res.Valid || !res.ChangeSet.Empty() {
		t.Fatalf("%+v\n%s", res, s)
	}
	return s
}
func TestRoundTrip(t *testing.T) {
	for _, lang := range []string{SysML, KerML} {
		t.Run(lang, func(t *testing.T) {
			g := fixture()
			opts := G2MOptions{Scope: Capability}
			s := roundTrip(t, g, opts, lang)
			for _, bad := range []string{"PRIVATE", "uuid", "PRS_1_1", "OLD", "AttackTreeJSON", "GoalStructure", "Barren", "TACTIC"} {
				if strings.Contains(s, bad) {
					t.Errorf("leaked %s", bad)
				}
			}
			for _, n := range g.Nodes {
				if byLabel[n.Label].language() == lang && !strings.Contains(s, "<'"+n.HID+"'>") {
					t.Errorf("missing %s", n.Label)
				}
			}
			expected := []string{"#capability", "doc Short /*", "doc Full /*", "'part'", "transition first ", "#parents dependency", "subject =", "verify ", "#extend(", "include use case", "actor <'A1'>", "perform ", "expose ", "connect (", "succession flow", "allocate ", "#involves"}
			if lang == KerML {
				expected = []string{"connector : AtAnd", "connector : AtOr", "connector : AtSand", "succession first 'O\\'Brien Radar System Model'::'SYS_1_0'::'ST_1_2' then 'O\\'Brien Radar System Model'::'SYS_1_0'::'ST_1_1';", "package <'SEC_1_1'> 'Security'", "connector : Implements", "connector : SolutionEvidence", "::'SYS_1_0'::'EL_1_1'", "step <'ACT_1_1'>", "flow <'FB_1_1'>"}
			}
			for _, want := range append(expected, `#externalref(framework = "ATT&CK", externalId = "T1", sourceUri = "https://example.org/T1")`) {
				if !strings.Contains(s, want) {
					t.Errorf("missing %s", want)
				}
			}
			rng := rand.New(rand.NewSource(12))
			rng.Shuffle(len(g.Nodes), func(i, j int) { g.Nodes[i], g.Nodes[j] = g.Nodes[j], g.Nodes[i] })
			rng.Shuffle(len(g.Relationships), func(i, j int) { g.Relationships[i], g.Relationships[j] = g.Relationships[j], g.Relationships[i] })
			if export(t, g, opts, lang) != s {
				t.Fatal("unstable ordering")
			}
			opts.IncludeTraceHistory = true
			s = roundTrip(t, g, opts, lang)
			if lang == KerML && !strings.Contains(s, "OLD") {
				t.Fatal("history missing")
			}
		})
	}
}

func TestCanonicalization(t *testing.T) {
	g := GraphSnapshot{Nodes: []Node{{Label: "System", Name: "Radar", HID: "SYS_1_0"}, {Label: "Component", Name: "Old", HID: "EL_1_1"}}, Relationships: []Relationship{{Type: "HAS_ELEMENT", SourceHID: "SYS_1_0", TargetHID: "EL_1_1"}}}
	src := `#sstpa(schemaVersion="7.0") package 'Radar System Model' {
 #system part <'SYS_1_0'> Radar {
  #element part <'EL_1_1'> 'New name' {attribute SafetyCritical = false; attribute MissionLevel = 3; }
 }
}`
	result := ValidateM2G(g, M2GRequest{Language: SysML, Text: src})
	if !result.Valid || len(result.ChangeSet.Updates) != 1 {
		t.Fatal(result)
	}
	for _, u := range result.ChangeSet.Updates {
		g.Nodes[1].Name = u.Name
		g.Nodes[1].Properties = u.Properties
	}
	want := `#sstpa(schemaVersion = "7.0")
package 'Radar System Model' {
  private import 'SSTPA Profile'::'SSTPA Domain'::*;
  private import 'SSTPA Profile'::'SSTPA Metadata'::*;
  #system part <'SYS_1_0'> Radar {
    #element part <'EL_1_1'> 'New name' {
      attribute MissionLevel = 3;
    }
  }
}
`
	if got := roundTrip(t, g, G2MOptions{}, SysML); got != want {
		t.Fatalf("canonical text:\n%s", got)
	}
}
func TestDiagnostics(t *testing.T) {
	g := fixture()
	for _, tc := range []struct{ lang, text, rule string }{
		{SysML, `#sstpa(schemaVersion="8") package Test {}`, "PROFILE_VERSION"},
		{SysML, `#sstpa(schemaVersion="7.0") package Test {
  #element part <'EL_1_1'> 'part' { attribute SafetyCritical = false; }
 }`, "INHERITED"},
		{KerML, `#sstpa(schemaVersion="7.0") package Test {
  connector : AtAnd from 'EL_1_1' to 'ATK_1_1' { feature :>> LossHID = "LOS_1_1"; }
 }`, "TOOL_AUTHORITY"},
		{SysML, `#sstpa(schemaVersion="7.0") package Test {
  state <'ST_1_1'> Idle { attribute Owner = "me"; }
 }`, "READ_ONLY"},
		{KerML, `#sstpa(schemaVersion="7.0") package Test {
  feature <'REF'> Text : Asset;
 }`, "REFERENCE_READ_ONLY"},
		{SysML, `#sstpa(schemaVersion="7.0") package Test {
  unknown thing;
 }`, "UNMAPPED"},
		{SysML, `#sstpa(schemaVersion="7.0") package Test {
  state <'ST_1_1'> Idle { attribute Priority = ; }
 }`, "SYNTAX"},
	} {
		got := ValidateM2G(g, M2GRequest{Text: tc.text, Language: tc.lang, ToolID: "sstpa.main"})
		if got.Valid || len(got.Diagnostics) != 1 || got.Diagnostics[0].RuleID != tc.rule || !got.ChangeSet.Empty() {
			t.Errorf("%s: %+v", tc.rule, got)
			continue
		}
		d := got.Diagnostics[0]
		if d.Excerpt == "" || d.Col < 1 || d.Line < 1 || d.Severity != "ERROR" {
			t.Errorf("incomplete diagnostic %+v", d)
		}
		if tc.rule == "SYNTAX" && (d.Line != 2 || d.Col != strings.Index(d.Excerpt, ";")+1) {
			t.Errorf("wrong position %+v", d)
		}
	}
}

func TestScopeAndStaging(t *testing.T) {
	g := fixture()
	subset := roundTrip(t, g, G2MOptions{Scope: NodeSet, NodeHIDs: []string{"EL_1_1", "FUN_1_1"}}, SysML)
	if !strings.Contains(subset, "// elided context") || strings.Contains(subset, "<'INT_1_1'>") {
		t.Fatal(subset)
	}
	text := `#sstpa(schemaVersion = "7.0") package 'Radar System Model' {
 #system part <'SYS_1_0'> 'O\'Brien Radar' { #element part 'New element'; }
}`
	req := M2GRequest{Language: SysML, Text: text}
	r := ValidateM2G(g, req)
	c := r.ChangeSet
	if !r.Valid || len(c.Creates) != 1 || len(c.RelCreates) != 1 || c.RelCreates[0].TargetHID != c.Creates[0].TempID || len(c.Deletes)+len(c.RelDeletes) != 0 {
		t.Fatal(r)
	}
	req.AllowDelete = true
	req.ToolID = "sstpa.loss"
	req.Language = KerML
	req.Text = `#sstpa(schemaVersion = "7.0") package 'Radar Security Analysis' {}`
	r = ValidateM2G(g, req)
	if !r.Valid || !slices.Contains(r.ChangeSet.Deletes, "ATK_1_1") || slices.Contains(r.ChangeSet.Deletes, "SYS_1_0") || len(r.ChangeSet.RelDeletes) == 0 {
		t.Fatal(r)
	}
}
func TestProfile(t *testing.T) {
	p := ProfileLibrary("7.1")
	for _, text := range []string{"library package 'SSTPA Profile'", `schemaVersion : String = "7.1"`, "assoc AtSand :> AtRefinement", "metadata def <sstpa>", "behavior ControlAlgorithm", "struct ProcessModel", "datatype Criticality", "datatype Assurance", "feature TailorReason"} {
		if !strings.Contains(p, text) {
			t.Error(text)
		}
	}
	for _, a := range association {
		if !strings.Contains(p, "assoc "+a+" ") {
			t.Error(a)
		}
	}
	if ProfileLibrary("7.1") != p {
		t.Fatal("unstable library")
	}
}

func TestPerformance(t *testing.T) {
	g := GraphSnapshot{Nodes: []Node{{HID: "SYS_1_0", Name: "Radar", Label: "System"}}}
	var selection []string
	for i := 1; i <= 5000; i++ {
		id := fmt.Sprintf("FUN_1_%d", i)
		if i <= 200 {
			selection = append(selection, id)
		}
		g.Nodes = append(g.Nodes, Node{Label: "SystemFunction", Name: "Function", HID: id})
		g.Relationships = append(g.Relationships, Relationship{SourceHID: "SYS_1_0", Type: "HAS_FUNCTION", TargetHID: id})
		for j := 0; j < 3; j++ {
			g.Relationships = append(g.Relationships, Relationship{SourceHID: id, Type: "FLOWS_TO_FUNCTION", TargetHID: fmt.Sprintf("FUN_1_%d", (i+j)%5000+1)})
		}
	}
	for _, tc := range []struct {
		scope string
		limit time.Duration
	}{{SoI, 2 * time.Second}, {NodeSet, 250 * time.Millisecond}} {
		start := time.Now()
		s := export(t, g, G2MOptions{Scope: tc.scope, SoIHID: "SYS_1_0", NodeHIDs: selection}, SysML)
		elapsed := time.Since(start)
		t.Logf("%s %d bytes in %s", tc.scope, len(s), elapsed)
		if len(s) < 10000 || elapsed >= tc.limit {
			t.Fatalf("%s exceeded budget or incomplete", tc.scope)
		}
	}
	text := "#sstpa(schemaVersion = \"7.0\") package Test {\n" + strings.Repeat("#element part New;\n", 1998) + "}\n"
	start := time.Now()
	r := ValidateM2G(g, M2GRequest{Language: SysML, Text: text})
	elapsed := time.Since(start)
	t.Logf("M2G 2,000 lines in %s", elapsed)
	if !r.Valid || len(r.ChangeSet.Creates) != 1998 || elapsed >= time.Second {
		t.Fatal("M2G failed", r.Diagnostics)
	}
}

func TestChildSoIAndSequence(t *testing.T) {
	g := fixture()
	g.Nodes = append(g.Nodes, Node{HID: "SYS_1.1_0", Label: "System", Name: "Child"}, Node{HID: "INT_1.1_1", Label: "Interface", Name: "ChildPort"},
		Node{HID: "ST_1_10", Label: "State", Name: "Later"}, Node{HID: "ST_1_3", Label: "State", Name: "Earlier"})
	for _, r := range []Relationship{
		{Type: "PARENTS", SourceHID: "EL_1_1", TargetHID: "SYS_1.1_0"},
		{Type: "HAS_INTERFACE", SourceHID: "SYS_1.1_0", TargetHID: "INT_1.1_1"},
		{Type: "PARTICIPATES_IN", SourceHID: "INT_1.1_1", TargetHID: "CNN_1_1"},
		{Type: "EXHIBITS", SourceHID: "SYS_1_0", TargetHID: "ST_1_3"},
		{Type: "EXHIBITS", SourceHID: "SYS_1_0", TargetHID: "ST_1_10"},
	} {
		g.Relationships = append(g.Relationships, r)
	}
	s := roundTrip(t, g, G2MOptions{Scope: Capability}, SysML)
	if !strings.Contains(s, "        package 'Child System Model' {") || strings.Index(s, "<'ST_1_3'>") > strings.Index(s, "<'ST_1_10'>") {
		t.Fatal(s)
	}
	s = roundTrip(t, g, G2MOptions{Scope: SoI, SoIHID: "SYS_1_0"}, SysML)
	if strings.Contains(s, "<'SYS_1.1_0'>") || !strings.Contains(s, "'Child System Model'::'SYS_1.1_0'::'INT_1.1_1'") {
		t.Fatal(s)
	}
	s = roundTrip(t, g, G2MOptions{Scope: SoI, SoIHID: "SYS_1.1_0"}, SysML)
	if strings.Contains(s, "<'EL_1_1'>") || !strings.Contains(s, "<'INT_1.1_1'>") {
		t.Fatal(s)
	}
}

func TestGatesAndPartialDiff(t *testing.T) {
	g := fixture()
	for i := range g.Relationships {
		if g.Relationships[i].Type == "AT_RELATES_TO" {
			g.Relationships[i].ID = fmt.Sprint(i)
		}
	}
	const start = `#sstpa(schemaVersion="7.0") package Test {
  connector : AtAnd from 'EL_1_1' to 'ATK_1_1' { feature :>> LossHID = "LOS_1_1";`
	req := M2GRequest{Language: KerML, ToolID: "sstpa.loss", Text: start + " } }"}
	result := ValidateM2G(g, req)
	c := result.ChangeSet
	if !result.Valid || len(c.RelUpdates) != 1 || len(c.RelCreates)+len(c.RelDeletes) != 0 || c.RelUpdates[0].ID == "" || c.RelUpdates[0].Properties["LogicOperator"] != "AND" {
		t.Fatal(result)
	}
	req.Text = start + " feature :>> TailoredOut = true; } }"
	if got := ValidateM2G(g, req); got.Valid || got.Diagnostics[0].RuleID != "GATE_REASON" {
		t.Fatal(got)
	}
	req.Text = strings.Replace(start, "AtAnd", "AtSand", 1) + " feature :>> SANDSequence = 5; } }"
	if got := ValidateM2G(g, req); got.Valid || got.Diagnostics[0].RuleID != "SAND_SEQUENCE" {
		t.Fatal(got)
	}
	req.Text = `#sstpa(schemaVersion="7.0") package Test {connector : SubordinateTo from 'ATK_1_2' to 'ATK_1_1';}`
	if got := ValidateM2G(g, req); got.Valid || got.Diagnostics[0].RuleID != "CYCLE" {
		t.Fatal(got)
	}
	req.Text = `#sstpa(schemaVersion="7.0") package Test {connector : Exploits from 'LOS_1_1' to 'ATK_1_1';}`
	if got := ValidateM2G(g, req); got.Valid || got.Diagnostics[0].RuleID != "ENDPOINTS" {
		t.Fatal(got)
	}
}
func TestDefaultRestorationAndMinimalDiff(t *testing.T) {
	g := fixture()
	req := M2GRequest{Language: SysML, Text: `#sstpa(schemaVersion = "7.0") package Test {
  requirement <'REQ_1_1'> Requirement {doc /* Revised */ attribute VMethod = VMethodKind::Test;}
 }`}
	r := ValidateM2G(g, req)
	if !r.Valid || len(r.ChangeSet.Updates) != 1 || len(r.ChangeSet.Updates[0].Properties) != 2 || r.ChangeSet.Updates[0].Properties["Orphan"] != true || r.ChangeSet.Updates[0].Properties["RStatement"] != "Revised" {
		t.Fatal(r)
	}
	req.ToolID = "sstpa.navigator"
	if got := ValidateM2G(g, req); got.Valid || got.Diagnostics[0].RuleID != "TOOL_AUTHORITY" {
		t.Fatal(got)
	}
}
func TestNoSnapshotMutationAndStream(t *testing.T) {
	g := fixture()
	snapshot := canonical(g)
	for _, lang := range []string{SysML, KerML} {
		var out strings.Builder
		err := WriteModel(&out, g, G2MOptions{}, lang)
		if err != nil || out.String() != roundTrip(t, g, G2MOptions{}, lang) {
			t.Fatalf("stream mismatch: %v", err)
		}
	}
	if canonical(g) != snapshot {
		t.Fatal("graph changed")
	}
	if _, err := TranslateSysML(g, G2MOptions{Scope: "unknown"}); err == nil {
		t.Fatal("invalid scope accepted")
	}
}
func TestMalformedAndUnmappedInput(t *testing.T) {
	g := fixture()
	for _, line := range []string{"/* open", "state 'unclosed;", "state 'bad\\q';", "state S { attribute StateSequence = 0.1; }", "state S { attribute NotMapped = 1; }", "#other part A;", "state <'ST_1_1'> S; state <'ST_1_1'> T;", "port <'ST_1_1'> S;", "state <'ST_1_99'> X;", "state X { attribute uuid = \"x\"; }", "state X { attribute OwnerEmail = \"x\"; }", "#element part X { attribute SafetyCritical = 1; }", "transition first X then Y;"} {
		text := "#sstpa(schemaVersion=\"7.0\") package Test {\n  " + line + "\n}"
		got := ValidateM2G(g, M2GRequest{Language: SysML, Text: text, AllowDelete: true})
		if got.Valid || len(got.Diagnostics) == 0 || got.Diagnostics[0].Line != 2 || !got.ChangeSet.Empty() {
			t.Errorf("input %q: %+v", line, got)
		}
	}
}

func TestKerMLCanonicalization(t *testing.T) {
	g := GraphSnapshot{Nodes: []Node{{HID: "SYS_1_0", Label: "System", Name: "Example"}, {HID: "ATK_1_1", Label: "Attack", Name: "Old"}}}
	text := `#sstpa(schemaVersion="7.0") package 'Example Security Analysis' {
  composite feature <'ATK_1_1'> 'Probe' : Attack {
   feature :>> IsRVCandidate = false;
   feature :>> AttackLevel = "PROCEDURE";
  }
 }`
	r := ValidateM2G(g, M2GRequest{Text: text, Language: KerML, ToolID: "sstpa.attack"})
	if !r.Valid || len(r.ChangeSet.Updates) != 1 {
		t.Fatal(r)
	}
	u := r.ChangeSet.Updates[0]
	g.Nodes[1].Name = u.Name
	g.Nodes[1].Properties = u.Properties
	want := `#sstpa(schemaVersion = "7.0")
package 'Example Security Analysis' {
  private import 'SSTPA Profile'::'SSTPA Domain'::*;
  private import 'SSTPA Profile'::'SSTPA Metadata'::*;
  private import 'SSTPA Profile'::'SSTPA Associations'::*;
  private import 'Example System Model'::*;
  composite feature <'ATK_1_1'> Probe : Attack {
    feature :>> AttackLevel = AttackLevelKind::PROCEDURE;
  }
}
`
	if got := roundTrip(t, g, G2MOptions{}, KerML); got != want {
		t.Fatal(got)
	}
}

func TestExactInheritedLocation(t *testing.T) {
	text := `#sstpa(schemaVersion="7.0") package Example {
  #element part <'EL_1_1'> 'part' {
    attribute SafetyCritical = false;
  }
 }`
	got := ValidateM2G(fixture(), M2GRequest{Text: text, Language: SysML})
	if got.Valid || len(got.Diagnostics) != 1 {
		t.Fatal(got)
	}
	d := got.Diagnostics[0]
	if d.RuleID != "INHERITED" || d.Line != 3 || d.Col != 15 || d.Excerpt != "    attribute SafetyCritical = false;" {
		t.Fatal(d)
	}
}
