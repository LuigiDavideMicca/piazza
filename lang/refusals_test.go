package lang

import (
	"go/ast"
	"go/parser"
	"go/token"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"testing"
)

// Every refusal the api answers a person with is a sentence the pages
// translate: the api's words are their own key. This reads the api's source
// for every sentence it can refuse with - passed to fail and failField, given
// to a rate limit, written in an ErrorBody, returned by the functions those
// call - and fails when a language has no words for one of them, or when a
// refusal is put together with + or Sprintf, which no table can hold: such
// a sentence is written with lang.Say and {marks}.
//
// The tables are the ones scripts/locales.ts writes: run it first.
func TestEveryRefusalIsTranslated(t *testing.T) {
	if !Built() {
		t.Fatal("no tables: run bun scripts/locales.ts first")
	}
	found := readRefusals(t)
	if len(found.keys) < 200 {
		t.Fatalf("only %d refusals found: the reading of the source is broken", len(found.keys))
	}
	for _, where := range found.joined {
		t.Errorf("%s: a refusal put together from pieces; write it with lang.Say and {marks}", where)
	}
	keys := make([]string, 0, len(found.keys))
	for key := range found.keys {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	missing := map[string]int{}
	for _, code := range codes[1:] {
		for _, key := range keys {
			if !Has(code, key) {
				missing[code]++
				t.Errorf("%s has no words for %q (%s)", code, key, found.keys[key])
			}
		}
	}
	t.Logf("%d refusals, each in %d languages", len(keys), len(codes)-1)
}

// Every {mark} in a sentence is in its translation too, and nothing else is:
// a value with no place to go, or a place no value fills, is a sentence that
// reads wrong in that language alone.
func TestMarksAreKept(t *testing.T) {
	if !Built() {
		t.Fatal("no tables: run bun scripts/locales.ts first")
	}
	for _, code := range codes[1:] {
		for key, words := range Keys(code) {
			if !sameMarks(key, words) {
				t.Errorf("%s: %q is %q, with other {marks}", code, key, words)
			}
		}
	}
}

func sameMarks(a, b string) bool {
	set := func(s string) string {
		var names []string
		for _, m := range mark.FindAllStringSubmatch(s, -1) {
			names = append(names, m[1])
		}
		sort.Strings(names)
		return strings.Join(slicesCompact(names), ",")
	}
	return set(a) == set(b)
}

func slicesCompact(s []string) []string {
	out := s[:0]
	for i, v := range s {
		if i == 0 || v != s[i-1] {
			out = append(out, v)
		}
	}
	return out
}

type refusals struct {
	keys   map[string]string // the sentence, and where it was first found
	joined []string          // where a refusal is put together from pieces
}

// what the source says, package by package: the api, and the packages whose
// words it passes on
type source struct {
	fset   *token.FileSet
	funcs  map[string]*ast.FuncDecl // by "pkg.Name"
	consts map[string][]string      // by name, every value a const of that name has in the package
}

func readRefusals(t *testing.T) refusals {
	src := source{fset: token.NewFileSet(), funcs: map[string]*ast.FuncDecl{}, consts: map[string][]string{}}
	var api []*ast.File
	for _, pkg := range []string{"api", "access", "policy", "voice"} {
		paths, _ := filepath.Glob(filepath.Join("..", pkg, "*.go"))
		for _, path := range paths {
			if strings.HasSuffix(path, "_test.go") || strings.HasSuffix(path, ".gen.go") {
				continue
			}
			file, err := parser.ParseFile(src.fset, path, nil, 0)
			if err != nil {
				t.Fatal(err)
			}
			if pkg == "api" {
				api = append(api, file)
			}
			ast.Inspect(file, func(n ast.Node) bool {
				switch d := n.(type) {
				case *ast.FuncDecl:
					if d.Recv == nil {
						src.funcs[pkg+"."+d.Name.Name] = d
					}
				case *ast.GenDecl:
					if d.Tok == token.CONST {
						for _, spec := range d.Specs {
							vs := spec.(*ast.ValueSpec)
							for i, name := range vs.Names {
								if i < len(vs.Values) {
									if lit, ok := vs.Values[i].(*ast.BasicLit); ok && lit.Kind == token.STRING {
										s, _ := strconv.Unquote(lit.Value)
										src.consts[pkg+"."+name.Name] = append(src.consts[pkg+"."+name.Name], s)
									}
								}
							}
						}
					}
				}
				return true
			})
		}
	}
	out := refusals{keys: map[string]string{}}
	seen := map[*ast.FuncDecl]bool{}
	for _, file := range api {
		for _, decl := range file.Decls {
			fn, ok := decl.(*ast.FuncDecl)
			if !ok || fn.Body == nil {
				continue
			}
			ast.Inspect(fn.Body, func(n ast.Node) bool {
				for _, e := range refusalsIn(n) {
					src.resolve("api", fn, e, &out, seen)
				}
				return true
			})
		}
	}
	return out
}

// the expressions a node refuses with
func refusalsIn(n ast.Node) []ast.Expr {
	switch x := n.(type) {
	case *ast.CallExpr:
		name := ""
		if id, ok := x.Fun.(*ast.Ident); ok {
			name = id.Name
		}
		switch {
		case name == "fail" && len(x.Args) == 3:
			return x.Args[2:]
		case name == "failField" && len(x.Args) == 4:
			return x.Args[3:]
		case (name == "throttle" || name == "throttleIP" || name == "throttleUser") && len(x.Args) > 0:
			return x.Args[len(x.Args)-1:]
		}
	case *ast.CompositeLit:
		if id, ok := x.Type.(*ast.Ident); ok && id.Name == "ErrorBody" {
			for _, el := range x.Elts {
				if kv, ok := el.(*ast.KeyValueExpr); ok {
					if key, ok := kv.Key.(*ast.Ident); ok && key.Name == "Error" {
						return []ast.Expr{kv.Value}
					}
				}
			}
		}
	}
	return nil
}

// resolve follows an expression to the sentences it can be: a literal, a
// const, lang.Say's key, what a variable of the function was given, what a
// function of ours returns
func (s source) resolve(pkg string, fn *ast.FuncDecl, e ast.Expr, out *refusals, seen map[*ast.FuncDecl]bool) {
	where := s.fset.Position(e.Pos()).String()
	switch x := e.(type) {
	case *ast.BasicLit:
		if x.Kind == token.STRING {
			value, _ := strconv.Unquote(x.Value)
			if _, ok := out.keys[value]; !ok && value != "" {
				out.keys[value] = where
			}
		}
	case *ast.ParenExpr:
		s.resolve(pkg, fn, x.X, out, seen)
	case *ast.IndexExpr:
		// one of a map's sentences, picked by a key
		if table, ok := x.X.(*ast.CompositeLit); ok {
			for _, el := range table.Elts {
				if kv, ok := el.(*ast.KeyValueExpr); ok {
					s.resolve(pkg, fn, kv.Value, out, seen)
				}
			}
		}
	case *ast.BinaryExpr:
		out.joined = append(out.joined, where)
	case *ast.Ident:
		if values, ok := s.consts[pkg+"."+x.Name]; ok {
			for _, v := range values {
				if _, ok := out.keys[v]; !ok {
					out.keys[v] = where
				}
			}
			return
		}
		// a variable: what it was given in this function. A parameter is
		// followed from the calls that pass it, which are read as well
		for _, given := range assignments(fn, x.Name) {
			s.resolve(pkg, fn, given, out, seen)
		}
	case *ast.CallExpr:
		callee, inPkg := "", pkg
		switch f := x.Fun.(type) {
		case *ast.Ident:
			callee = f.Name
		case *ast.SelectorExpr:
			if p, ok := f.X.(*ast.Ident); ok {
				inPkg, callee = p.Name, f.Sel.Name
			}
		}
		switch {
		case inPkg == "lang" && callee == "Say", inPkg == "fmt" && strings.HasPrefix(callee, "Sprint"):
			if callee != "Say" {
				out.joined = append(out.joined, where)
				return
			}
			s.resolve(pkg, fn, x.Args[0], out, seen)
			// a value that is itself words of ours ("in 5 minutes") is
			// translated in its place, and is a key as well
			for i := 2; i < len(x.Args); i += 2 {
				if call, ok := x.Args[i].(*ast.CallExpr); ok {
					s.resolve(pkg, fn, call, out, seen)
				}
			}
		default:
			// a function of ours: the sentences it returns. A method
			// (err.Error()) is a protocol's words, not a person's
			if decl, ok := s.funcs[inPkg+"."+callee]; ok && !seen[decl] {
				seen[decl] = true
				ast.Inspect(decl.Body, func(n ast.Node) bool {
					if ret, ok := n.(*ast.ReturnStmt); ok {
						for _, r := range ret.Results {
							if isStringish(r) {
								s.resolve(inPkg, decl, r, out, seen)
							}
						}
					}
					if _, ok := n.(*ast.FuncLit); ok {
						return false
					}
					return true
				})
			}
		}
	}
}

// a result that may be a sentence: a literal string, a const or variable, a
// call, a sum - not nil, a number, a bool or a struct
func isStringish(e ast.Expr) bool {
	switch x := e.(type) {
	case *ast.BasicLit:
		return x.Kind == token.STRING
	case *ast.Ident:
		return x.Name != "nil" && x.Name != "true" && x.Name != "false" && x.Name != "err"
	case *ast.BinaryExpr, *ast.CallExpr, *ast.ParenExpr:
		return true
	}
	return false
}

// what a name is given in a function: name := e, name = e, var name = e
func assignments(fn *ast.FuncDecl, name string) []ast.Expr {
	var out []ast.Expr
	if fn == nil || fn.Body == nil {
		return nil
	}
	ast.Inspect(fn.Body, func(n ast.Node) bool {
		switch a := n.(type) {
		case *ast.AssignStmt:
			if len(a.Lhs) == len(a.Rhs) {
				for i, l := range a.Lhs {
					if id, ok := l.(*ast.Ident); ok && id.Name == name {
						out = append(out, a.Rhs[i])
					}
				}
			}
		case *ast.ValueSpec:
			for i, id := range a.Names {
				if id.Name == name && i < len(a.Values) {
					out = append(out, a.Values[i])
				}
			}
		}
		return true
	})
	return out
}
