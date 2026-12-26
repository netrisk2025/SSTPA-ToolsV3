// Package model translates SSTPA graph snapshots and validates staged edits.
// It never mutates the snapshot or writes directly to a store.
package model

const (
	SysML                = "SYSML"
	KerML                = "KERML"
	Capability           = "CAPABILITY"
	SoI                  = "SOI"
	NodeSet              = "NODESET"
	DefaultSchemaVersion = "7.0"
)

type GraphSnapshot struct {
	SchemaVersion string         `json:"schemaVersion"`
	Nodes         []Node         `json:"nodes"`
	Relationships []Relationship `json:"relationships"`
}

type Node struct {
	HID        string         `json:"hid,omitempty"`
	UUID       string         `json:"uuid,omitempty"`
	Label      string         `json:"label"`
	Name       string         `json:"name,omitempty"`
	SoIHID     string         `json:"soiHID,omitempty"`
	Properties map[string]any `json:"properties"`
	TempID     string         `json:"tempId,omitempty"`
}

type Relationship struct {
	ID         string         `json:"id,omitempty"`
	SourceHID  string         `json:"sourceHID"`
	TargetHID  string         `json:"targetHID"`
	Type       string         `json:"type"`
	Properties map[string]any `json:"properties,omitempty"`
}

type G2MOptions struct {
	Scope               string   `json:"scope"`
	SoIHID              string   `json:"soiHID"`
	NodeHIDs            []string `json:"nodeHIDs"`
	IncludeTraceHistory bool     `json:"includeTraceHistory"`
}

type M2GRequest struct {
	Language    string `json:"language"`
	Text        string `json:"text"`
	SoIHID      string `json:"soiHID"`
	ToolID      string `json:"toolId"`
	AllowDelete bool   `json:"allowDelete"`
}

type Diagnostic struct {
	Line     int    `json:"line"`
	Col      int    `json:"col"`
	RuleID   string `json:"ruleId"`
	Severity string `json:"severity"`
	Message  string `json:"message"`
	Excerpt  string `json:"excerpt"`
}

// ChangeSet uses temporary IDs ($1, $2, ...) for new nodes and their edge
// endpoints. Updates contain changed properties only, with nil for removals.
// Relationship updates preserve the store's edge identity.
type ChangeSet struct {
	Creates    []Node         `json:"creates,omitempty"`
	Updates    []Node         `json:"updates,omitempty"`
	Deletes    []string       `json:"deletes,omitempty"`
	RelCreates []Relationship `json:"relCreates,omitempty"`
	RelUpdates []Relationship `json:"relUpdates,omitempty"`
	RelDeletes []Relationship `json:"relDeletes,omitempty"`
}

func (c ChangeSet) Empty() bool {
	return len(c.Creates)+len(c.Updates)+len(c.Deletes)+len(c.RelCreates)+len(c.RelUpdates)+len(c.RelDeletes) == 0
}

type ValidateResult struct {
	Valid       bool           `json:"valid"`
	Diagnostics []Diagnostic   `json:"diagnostics"`
	ChangeSet   ChangeSet      `json:"changeSet"`
	DiffSummary map[string]int `json:"diffSummary"`
}
