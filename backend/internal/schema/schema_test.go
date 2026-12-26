package schema

import (
	"strings"
	"testing"
)

func TestVocabulary(t *testing.T) {
	if len(Labels) != 39 || len(Rules["AT_RELATES_TO"]) != 12 || len(Rules["HAS_REQUIREMENT"]) != 9 {
		t.Fatal("catalog sizes")
	}
	for i, p := range strings.Fields("CAP SB SYS ENV CNN INT FUN EL PUR ST CS AST CST REQ VAL CTRL CM VER CAL PM ACT FB CP HAZ CBL LOS ATK REG G SGY CX ASM JUS SOL UC PRS SEC FF DA") {
		d := Labels[Order[i]]
		if d.Prefix != p || d.Order != i || d.Domain == "" {
			t.Fatal(d)
		}
	}
	if HID("System", "1.2.3", 13) != "SYS_1.2.3_0" || Sequence("EL_1.2.3_4") != 4 || Index("EL_1.2.3_4") != "1.2.3" {
		t.Fatal("identity")
	}
	for typ, rules := range Rules {
		for _, r := range rules {
			if Labels[r.Source].Name == "" || typ != "REFERENCES" && Labels[r.Target].Name == "" || r.Cyclic && r.DAG {
				t.Fatal(r)
			}
		}
	}
	for _, r := range [][3]string{{"UseCase", "HAS_REQUIREMENT", "Requirement"}, {"Loss", "HAS_ATTACK", "Attack"}, {"State", "CONTAINS", "Asset"}, {"Attack", "AT_RELATES_TO", "Loss"}} {
		if _, ok := Match(r[0], r[1], r[2]); ok {
			t.Fatal(r)
		}
	}
}

func TestValidation(t *testing.T) {
	for _, p := range []map[string]any{{"Name": false}, {"Owner": "admin"}, {"AttackLevel": "OTHER"}, {"MetricsJSON": "["}, {"Name": nil}, {"unknown": 1}} {
		if Validate(Labels["Attack"].Properties, p, false) == nil {
			t.Fatal(p)
		}
	}
	for name, label := range Labels {
		if e := Validate(label.Properties, Defaults(label.Properties), true); e != nil {
			t.Fatal(name, e)
		}
	}
}
