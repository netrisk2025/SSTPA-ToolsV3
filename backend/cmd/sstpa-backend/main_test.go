package main

import (
	"context"
	"testing"
)

func TestServerShutdown(t *testing.T) {
	for key, value := range map[string]string{"PORT": "0", "STORE_DRIVER": "memory", "SEED_DEV_USERS": "true", "REFERENCE_SEED_PATH": "", "FIRESAT_SEED_PATH": ""} {
		t.Setenv(key, value)
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if e := run(ctx); e != nil {
		t.Fatal(e)
	}
	t.Setenv("STORE_DRIVER", "unsupported")
	if e := run(ctx); e == nil {
		t.Fatal("invalid driver accepted")
	}
}
