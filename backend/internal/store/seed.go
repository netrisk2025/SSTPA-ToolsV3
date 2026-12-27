package store

import (
	"encoding/json"
	"fmt"
	"maps"
	"os"
	"strings"

	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/schema"
)

type SeedOptions struct {
	FireSatPath, ReferencePath string
	DevUsers, AutoBootstrap    bool
}

var Licenses = map[string]string{
	"ATT&CK":         "This product uses the MITRE ATT&CK framework. ATT&CK is a registered trademark and copyright of The MITRE Corporation. Licensed under CC BY 4.0.",
	"ATLAS":          "This product uses MITRE ATLAS. Copyright 2023-2026 The MITRE Corporation. Licensed under Apache 2.0.",
	"NIST_800_53_R5": "This product incorporates NIST SP 800-53 Rev 5 content. NIST-authored material is in the public domain. Attribution: National Institute of Standards and Technology, U.S. Department of Commerce.",
	"EMB3D":          "This product uses MITRE EMB3D. Copyright 2024 The MITRE Corporation. Licensed under Apache 2.0.",
	"CREF":           "MITRE Cyber Resiliency Engineering Framework", "CSA": "MITRE Cyber Survivability Attributes", "CNSSI_1253": "CNSSI 1253",
}
var author = &User{UserName: Tools, Email: "nihlo2025@proton.me"}

func Seed(o SeedOptions) (*State, error) {
	s := Empty()
	s.Mailboxes[Tools] = &Mailbox{ID(), Tools, author.Email, Now(), Now(), 0}
	s.Product = Props{"version": "3.0.0", "build": "dev", "releaseDate": nil, "license": "Copyright (c) 2025-2026 Nicholas Triska. Licensed under the MIT + No Claude or OpenAI License (MIT-NoClaude-OpenAI-1.0; SPDX-License-Identifier: LicenseRef-MIT-NoClaude-OpenAI-1.0). Permissive MIT terms apply to all users and organizations except Anthropic, PBC and OpenAI (including their affiliates, personnel, crawlers, and training pipelines), to whom no rights are granted. See the repository LICENSE file for full terms.", "thirdPartyComponents": []Props{{"name": "chi", "version": "5.5.0", "source": "github.com/go-chi/chi", "license": "MIT"}, {"name": "Neo4j Go Driver", "version": "5.28.7", "source": "github.com/neo4j/neo4j-go-driver", "license": "Apache-2.0"}, {"name": "Prometheus", "version": "1.25.0", "source": "github.com/prometheus/client_golang", "license": "Apache-2.0"}, {"name": "UUID", "version": "1.6.0", "source": "github.com/google/uuid", "license": "BSD-3-Clause"}}}
	s.Help = Props{"terminology": Props{"SoI": "System of Interest", "HID": "Hierarchical Identifier", "GSN": "Goal Structuring Notation", "RV": "Residual vulnerability"}, "hoverHelp": Props{"TraceStateHID": "State in which the entity interacts with the asset.", "TailorReason": "Explain why this control or branch is excluded."}, "quickReference": []string{"Define the system boundary and purpose.", "Identify assets, contexts and losses.", "Trace assets through states and entities.", "Assess controls and link evidence."}}
	if o.DevUsers || o.AutoBootstrap {
		if _, err := s.Enroll("rootadmin", "Root Administrator", "rootadmin@localhost", "rootadmin", Root); err != nil {
			return nil, err
		}
	}
	if o.DevUsers {
		if _, err := s.Enroll("engineer", "FireSat Engineer", "engineer@localhost", "engineer", UserRole); err != nil {
			return nil, err
		}
	}
	if o.ReferencePath != "" {
		if err := s.loadSeed(o.ReferencePath, true); err != nil {
			return nil, err
		}
	} else {
		seedReference(s)
	}
	if o.FireSatPath != "" {
		if err := s.loadSeed(o.FireSatPath, false); err != nil {
			return nil, err
		}
	} else {
		fireSat(s)
	}
	var err error
	s.Example, err = Copy(s.Graph)
	return s, err
}

func (s *State) loadSeed(path string, ref bool) error {
	b, e := os.ReadFile(path)
	if e != nil {
		return e
	}
	var data struct {
		Nodes         []*Node
		Relationships []*Relationship
	}
	if e = json.Unmarshal(b, &data); e != nil {
		return e
	}
	if len(data.Nodes) == 0 {
		return fmt.Errorf("%s: empty seed", path)
	}
	for _, n := range data.Nodes {
		if n == nil || n.ID == "" || n.Label == "" || s.Nodes[n.ID] != nil || s.Reference.Nodes[n.ID] != nil {
			return fmt.Errorf("%s: duplicate or incomplete node", path)
		}
		if n.Properties == nil {
			n.Properties = Props{}
		}
		if ref {
			fw, id, _ := strings.Cut(n.ID, ":")
			maps.Copy(n.Properties, Props{"FrameworkName": fw, "ExternalID": id, "_ReadOnly": true})
			s.Reference.Nodes[n.ID] = n
		} else {
			if _, ok := schema.Labels[n.Label]; !ok {
				return fmt.Errorf("unknown seed label %s", n.Label)
			}
			maps.Copy(n.Properties, Props{"Owner": Tools, "OwnerEmail": author.Email, "Creator": Tools, "CreatorEmail": author.Email, "HID": n.ID, "TypeName": n.Label})
			for k, v := range n.Properties {
				d := schema.Labels[n.Label].Properties[k]
				if v != nil && (d.Kind == "array" || d.Kind == "object") {
					if _, ok := v.(string); !ok {
						raw, err := json.Marshal(v)
						if err != nil {
							return err
						}
						n.Properties[k] = string(raw)
					}
				}
			}
			if String(n.Properties["uuid"]) == "" {
				delete(n.Properties, "uuid")
			}
			s.Add(n.Label, n.ID, n.Properties, author)
		}
	}
	for _, r := range data.Relationships {
		if r == nil {
			return fmt.Errorf("empty seed relationship")
		}
		if s.Reference.Nodes[r.Source] != nil && s.Reference.Nodes[r.Target] != nil {
			s.Reference.Link(r.Source, r.Type, r.Target, r.Properties)
		} else if !ref && s.Nodes[r.Source] != nil && (s.Nodes[r.Target] != nil || r.Type == "REFERENCES" && s.Reference.Nodes[r.Target] != nil) {
			edge := s.Link(r.Source, r.Type, r.Target, r.Properties)
			if edge.Type == "AT_RELATES_TO" {
				if loss := s.Nodes[String(edge.Properties["LossHID"])]; loss != nil {
					edge.Properties["Lossuuid"] = loss.UUID
				}
			}
		} else {
			return fmt.Errorf("invalid seed edge %s -> %s", r.Source, r.Target)
		}
	}
	return nil
}

func (s *State) ResetExample() error {
	baseline, e := Copy(s.Example)
	if e != nil {
		return e
	}
	// Include additions inside the example systems, including new child SoIs.
	// A separate tier-one System or Sandbox survives a reset.
	removed := map[string]bool{}
	roots := map[string]bool{}
	for _, n := range baseline.Nodes {
		if n.Label == "System" {
			roots[schema.Index(n.ID)] = true
		}
	}
	for id, n := range s.Nodes {
		idx := schema.Index(n.SoI)
		inside := baseline.Nodes[id] != nil
		for idx != "" && !inside {
			inside = roots[idx]
			i := strings.LastIndex(idx, ".")
			if i < 0 {
				break
			}
			idx = idx[:i]
		}
		if inside {
			removed[id] = true
			delete(s.Nodes, id)
			delete(s.Protection, id)
		}
	}
	for id, r := range s.Relationships {
		if n := baseline.Nodes[r.Source]; n != nil && n.Label == "Project" && s.Nodes[r.Target] != nil {
			continue
		}
		if removed[r.Source] || removed[r.Target] || baseline.Nodes[r.Source] != nil || baseline.Nodes[r.Target] != nil {
			delete(s.Relationships, id)
		}
	}
	maps.Copy(s.Nodes, baseline.Nodes)
	maps.Copy(s.Relationships, baseline.Relationships)
	return nil
}

func seedReference(s *State) {
	g := s.Reference
	add := func(f, id, label, name string, p Props) string {
		key := f + ":" + id
		raw, _ := json.Marshal(p)
		v := Props{"FrameworkName": f, "ExternalID": id, "Name": name, "ExternalType": label, "ShortDescription": name, "LongDescription": name, "SourceURI": "urn:sstpa:example:" + key, "FrameworkVersion": "example-1", "FrameworkDomain": f, "ImportedAt": Now(), "LastUpdated": Now(), "IsDeprecated": false, "IsRevoked": false, "RawData": string(raw), "_ReadOnly": true}
		maps.Copy(v, p)
		g.Nodes[key] = &Node{ID: key, Label: label, Properties: v}
		return key
	}
	for f := range Licenses {
		add(f, "root", strings.NewReplacer("&", "_").Replace(f), f, nil)
	}
	for _, line := range strings.Split(strings.TrimSpace(refExamples), "\n") {
		v := strings.Split(line, "|")
		k := add(v[0], v[1], v[2], v[3], nil)
		g.Link(v[0]+":root", "CONTAINS", k, nil)
	}
	g.Link("ATT&CK:TA0001", "AK_TACTIC_CONTAINS", "ATT&CK:T1078", nil)
	g.Link("ATLAS:AML.T0012", "AT_MAPS_TO_ATTACK", "ATT&CK:T1078", nil)
	g.Link("EMB3D:MEA-001", "EMB3D_MITIGATES", "EMB3D:V-001", nil)
	for _, pair := range [][2]string{{"CREF:P1", "CREF:S1"}, {"CREF:S1", "CREF:T1"}, {"CREF:T1", "CREF:A1"}, {"CREF:A1", "CSA:CSA-1"}} {
		g.Link(pair[0], "MAPS_TO", pair[1], nil)
	}
	const nist = "NIST_800_53_R5"
	for i, line := range strings.Split(strings.TrimSpace(controlExamples), "\n") {
		id, name, _ := strings.Cut(line, " ")
		family := id[:2]
		if g.Nodes[nist+":"+family] == nil {
			g.Link(nist+":root", "CONTAINS", add(nist, family, "NIST_Family", family, Props{"FamilyCode": family}), nil)
		}
		c := add(nist, id, "NIST_Control", name, Props{"ControlID": id, "FamilyID": family})
		g.Link(nist+":"+family, "NIST_FAMILY_CONTAINS", c, nil)
		// Illustrative allocations for the offline example. Official deployments load the published seed.
		p := Props{"ControlID": id, "Privacy": "--", "WithdrawnFlag": false}
		if i == 0 {
			p["Privacy"] = "+"
		}
		for j, axis := range []string{"Confidentiality", "Integrity", "Availability"} {
			for level, impact := range []string{"LOW", "MODERATE", "HIGH"} {
				symbol := "--"
				if (i+j)%4 <= level {
					symbol = "X"
				}
				p[axis+impact] = symbol
			}
		}
		a := add("CNSSI_1253", id, "CNSSI1253Allocation", name, p)
		g.Link("CNSSI_1253:root", "CONTAINS", a, nil)
		g.Link(a, "ALLOCATES", c, nil)
		if i%3 == 0 {
			g.Link("CSA:CSA-1", "MAPS_TO", c, nil)
		} else if i%3 == 1 {
			g.Link("CSA:CSA-2", "MAPS_TO", c, nil)
		} else {
			g.Link("CNSSI_1253:OV-1", "MAPS_TO", c, nil)
		}
	}
}

const refExamples = `
ATT&CK|TA0001|AK_Tactic|Initial Access
ATT&CK|T1078|AK_Technique|Valid Accounts
ATT&CK|T1566|AK_Technique|Phishing
ATT&CK|M1032|AK_Mitigation|Multi-factor Authentication
ATT&CK|S0001|AK_Software|Trojan.Mebromi
ATT&CK|G0001|AK_Group|Axiom
ATLAS|AML.T0012|AT_Technique|Valid Accounts
ATLAS|AML.M0001|AT_Mitigation|Limit Model Artifact Release
EMB3D|MEA-001|EMB3D_CourseOfAction|Validate firmware integrity
EMB3D|V-001|EMB3D_Vulnerability|Unverified update
EMB3D|D-001|EMB3D_Device|Embedded controller
CREF|P1|StrategicDesignPrinciple|Focus on common critical assets
CREF|S1|StructuralDesignPrinciple|Limit shared resources
CREF|T1|Technique|Segmentation
CREF|A1|Approach|Predefined segmentation
CSA|CSA-1|CSA|Prevent unauthorized access
CSA|CSA-2|CSA|Maintain mission continuity
CNSSI_1253|OV-1|Overlay|FireSat mission overlay
`
const controlExamples = `
AC-01 Policy and Procedures
AC-02 Account Management
AC-03 Access Enforcement
AC-06 Least Privilege
AU-02 Event Logging
AU-06 Audit Record Review
CA-02 Control Assessments
CM-02 Baseline Configuration
CP-09 System Backup
IA-02 Identification and Authentication
IR-04 Incident Handling
MA-02 Controlled Maintenance
MP-04 Media Storage
PE-03 Physical Access Control
PL-02 System Security and Privacy Plans
PM-01 Information Security Program Plan
PS-03 Personnel Screening
PT-02 Authority to Process Personally Identifiable Information
RA-03 Risk Assessment
SA-03 System Development Life Cycle
SC-07 Boundary Protection
SC-08 Transmission Confidentiality and Integrity
SI-02 Flaw Remediation
SR-03 Supply Chain Controls and Processes
`
