package store

import (
	"context"
	"reflect"
	"sync"
)

type MemoryStore struct {
	mu sync.RWMutex
	s  *State
}

func NewMemoryStore(initial ...*State) *MemoryStore {
	s := Empty()
	if len(initial) > 0 {
		s = initial[0]
	}
	snapshot, err := Copy(s)
	if err != nil {
		panic(err)
	}
	return &MemoryStore{s: snapshot}
}

func (m *MemoryStore) Driver() string              { return "memory" }
func (m *MemoryStore) Version() string             { return "" }
func (m *MemoryStore) Close(context.Context) error { return nil }
func (m *MemoryStore) Snapshot(ctx context.Context) (*State, error) {
	m.mu.RLock()
	defer m.mu.RUnlock()
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	return Copy(m.s)
}

func (m *MemoryStore) RunTx(ctx context.Context, fn func(*State) error) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if err := ctx.Err(); err != nil {
		return err
	}
	next, err := Copy(m.s)
	if err != nil {
		return err
	}
	if err = fn(next); err != nil {
		return err
	}
	if !reflect.DeepEqual(next.Reference, m.s.Reference) {
		return ErrReadOnly
	}
	next.Revision = m.s.Revision + 1
	next, err = Copy(next)
	if err != nil {
		return err
	}
	if err = ctx.Err(); err != nil {
		return err
	}
	m.s = next
	return nil
}
