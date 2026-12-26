// Package api exposes the SSTPA REST contract.
package api

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha512"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promhttp"

	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/engine"
	"github.com/netrisk2025/sstpa-tools-v3/backend/internal/store"
)

type P = store.Props
type session struct {
	user, uuid, credential, lastTouch string
	expires                           time.Time
}
type Server struct {
	db       store.GraphStore
	start    time.Time
	mu       sync.Mutex
	key      []byte
	sessions map[string]session
	model    ModelTranslator
}
type request struct {
	*http.Request
	*store.State
	user *store.User
	api  *Server
}
type endpoint func(*request) (any, error)
type download struct {
	data           []byte
	mime, filename string
}

var unauthorized = errors.New("authentication required")
var unavailable = errors.New("model translator unavailable")

func (r *request) param(name string) string { return chi.URLParam(r.Request, name) }
func (r *request) q(name string) string     { return r.URL.Query().Get(name) }
func (r *request) num(name string, def, limit int) int {
	v, e := strconv.Atoi(r.q(name))
	if e != nil || v < 0 {
		return def
	}
	return min(v, limit)
}

func (r *request) body(v any) error {
	d := json.NewDecoder(r.Body)
	var raw json.RawMessage
	if e := d.Decode(&raw); e != nil {
		return fmt.Errorf("invalid request body: %w", e)
	}
	if len(raw) == 0 || raw[0] != '{' {
		return errors.New("expected JSON object")
	}
	if e := json.Unmarshal(raw, v); e != nil {
		return fmt.Errorf("invalid request body: %w", e)
	}
	if d.Decode(new(any)) != io.EOF {
		return errors.New("expected one JSON value")
	}
	return nil
}

func send(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func fail(w http.ResponseWriter, e error) {
	status, code := 400, "VALIDATION_ERROR"
	switch {
	case errors.Is(e, unauthorized):
		status, code = 401, "UNAUTHORIZED"
	case errors.Is(e, engine.ErrForbidden) || errors.Is(e, store.ErrReadOnly):
		status, code = 403, "FORBIDDEN"
	case errors.Is(e, engine.ErrNotFound):
		status, code = 404, "NOT_FOUND"
	case errors.Is(e, engine.ErrConflict):
		status, code = 409, "VERSION_CONFLICT"
	case errors.Is(e, unavailable):
		status, code = 501, "NOT_IMPLEMENTED"
	case errors.Is(e, context.DeadlineExceeded):
		status, code = 504, "TIMEOUT"
	}
	send(w, status, P{"error": P{"code": code, "message": e.Error(), "ruleId": code, "details": []any{}}})
}

func (s *Server) handler(f endpoint, write, public, admin bool) http.HandlerFunc {
	return func(w http.ResponseWriter, req *http.Request) {
		req.Body = http.MaxBytesReader(w, req.Body, 16<<20)
		w.Header().Set("Cache-Control", "no-store")
		var value any
		session := s.lookup(req)
		if !public && session.user == "" {
			fail(w, unauthorized)
			return
		}
		run := func(st *store.State) error {
			u := st.Users[session.user]
			if !public && (u == nil || u.Status != store.Active || session.uuid != u.UUID || session.credential != st.Passwords[u.UserName] || session.lastTouch != u.LastTouch) {
				return unauthorized
			}
			if admin && u.Role == store.UserRole {
				return engine.ErrForbidden
			}
			var e error
			value, e = f(&request{req, st, u, s})
			return e
		}
		var err error
		if write {
			err = s.db.RunTx(req.Context(), run)
		} else {
			var st *store.State
			st, err = s.db.Snapshot(req.Context())
			if err == nil {
				err = run(st)
			}
		}
		if err != nil && !errors.Is(err, engine.ErrDryRun) {
			fail(w, err)
			return
		}
		if d, ok := value.(download); ok {
			w.Header().Set("Content-Type", d.mime)
			if d.filename != "" {
				w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", d.filename))
			}
			_, _ = w.Write(d.data)
			return
		}
		send(w, 200, value)
	}
}

func NewRouter(db store.GraphStore, translator ...ModelTranslator) http.Handler {
	s := &Server{db: db, start: time.Now(), sessions: map[string]session{}, key: make([]byte, 48), model: RealTranslator{}}
	if len(translator) > 0 && translator[0] != nil {
		s.model = translator[0]
	}
	rand.Read(s.key)
	r := chi.NewRouter()
	reg := prometheus.NewRegistry()
	counter := prometheus.NewCounterVec(prometheus.CounterOpts{Name: "sstpa_http_requests_total", Help: "Requests served."}, []string{"method", "route", "status"})
	latency := prometheus.NewHistogramVec(prometheus.HistogramOpts{Name: "sstpa_http_request_duration_seconds", Help: "Request latency."}, []string{"method", "route"})
	reg.MustRegister(counter, latency)
	r.Use(func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
			start := time.Now()
			ww := middleware.NewWrapResponseWriter(w, req.ProtoMajor)
			next.ServeHTTP(ww, req)
			path := chi.RouteContext(req.Context()).RoutePattern()
			elapsed := time.Since(start)
			counter.WithLabelValues(req.Method, path, strconv.Itoa(ww.Status())).Inc()
			latency.WithLabelValues(req.Method, path).Observe(elapsed.Seconds())
			slog.Info("request", "method", req.Method, "route", path, "status", ww.Status(), "duration", elapsed)
		})
	}, middleware.Recoverer, cors)
	r.Handle("/metrics", promhttp.HandlerFor(reg, promhttp.HandlerOpts{}))
	r.NotFound(func(w http.ResponseWriter, _ *http.Request) { fail(w, engine.ErrNotFound) })
	route := func(method, path string, write, public bool, f endpoint) {
		r.Method(method, "/api"+path, s.handler(f, write, public, strings.HasPrefix(path, "/admin/")))
	}
	for path, f := range map[string]endpoint{"/health": health,
		"/capabilities":          capabilities,
		"/product":               func(r *request) (any, error) { return r.Product, nil },
		"/help":                  func(r *request) (any, error) { return r.Help, nil },
		"/auth/bootstrap-status": bootstrapStatus} {
		route("GET", path, false, true, f)
	}
	route("POST", "/auth/bootstrap", true, true, bootstrap)
	route("POST", "/auth/login", false, true, login)
	for path, f := range map[string]endpoint{
		"/auth/me":                              me,
		"/hierarchy":                            hierarchy,
		"/soi/{hid}/graph":                      graph,
		"/nodes/{id}":                           node,
		"/nodes":                                search,
		"/search":                               search,
		"/context/{id}":                         node,
		"/trace/matrix":                         matrix,
		"/trace/criticality":                    criticality,
		"/loss/{lossId}/tree":                   tree,
		"/loss/{lossId}/paths":                  paths,
		"/goalkeeper/list":                      goals,
		"/goalkeeper/{rootGoalId}":              goal,
		"/controls/baseline":                    baseline,
		"/reference/frameworks":                 frameworks,
		"/reference/nodes":                      reference,
		"/reference/nodes/{externalId}":         reference,
		"/reports/types":                        reports,
		"/messages":                             messages,
		"/messages/unread-count":                unread,
		"/messages/{messageId}":                 message,
		"/admin/users":                          users,
		"/admin/users/{userName}/owned-summary": owned,
		"/admin/messages":                       messages,
		"/admin/sandboxes":                      sandboxes,
		"/admin/status":                         health,
		"/model/sysml":                          modelRead,
		"/model/kerml":                          modelRead,
		"/model/profile":                        modelRead,
	} {
		route("GET", path, false, false, f)
	}
	for path, f := range map[string]endpoint{"/auth/logout": logout,
		"/relationships/validate":           validateRel,
		"/goalkeeper/{rootGoalId}/validate": goal,
		"/controls/baseline/generate":       generate,
		"/controls/baseline/expand":         generate,
		"/reports/generate":                 report,
		"/model/validate":                   modelWrite} {
		route("POST", path, false, false, f)
	}
	for path, f := range map[string]endpoint{
		"/example/reset":                       reset,
		"/commit":                              commit,
		"/trace/commit":                        trace,
		"/trace/acknowledge":                   ack,
		"/loss/{lossId}/autobuild":             loss,
		"/loss/{lossId}/validate":              loss,
		"/loss/{lossId}/commit":                loss,
		"/controls/baseline/commit":            controls,
		"/reference/clone":                     clone,
		"/messages":                            sendMessage,
		"/messages/{messageId}/reply":          sendMessage,
		"/messages/{messageId}/read":           messageAction,
		"/admin/users":                         addUser,
		"/admin/users/{userName}/disenroll":    disenroll,
		"/admin/transfer-ownership":            transfer,
		"/admin/messages/{messageId}/transfer": messageAction,
		"/admin/messages/{messageId}/restore":  messageAction,
		"/admin/sandboxes/{hid}/transfer":      sandboxAction,
		"/model/commit":                        modelWrite,
	} {
		route("POST", path, true, false, f)
	}
	route("PATCH", "/admin/users/{userName}", true, false, patchUser)
	route("DELETE", "/messages/{messageId}", true, false, messageAction)
	route("DELETE", "/admin/messages/{messageId}", true, false, messageAction)
	route("DELETE", "/admin/sandboxes/{hid}", true, false, sandboxAction)
	return r
}

func cors(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		switch origin {
		case "http://localhost:5173", "http://127.0.0.1:5173", "http://localhost:1420", "http://127.0.0.1:1420", "tauri://localhost", "https://tauri.localhost", "http://tauri.localhost":
			w.Header().Set("Access-Control-Allow-Origin", origin)
			w.Header().Add("Vary", "Origin")
			w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Authorization, Content-Type")
		}
		if r.Method == "OPTIONS" {
			w.WriteHeader(204)
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) signature(token string) string {
	mac := hmac.New(sha512.New384, s.key)
	mac.Write([]byte(token))
	return base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
}

func (s *Server) lookup(r *http.Request) session {
	token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	if !ok {
		return session{}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	key := s.signature(token)
	v := s.sessions[key]
	if time.Now().After(v.expires) {
		delete(s.sessions, key)
		return session{}
	}
	return v
}

func (s *Server) count() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	for k, v := range s.sessions {
		if time.Now().After(v.expires) {
			delete(s.sessions, k)
		}
	}
	return len(s.sessions)
}

func health(r *request) (any, error) {
	counts := map[string]int{}
	for _, n := range r.Nodes {
		counts[n.Label]++
	}
	return P{"status": "ok", "storeDriver": r.api.db.Driver(), "neo4jVersion": r.api.db.Version(), "schemaVersion": "7.0", "uptimeSeconds": int(time.Since(r.api.start).Seconds()), "nodeCounts": counts, "activeSessions": r.api.count(), "lastBackup": nil, "revision": r.Revision}, nil
}

func capabilities(r *request) (any, error) {
	_, stub := r.api.model.(StubTranslator)
	return P{"apiVersion": "3.0.0", "schemaVersion": "7.0", "features": P{"model.translate.read": !stub, "model.translate.write": !stub, "model.profile.read": !stub, "loss.elk": true, "loss.scenario": true, "controls.cnssi1253": true, "controls.cref": true, "controls.csa": true, "reference.read": true, "example.reset": true}}, nil
}

func hasRoot(s *store.State) bool {
	for _, u := range s.Users {
		if u.Role == store.Root {
			return true
		}
	}
	return false
}

func bootstrapStatus(r *request) (any, error) { return P{"needsRootAdmin": !hasRoot(r.State)}, nil }

type credentials struct {
	UserName, DisplayName, Email, Password, AdminPassword, Role, Status, NewPassword, NewUserName, Action string
	IsAdmin                                                                                               *bool
}

func bootstrap(r *request) (any, error) {
	if hasRoot(r.State) {
		return nil, engine.ErrConflict
	}
	var q credentials
	if e := r.body(&q); e != nil {
		return nil, e
	}
	return r.Enroll(q.UserName, q.DisplayName, q.Email, q.Password, store.Root)
}

func login(r *request) (any, error) {
	var q credentials
	if e := r.body(&q); e != nil {
		return nil, e
	}
	if !r.Authenticate(q.UserName, q.Password) {
		return nil, unauthorized
	}
	b := make([]byte, 48)
	rand.Read(b)
	token := base64.RawURLEncoding.EncodeToString(b)
	u := r.Users[q.UserName]
	r.api.mu.Lock()
	r.api.sessions[r.api.signature(token)] = session{u.UserName, u.UUID, r.Passwords[u.UserName], u.LastTouch, time.Now().Add(12 * time.Hour)}
	r.api.mu.Unlock()
	return P{"token": token, "user": u}, nil
}

func logout(r *request) (any, error) {
	r.api.mu.Lock()
	defer r.api.mu.Unlock()
	delete(r.api.sessions, r.api.signature(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")))
	return P{"ok": true}, nil
}

func me(r *request) (any, error) { return r.user, nil }
