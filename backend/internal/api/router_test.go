package api

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/store"
)

type client struct {
	t     *testing.T
	h     http.Handler
	token string
}

func newClient(t *testing.T, dev bool) *client {
	t.Helper()
	seed, e := store.Seed(store.SeedOptions{DevUsers: dev})
	if e != nil {
		t.Fatal(e)
	}
	return &client{t, NewRouter(store.NewMemoryStore(seed)), ""}
}

func (c *client) call(method, path string, p any, status int) P {
	c.t.Helper()
	var b []byte
	if p != nil {
		b, _ = json.Marshal(p)
	}
	r := httptest.NewRequest(method, path, bytes.NewReader(b))
	r.Header.Set("Authorization", "Bearer "+c.token)
	w := httptest.NewRecorder()
	c.h.ServeHTTP(w, r)
	if w.Code != status {
		c.t.Fatalf("%s %s: got %d, want %d: %.500s", method, path, w.Code, status, w.Body.String())
	}
	out := P{}
	if strings.HasPrefix(w.Header().Get("Content-Type"), "application/json") && strings.HasPrefix(w.Body.String(), "{") {
		if e := json.Unmarshal(w.Body.Bytes(), &out); e != nil {
			c.t.Fatal(e)
		}
	} else {
		out["raw"] = w.Body.String()
	}
	return out
}

func (c *client) login(name string) {
	c.t.Helper()
	c.token = c.call("POST", "/api/auth/login", P{"userName": name, "password": name}, 200)["token"].(string)
}

func TestBootstrap(t *testing.T) {
	c := newClient(t, false)
	if c.call("GET", "/api/auth/bootstrap-status", nil, 200)["needsRootAdmin"] != true {
		t.Fatal("bootstrap status")
	}
	q := P{"userName": "boss", "email": "root@example.org", "password": "boss"}
	c.call("POST", "/api/auth/bootstrap", q, 200)
	c.call("POST", "/api/auth/bootstrap", q, 409)
	c.call("GET", "/api/auth/me", nil, 401)
	c.login("boss")
	if c.call("GET", "/api/auth/me", nil, 200)["role"] != store.Root {
		t.Fatal("role")
	}
	c.call("POST", "/api/auth/logout", nil, 200)
	c.call("GET", "/api/auth/me", nil, 401)
}

func TestGraphHTTP(t *testing.T) {
	c := newClient(t, true)
	c.login("engineer")
	for _, path := range []string{"/health", "/product", "/capabilities", "/help", "/hierarchy", "/soi/SYS_1_0/graph?depth=2", "/nodes/EL_1_1", "/nodes?type=Asset", "/search?q=FireSat", "/context/INT_1_1", "/trace/matrix?soi=SYS_1_0&asset=AST_1_1", "/trace/criticality?soi=SYS_1_0", "/goalkeeper/list?soi=SYS_1_0", "/goalkeeper/G_1_1", "/reference/frameworks", "/reference/nodes?framework=ATT%26CK", "/reference/nodes/T1078?framework=ATT%26CK", "/reports/types", "/controls/baseline?soi=SYS_1_0"} {
		c.call("GET", "/api"+path, nil, 200)
	}
	sysml := c.call("GET", "/api/model/sysml?scope=SOI&soi=SYS_1_0", nil, 200)["raw"].(string)
	if !strings.Contains(sysml, "System Model") {
		t.Fatalf("expected SysML output, got: %.200s", sysml)
	}
	kerml := c.call("GET", "/api/model/kerml?scope=SOI&soi=SYS_1_0", nil, 200)["raw"].(string)
	if !strings.Contains(kerml, "Security Analysis") {
		t.Fatalf("expected KerML output, got: %.200s", kerml)
	}
	prof := c.call("GET", "/api/model/profile", nil, 200)["raw"].(string)
	if !strings.Contains(prof, "SSTPA Profile") {
		t.Fatalf("expected profile output, got: %.200s", prof)
	}
	val := c.call("POST", "/api/model/validate", P{"language": "SYSML", "text": sysml, "soiHID": "SYS_1_0", "toolId": "sstpa.main"}, 200)
	if val["valid"] != true {
		t.Fatalf("expected valid SysML round-trip, got: %v", val)
	}
	c.call("GET", "/api/admin/users", nil, 403)
	c.call("POST", "/api/commit", P{"updateNodes": []P{{"id": "ATT&CK:T1078", "properties": P{"Name": "override"}}}}, 403)
	c.call("POST", "/api/commit", P{"updateNodes": []P{{"id": "EL_1_1", "properties": P{"Name": "New component"}}}}, 200)
	c.call("POST", "/api/reference/clone", P{"targetNodeId": "ATK_1_2", "refFramework": "ATT&CK", "refExternalId": "T1078"}, 200)
	c.call("POST", "/api/goalkeeper/G_1_1/validate", nil, 200)
	c.call("POST", "/api/trace/commit", P{"soiHID": "SYS_1_0", "assetHID": "AST_1_1", "cells": []P{{"entityHID": "INT_1_1", "stateHID": "ST_1_1", "type": "TRANSPORTS"}}}, 200)
	c.call("POST", "/api/loss/LOS_1_1/autobuild", P{}, 200)
	c.call("GET", "/api/loss/LOS_1_1/tree", nil, 200)
	c.call("GET", "/api/loss/LOS_1_1/paths?pageSize=1", nil, 200)
	c.call("POST", "/api/loss/LOS_1_1/commit", P{"expectedVersion": 0}, 409)
	c.call("POST", "/api/loss/LOS_1_1/validate", P{}, 200)
	q := P{"soiHID": "SYS_1_0", "integrityImpact": "LOW", "selectedCSA": []string{"CSA-1"}}
	baseline := c.call("POST", "/api/controls/baseline/generate", q, 200)
	q["baseline"] = baseline
	c.call("POST", "/api/controls/baseline/commit", q, 200)
	doc := c.call("POST", "/api/reports/generate", P{"reportType": "srtm", "format": "docx", "soiHID": "SYS_1_0"}, 200)
	if !strings.HasPrefix(doc["raw"].(string), "PK") {
		t.Fatal("docx")
	}
	c.call("POST", "/api/example/reset", nil, 200)
	if !strings.Contains(c.call("GET", "/metrics", nil, 200)["raw"].(string), "sstpa_http_requests_total") {
		t.Fatal("metrics")
	}
}

func TestAdminAndMailbox(t *testing.T) {
	c := newClient(t, true)
	c.login("rootadmin")
	q := P{"userName": "admin", "email": "admin@test", "role": "ADMIN", "password": "admin"}
	c.call("POST", "/api/admin/users", q, 403)
	q["adminPassword"] = "rootadmin"
	c.call("POST", "/api/admin/users", q, 200)
	c.call("PATCH", "/api/admin/users/rootadmin", P{"status": "SUSPENDED"}, 403)
	c.call("POST", "/api/admin/users", P{"userName": "trainee", "password": "trainee", "email": "trainee@test"}, 200)
	c.login("admin")
	c.call("POST", "/api/commit", P{"updateNodes": []P{{"id": "EL_1_1", "properties": P{"Name": "Forbidden"}}}}, 403)
	c.call("GET", "/api/admin/status", nil, 200)
	c.call("PATCH", "/api/admin/users/admin", P{"status": "SUSPENDED"}, 403)
	c.login("engineer")
	m := c.call("POST", "/api/messages", P{"recipient": "trainee", "subject": "Review", "body": "Check link"}, 200)
	path := "/api/messages/" + m["messageId"].(string)
	c.login("trainee")
	c.call("GET", path, nil, 200)
	c.call("POST", path+"/read", nil, 200)
	c.call("POST", path+"/reply", P{"body": "Reviewed"}, 200)
	c.call("DELETE", path, nil, 200)
	c.call("GET", "/api/messages/unread-count", nil, 200)
	c.call("GET", "/api/messages?sortBy=subject", nil, 200)
	trainee := c.token
	c.login("rootadmin")
	c.call("GET", "/api/admin/users/trainee/owned-summary", nil, 200)
	c.call("POST", "/api/admin/users/trainee/disenroll", P{"confirm": true}, 400)
	c.call("POST", "/api/admin/users/trainee/disenroll", P{"confirm": true, "messageDisposition": "TRANSFER", "toUserName": "engineer"}, 200)
	c.token = trainee
	c.call("GET", "/api/auth/me", nil, 401)
}

func TestAdminTransferAndRevocation(t *testing.T) {
	c := newClient(t, true)
	c.login("engineer")
	token := c.token
	c.call("POST", "/api/commit", P{"soiHID": "SYS_1_0", "createNodes": []P{{"label": "Sandbox", "properties": P{"Name": "Private sandbox"}}, {"label": "Component", "parentId": "SYS_1_0", "parentRelType": "HAS_ELEMENT"}}}, 200)
	c.login("rootadmin")
	c.call("POST", "/api/admin/users", P{"userName": "newowner", "password": "temp", "email": "new@example.com"}, 200)
	c.call("POST", "/api/admin/users/engineer/disenroll", P{"confirm": true, "messageDisposition": "DELETE"}, 400)
	c.call("POST", "/api/admin/transfer-ownership", P{"fromUserName": "engineer", "toUserName": "rootadmin"}, 403)
	c.call("POST", "/api/admin/transfer-ownership", P{"fromUserName": "engineer", "toUserName": "newowner"}, 200)
	c.call("POST", "/api/admin/sandboxes/SB_null_1/transfer", P{"toUserName": "newowner"}, 200)
	c.call("PATCH", "/api/admin/users/engineer", P{"action": "suspend"}, 200)
	c.call("PATCH", "/api/admin/users/engineer", P{"action": "reinstate"}, 200)
	c.token = token
	c.call("GET", "/api/auth/me", nil, 401)
}

func TestCORSAndMalformedRequests(t *testing.T) {
	c := newClient(t, true)
	req := httptest.NewRequest("OPTIONS", "/api/commit", nil)
	req.Header.Set("Origin", "tauri://localhost")
	w := httptest.NewRecorder()
	c.h.ServeHTTP(w, req)
	if w.Code != 204 || w.Header().Get("Access-Control-Allow-Origin") != "tauri://localhost" {
		t.Fatal("CORS")
	}
	c.login("engineer")
	c.call("POST", "/api/commit", []string{}, 400)
	c.call("POST", "/api/commit", P{"expectedVersion": 99}, 409)
	c.call("POST", "/api/relationships/validate", P{"sourceId": "ST_1_1", "targetId": "INT_1_1", "type": "TRANSITIONS_TO"}, 200)
}

func realFireSatSeed(t *testing.T) *store.State {
	t.Helper()
	seed, e := store.Seed(store.SeedOptions{
		FireSatPath:   "../../../example-data/firesat/firesat-seed.json",
		ReferencePath: "../../../sustainment/seed/reference-seed.json",
		DevUsers:      true,
	})
	if e != nil {
		t.Fatalf("load real seeds: %v", e)
	}
	return seed
}

func TestRealFireSatAndReferenceRoundTrip(t *testing.T) {
	seed := realFireSatSeed(t)
	c := &client{t, NewRouter(store.NewMemoryStore(seed)), ""}
	c.login("engineer")

	caps := c.call("GET", "/api/capabilities", nil, 200)["features"].(map[string]any)
	if caps["model.translate.read"] != true || caps["model.translate.write"] != true {
		t.Fatalf("model capabilities should be enabled: %v", caps)
	}
	sysml := c.call("GET", "/api/model/sysml?scope=SOI&soi=SYS_1.1.2_0", nil, 200)["raw"].(string)
	if !strings.Contains(sysml, "Fire Detection Payload") {
		t.Fatalf("expected Fire Detection Payload in SysML: %.300s", sysml)
	}
	valSys := c.call("POST", "/api/model/validate", P{"language": "SYSML", "text": sysml, "soiHID": "SYS_1.1.2_0", "toolId": "sstpa.main"}, 200)
	if valSys["valid"] != true {
		t.Fatalf("FireSat SysML round-trip failed: %v", valSys)
	}
	kerml := c.call("GET", "/api/model/kerml?scope=SOI&soi=SYS_1.1.2_0", nil, 200)["raw"].(string)
	if !strings.Contains(kerml, "Security Analysis") {
		t.Fatalf("expected Security Analysis in KerML: %.300s", kerml)
	}
	valKer := c.call("POST", "/api/model/validate", P{"language": "KERML", "text": kerml, "soiHID": "SYS_1.1.2_0", "toolId": "sstpa.main"}, 200)
	if valKer["valid"] != true {
		t.Fatalf("FireSat KerML round-trip failed: %v", valKer)
	}
	// Verify report with live SysML/KerML appendix
	rep := c.call("POST", "/api/reports/generate", P{"reportType": "system-description", "format": "md", "soiHID": "SYS_1.1.2_0", "includeModelAppendix": true}, 200)
	if !strings.Contains(rep["raw"].(string), "System Model") {
		t.Fatalf("expected SysML appendix in report")
	}
}

func TestRealFireSatAnalysis(t *testing.T) {
	const soi = "SYS_1.1.2_0"
	seed := realFireSatSeed(t)
	c := &client{t, NewRouter(store.NewMemoryStore(seed)), ""}
	c.login("engineer")

	losses := seed.List("Loss", "")
	if len(losses) == 0 {
		t.Fatal("no seeded losses")
	}
	for _, loss := range losses {
		path := "/api/loss/" + loss.ID
		tree := c.call("GET", path+"/tree", nil, 200)
		props := tree["loss"].(P)["properties"].(P)
		if props["TreeIsValid"] != true || len(tree["findings"].([]any)) != 0 || len(tree["edges"].([]any)) == 0 {
			t.Fatalf("%s invalid on open: %v", loss.ID, tree["findings"])
		}
		check := c.call("POST", path+"/validate", nil, 200)
		if check["status"] != "ANALYST_REFINED" || len(check["findings"].([]any)) != 0 {
			t.Fatalf("%s validation: %v, %v", loss.ID, check["status"], check["findings"])
		}
		paths := c.call("GET", path+"/paths", nil, 200)
		if paths["totalExact"] != "1" || len(paths["paths"].([]any)) != 1 || props["PathCount"] != float64(1) {
			t.Fatalf("%s inconsistent paths: %v", loss.ID, paths)
		}
	}

	generated := c.call("POST", "/api/controls/baseline/generate", P{
		"soiHID": soi, "confidentialityImpact": "HIGH", "integrityImpact": "MODERATE", "availabilityImpact": "LOW",
	}, 200)
	controls := generated["controls"].([]any)
	if len(controls) == 0 {
		t.Fatal("empty CNSSI baseline")
	}
	byID := map[string]P{}
	for _, v := range controls {
		ctrl := v.(P)
		id := ctrl["ControlID"].(string)
		sources := ctrl["sources"].([]any)
		reasons := ctrl["SelectedBy"].([]any)
		if byID[id] != nil || len(sources) != 1 || sources[0] != "CNSSI1253" || len(reasons) == 0 {
			t.Fatalf("missing or duplicate CNSSI selection: %v", ctrl)
		}
		byID[id] = ctrl
		for _, raw := range reasons {
			reason := raw.(P)
			if reason["SourceID"] != "CNSSI_1253:NSS-"+id || reason["AllocationSymbol"] != "X" {
				t.Fatalf("incorrect allocation for %s: %v", id, reason)
			}
		}
	}
	want := map[string]string{"PrivacyBaseline": "", "Confidentiality": "HIGH", "Integrity": "MODERATE", "Availability": "LOW"}
	for _, raw := range byID["AC-1"]["SelectedBy"].([]any) {
		reason := raw.(P)
		basis := reason["Basis"].(string)
		if level, ok := want[basis]; !ok || level != reason["ImpactLevel"] || reason["SecurityObjective"] != strings.TrimSuffix(basis, "Baseline") {
			t.Fatalf("unexpected AC-1 provenance: %v", reason)
		}
		delete(want, basis)
	}
	if len(want) != 0 || len(byID["SC-12"]["SelectedBy"].([]any)) != 2 {
		t.Fatalf("incorrect impact or privacy selection: missing %v, SC-12 %v", want, byID["SC-12"])
	}

	b := c.call("GET", "/api/controls/baseline?soi="+soi, nil, 200)
	node := b["node"].(P)["properties"].(P)
	rows := b["controls"].([]any)
	if node["Status"] != "REVIEWED" || b["baseline"].(P)["schema"] != "SSTPA-CB-1.0" || len(rows) == 0 || len(b["mappedControls"].([]any)) != len(rows) {
		t.Fatalf("invalid FireSat baseline: status %v, controls %d", node["Status"], len(rows))
	}
	for _, v := range rows {
		row := v.(P)
		ctrl := seed.Nodes[row["MappedControl"].(string)]
		if ctrl == nil || ctrl.S("ControlID") != row["ControlID"] || ctrl.Name() != row["ControlName"] ||
			row["Family"] == "" || row["Selected"] != true || row["TailoredOut"] != false ||
			row["Status"] != "Implemented" || len(row["SelectedBy"].([]any)) == 0 ||
			row["RequirementCount"] != float64(len(seed.Edges(ctrl.ID, "HAS_REQUIREMENT", ""))) {
			t.Fatalf("invalid mapped control: %v", row)
		}
	}

	// Committing runs the use case derivation against the actual graph.
	q := P{"soiHID": soi, "baseline": b["baseline"], "expectedVersion": b["revision"]}
	saved := c.call("POST", "/api/controls/baseline/commit", q, 200)
	if saved["revision"] != b["revision"].(float64)+1 {
		t.Fatalf("revision did not advance: %v", saved["revision"])
	}
	c.call("POST", "/api/controls/baseline/commit", q, 409)
	uc := c.call("GET", "/api/nodes/UC_1.1.2_1", nil, 200)["node"].(P)["properties"].(P)
	if uc["Name"] != "Report a wildfire" || uc["IsComplete"] != true {
		t.Fatalf("incomplete use case: %v", uc)
	}
	req := seed.First("FUN_1.1.2_1", "HAS_REQUIREMENT")
	if req == nil || req.Label != "Requirement" || len(seed.Edges("PUR_1.1.2_1", "HAS_REQUIREMENT", req.ID)) != 1 {
		t.Fatal("missing thermal frame requirement or purpose allocation")
	}

	for _, ref := range []string{"EMB3D:TID-101", "ATT&CK:TA0001"} {
		framework, id, _ := strings.Cut(ref, ":")
		cloned := c.call("POST", "/api/reference/clone", P{
			"targetNodeId": "ATK_1.1.2_1", "refFramework": framework, "refExternalId": id, "overwriteNonNull": true,
		}, 200)
		rels := cloned["createdRelationships"].([]any)
		if len(rels) != 1 || rels[0].(P)["type"] != "REFERENCES" || rels[0].(P)["targetId"] != ref {
			t.Fatalf("missing attack reference to %s: %v", ref, rels)
		}
	}
}
