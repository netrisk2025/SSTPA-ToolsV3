package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"

	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/api"
	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/store"
)

func env(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

func enabled(key string) bool { v, _ := strconv.ParseBool(os.Getenv(key)); return v }
func run(ctx context.Context) error {
	seed, e := store.Seed(store.SeedOptions{FireSatPath: os.Getenv("FIRESAT_SEED_PATH"), ReferencePath: os.Getenv("REFERENCE_SEED_PATH"), DevUsers: enabled("SEED_DEV_USERS"), AutoBootstrap: enabled("AUTO_BOOTSTRAP_ADMIN")})
	if e != nil {
		return e
	}
	var db store.GraphStore
	switch env("STORE_DRIVER", "memory") {
	case "memory":
		db = store.NewMemoryStore(seed)
	case "neo4j":
		db, e = store.NewNeo4jStore(ctx, env("NEO4J_URI", "neo4j://localhost:7687"), env("NEO4J_USER", "neo4j"), os.Getenv("NEO4J_PASSWORD"), seed)
		if e != nil {
			return e
		}
	default:
		return fmt.Errorf("invalid STORE_DRIVER")
	}
	defer db.Close(context.Background())
	srv := &http.Server{Addr: ":" + env("PORT", "8080"), Handler: api.NewRouter(db), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 30 * time.Second, WriteTimeout: 90 * time.Second, IdleTimeout: 90 * time.Second}
	done := make(chan error, 1)
	go func() { done <- srv.ListenAndServe() }()
	slog.Info("SSTPA backend", "address", srv.Addr, "driver", db.Driver())
	select {
	case err := <-done:
		if !errors.Is(err, http.ErrServerClosed) {
			return err
		}
	case <-ctx.Done():
		shutdown, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		if e := srv.Shutdown(shutdown); e != nil {
			return e
		}
	}
	return nil
}

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if e := run(ctx); e != nil {
		slog.Error("server stopped", "error", e)
		os.Exit(1)
	}
}
