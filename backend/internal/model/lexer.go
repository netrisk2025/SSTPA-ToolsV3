package model

import (
	"fmt"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"
)

type token struct {
	kind      byte // w word, q unrestricted name, s string, n number, b block comment, p punctuation, zero EOF
	text      string
	line, col int
}

type lexer struct {
	src            string
	lines          []string
	pos, line, col int
}

func (l *lexer) fail(t token, rule, msg string) {
	var excerpt string
	if t.line > 0 && t.line <= len(l.lines) {
		excerpt = strings.TrimSuffix(l.lines[t.line-1], "\r")
	}
	panic(Diagnostic{t.line, t.col, rule, "ERROR", msg, excerpt})
}
func (l *lexer) step() rune {
	r, n := utf8.DecodeRuneInString(l.src[l.pos:])
	l.pos += n
	if r == '\n' {
		l.line++
		l.col = 1
	} else {
		l.col++
	}
	return r
}
func (l *lexer) take(s string) bool {
	if !strings.HasPrefix(l.src[l.pos:], s) {
		return false
	}
	for range s {
		l.step()
	}
	return true
}
func (l *lexer) next() token {
	for {
		t := token{line: l.line, col: l.col}
		if l.pos == len(l.src) {
			return t
		}
		start := l.pos
		if l.take("//") {
			for l.pos < len(l.src) && l.step() != '\n' {
			}
			continue
		}
		if l.take("/*") {
			start = l.pos
			for l.pos < len(l.src) && !strings.HasPrefix(l.src[l.pos:], "*/") {
				l.step()
			}
			t.kind = 'b'
			t.text = l.src[start:l.pos]
			if !l.take("*/") {
				l.fail(t, "SYNTAX", "Unterminated block comment")
			}
			return t
		}
		r := l.step()
		if unicode.IsSpace(r) {
			continue
		}
		switch {
		case r == '\'' || r == '"':
			t.kind = 'q'
			if r == '"' {
				t.kind = 's'
			}
			var b strings.Builder
			for l.pos < len(l.src) {
				c := l.step()
				if c == r {
					t.text = b.String()
					return t
				}
				if c == '\n' || c == '\r' {
					l.fail(t, "SYNTAX", "Newline in quoted value")
				}
				if c == '\\' {
					old := l.src[l.pos-1:]
					decoded, _, rest, err := strconv.UnquoteChar(old, byte(r))
					if err != nil {
						l.fail(t, "SYNTAX", "Invalid escape sequence")
					}
					for stop := len(l.src) - len(rest); l.pos < stop; {
						l.step()
					}
					c = decoded
				}
				b.WriteRune(c)
			}
			l.fail(t, "SYNTAX", "Unterminated quoted value")
		case unicode.IsLetter(r) || r == '_':
			t.kind = 'w'
			for l.pos < len(l.src) {
				c, _ := utf8.DecodeRuneInString(l.src[l.pos:])
				if !unicode.IsLetter(c) && !unicode.IsDigit(c) && c != '_' {
					break
				}
				l.step()
			}
		case r >= '0' && r <= '9' || r == '-':
			t.kind = 'n'
			for l.pos < len(l.src) && strings.ContainsRune("0123456789eE+-.", rune(l.src[l.pos])) {
				l.step()
			}
		case strings.ContainsRune("{}<>()=;:#,*", r):
			t.kind = 'p'
			if r == ':' && !l.take(":") && l.take(">") {
				l.take(">")
			}
		default:
			l.fail(t, "SYNTAX", fmt.Sprintf("Unexpected character %q", r))
		}
		t.text = l.src[start:l.pos]
		return t
	}
}
