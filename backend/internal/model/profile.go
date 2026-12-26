package model

import (
	"fmt"
	"strings"
)

// ProfileLibrary returns a fresh, immutable library bound to the snapshot schema.
func ProfileLibrary(schemaVersion string) string {
	if schemaVersion == "" {
		schemaVersion = DefaultSchemaVersion
	}
	var b strings.Builder
	fmt.Fprintf(&b, "library package 'SSTPA Profile' {\n  private import ScalarValues::*;\n  feature schemaVersion : String = %s;\n", literal(schemaVersion))
	b.WriteString("  package 'SSTPA Domain' {\n")
	for _, e := range keys(enums) {
		fmt.Fprintf(&b, "    datatype %sKind {\n", e)
		for _, v := range enums[e] {
			fmt.Fprintf(&b, "      feature %s : %sKind;\n", name(v), e)
		}
		b.WriteString("    }\n")
	}
	var criticalFields, assuranceFields string
	b.WriteString("    datatype Criticality {\n")
	for _, s := range []string{"Safety", "Mission", "Flight", "Security"} {
		criticalFields += fmt.Sprintf(" %[1]sCritical:Boolean %[1]sLevel:Integer %[1]sDescription", s)
		fmt.Fprintf(&b, "      feature %[1]sCritical : Boolean;\n      feature %[1]sLevel : Integer;\n      feature %[1]sDescription : String;\n", s)
	}
	b.WriteString("    }\n    datatype Assurance {\n")
	for _, s := range strings.Fields("Confidentiality Availability Authenticity NonRepudiation Certifiable Privacy Trustworthy") {
		assuranceFields += " " + s + ":Boolean"
		fmt.Fprintf(&b, "      feature %s : Boolean;\n", s)
	}
	b.WriteString("    }\n    datatype Metric { feature MetricName : String; feature MetricValue : Real; }\n")
	fields := map[string]string{
		"Asset":           "Criticality:Criticality Assurance:Assurance AssetType:AssetTypeKind",
		"Regime":          "Criticality:Criticality AuthorityName AuthorityTitle AuthorityOrg AuthorityEmail SupInfo DomainGuidance",
		"Attack":          "AttackLevel:AttackLevelKind IsRVCandidate:Boolean MetricsJSON ReferenceFramework ReferenceID ReferenceURL",
		"Loss":            "Criticality:Criticality Assurance:Assurance MetricDefinitionsJSON AttackTreeStatus:AttackTreeStatusKind AttackTreeFormat AttackTreeVersion:Integer AttackTreeCreated AttackTreeLastModified TreeIsValid:Boolean TreeHasRVs:Boolean PathCount:Integer LastTreeBuild",
		"Countermeasure":  "MetricsJSON",
		"SecurityControl": "ControlStatement SatisfactionStatement EvidenceOfImplementation ReferenceFramework ReferenceID ReferenceURL",
	}
	// The flattened graph values are redefined directly on each usage.
	for _, label := range []string{"Asset", "Loss", "Regime"} {
		fields[label] += criticalFields
	}
	for _, label := range []string{"Asset", "Loss"} {
		fields[label] += assuranceFields
	}
	for _, k := range kinds {
		if k.language() != KerML || k.syntax == "package" {
			continue
		}
		typ := "class"
		switch k.label {
		case "ControlAlgorithm", "ControlledProcess", "ControlAction":
			typ = "behavior"
		case "ProcessModel":
			typ = "struct"
		}
		if suffix, ok := strings.CutPrefix(k.label, "Gsn"); ok {
			fields[k.label] = suffix + "ID:Integer " + suffix + "Statement"
		}
		fmt.Fprintf(&b, "    %s %s", typ, k.label)
		declareFields(&b, fields[k.label])
	}
	b.WriteString("    step controlAction : ControlAction;\n    flow feedback : Feedback;\n  }\n  package 'SSTPA Associations' {\n    private import 'SSTPA Domain'::*;\n")
	assocs := []string{"AppliesTo", "HasRequirement", "SolutionEvidence", "AtRefinement", "AtAnd", "AtOr", "AtSand"}
	for _, k := range keys(association) {
		assocs = append(assocs, association[k])
	}
	for _, a := range assocs {
		fmt.Fprintf(&b, "    assoc %s", a)
		fields := "endSource:Base::Anything endTarget:Base::Anything"
		switch a {
		case "AtRefinement":
			fields += " LossHID LogicOperator:LogicOperatorKind SANDSequence:Integer TailoredOut:Boolean TailorReason CompleteBlock:Boolean CompleteBlockReason AllowedRV:Boolean AllowedRVReason"
		case "AtAnd", "AtOr", "AtSand":
			b.WriteString(" :> AtRefinement;\n")
			continue
		case "Holds", "Transports", "Uses":
			fields += " TraceStateHID:Base::Anything TraceNote TraceStatus:TraceStatusKind TraceDate TraceVersion:Integer AcknowledgedInvalidation:Boolean"
		}
		declareFields(&b, fields)
	}
	b.WriteString("  }\n  package 'SSTPA Metadata' {\n")
	for _, kw := range strings.Fields("capability sandbox system element environment purpose validation extend involves parents externalref sstpa") {
		fmt.Fprintf(&b, "    metadata def <%s> %sMetadata :> Metaobjects::SemanticMetadata", kw, strings.ToUpper(kw[:1])+kw[1:])
		args := map[string]string{"capability": "MissionAction MissionMeans MissionContribution", "extend": "extensionPoint", "externalref": "framework externalId sourceUri", "sstpa": "schemaVersion"}[kw]
		if args == "" {
			b.WriteString(";\n")
			continue
		}
		b.WriteString(" {\n")
		for _, arg := range strings.Fields(args) {
			fmt.Fprintf(&b, "      attribute %s : String;\n", arg)
		}
		b.WriteString("    }\n")
	}
	return b.String() + "  }\n}\n"
}

func declareFields(b *strings.Builder, fields string) {
	if fields == "" {
		b.WriteString(";\n")
		return
	}
	b.WriteString(" {\n")
	for _, field := range strings.Fields(fields) {
		key, typ, ok := strings.Cut(field, ":")
		if !ok {
			typ = "String"
		}
		if strings.HasPrefix(key, "end") {
			b.WriteString("      end ")
		} else {
			b.WriteString("      ")
		}
		fmt.Fprintf(b, "feature %s : %s;\n", key, typ)
	}
	b.WriteString("    }\n")
}
