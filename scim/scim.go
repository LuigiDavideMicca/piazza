// Package scim is the shape of SCIM 2.0 (RFC 7643, the resources; RFC 7644,
// the protocol) as the identity providers piazza is told by send it: Okta,
// Microsoft Entra, Authentik. The resources, their filters and their
// patches, read and written with no database and no request:
// api/scim.go reads the facts and asks here.
//
// What the providers send is wider than the standard in places, and this
// reads it as they send it: Entra writes "Replace" and "Add" with capitals,
// and a boolean as the string "False"; Okta patches without a path, with an
// object of what changes; an address arrives as emails[type eq "work"].value.
package scim

import (
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"unicode"
)

// The schemas a message names.
const (
	SchemaUser       = "urn:ietf:params:scim:schemas:core:2.0:User"
	SchemaGroup      = "urn:ietf:params:scim:schemas:core:2.0:Group"
	SchemaEnterprise = "urn:ietf:params:scim:schemas:extension:enterprise:2.0:User"
	SchemaList       = "urn:ietf:params:scim:api:messages:2.0:ListResponse"
	SchemaPatch      = "urn:ietf:params:scim:api:messages:2.0:PatchOp"
	SchemaError      = "urn:ietf:params:scim:api:messages:2.0:Error"
	SchemaConfig     = "urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig"
	SchemaType       = "urn:ietf:params:scim:schemas:core:2.0:ResourceType"
	SchemaSchema     = "urn:ietf:params:scim:schemas:core:2.0:Schema"
)

// The content type of every answer.
const ContentType = "application/scim+json"

// Error is a refusal as RFC 7644 3.12 writes it. Type is the scimType, when
// one fits: "uniqueness", "invalidFilter", "invalidValue", "invalidPath",
// "noTarget", "mutability", "tooMany", "invalidSyntax".
type Error struct {
	Status int
	Type   string
	Detail string
}

func (e *Error) Error() string { return e.Detail }

// Body is the error as it is sent.
func (e *Error) Body() map[string]any {
	out := map[string]any{"schemas": []string{SchemaError}, "status": strconv.Itoa(e.Status), "detail": e.Detail}
	if e.Type != "" {
		out["scimType"] = e.Type
	}
	return out
}

func refused(status int, kind, format string, args ...any) *Error {
	return &Error{Status: status, Type: kind, Detail: fmt.Sprintf(format, args...)}
}

// Bool is a boolean as the providers write one: true, or "True".
type Bool bool

func (b *Bool) UnmarshalJSON(raw []byte) error {
	v, err := boolOf(raw)
	*b = Bool(v)
	return err
}

func boolOf(raw json.RawMessage) (bool, error) {
	var real bool
	if json.Unmarshal(raw, &real) == nil {
		return real, nil
	}
	var said string
	if json.Unmarshal(raw, &said) == nil {
		switch strings.ToLower(strings.TrimSpace(said)) {
		case "true":
			return true, nil
		case "false":
			return false, nil
		}
	}
	return false, refused(400, "invalidValue", "a boolean is true or false")
}

type Name struct {
	Formatted  string `json:"formatted,omitempty"`
	GivenName  string `json:"givenName,omitempty"`
	FamilyName string `json:"familyName,omitempty"`
}

type Email struct {
	Value   string `json:"value"`
	Type    string `json:"type,omitempty"`
	Primary Bool   `json:"primary,omitempty"`
}

// Member is a person in a group, or a group of a person: its id here.
type Member struct {
	Value   string `json:"value"`
	Display string `json:"display,omitempty"`
	Ref     string `json:"$ref,omitempty"`
}

type Meta struct {
	ResourceType string `json:"resourceType"`
	Created      string `json:"created,omitempty"`
	LastModified string `json:"lastModified,omitempty"`
	Location     string `json:"location,omitempty"`
}

// User is the resource as it is read from a provider and written back to it.
type User struct {
	Schemas     []string `json:"schemas"`
	ID          string   `json:"id,omitempty"`
	ExternalID  string   `json:"externalId,omitempty"`
	UserName    string   `json:"userName"`
	Name        *Name    `json:"name,omitempty"`
	DisplayName string   `json:"displayName,omitempty"`
	Emails      []Email  `json:"emails,omitempty"`
	Active      *Bool    `json:"active,omitempty"`
	Groups      []Member `json:"groups,omitempty"`
	Meta        *Meta    `json:"meta,omitempty"`
}

// Group is the group resource.
type Group struct {
	Schemas     []string `json:"schemas"`
	ID          string   `json:"id,omitempty"`
	ExternalID  string   `json:"externalId,omitempty"`
	DisplayName string   `json:"displayName"`
	Members     []Member `json:"members,omitempty"`
	Meta        *Meta    `json:"meta,omitempty"`
}

// List is a page of a list.
type List struct {
	Schemas      []string `json:"schemas"`
	TotalResults int      `json:"totalResults"`
	StartIndex   int      `json:"startIndex"`
	ItemsPerPage int      `json:"itemsPerPage"`
	Resources    []any    `json:"Resources"`
}

// Person is what piazza keeps of a user resource: the fields a patch may
// move, flat.
type Person struct {
	ExternalID  string
	UserName    string
	Email       string
	GivenName   string
	FamilyName  string
	DisplayName string
	Active      bool
}

// the longest any of a person's fields may be
const maxField = 256

// PersonOf reads a user resource, as a POST or a PUT sends it. A resource
// that says nothing of active is active, as the standard's default.
func PersonOf(u User) (Person, error) {
	p := Person{
		ExternalID:  strings.TrimSpace(u.ExternalID),
		UserName:    strings.TrimSpace(u.UserName),
		DisplayName: strings.TrimSpace(u.DisplayName),
		Active:      u.Active == nil || bool(*u.Active),
	}
	if u.Name != nil {
		p.GivenName, p.FamilyName = strings.TrimSpace(u.Name.GivenName), strings.TrimSpace(u.Name.FamilyName)
		if p.DisplayName == "" {
			p.DisplayName = strings.TrimSpace(u.Name.Formatted)
		}
	}
	p.Email = addressOf(u.Emails)
	return p, p.check()
}

// the address a list of them stands for: the primary, else the work one,
// else the first
func addressOf(emails []Email) string {
	pick := -1
	for i, e := range emails {
		switch {
		case bool(e.Primary):
			return strings.TrimSpace(e.Value)
		case pick < 0 && strings.EqualFold(e.Type, "work"):
			pick = i
		}
	}
	if pick < 0 && len(emails) > 0 {
		pick = 0
	}
	if pick < 0 {
		return ""
	}
	return strings.TrimSpace(emails[pick].Value)
}

func (p Person) check() error {
	if p.UserName == "" {
		return refused(400, "invalidValue", "userName is required")
	}
	for name, v := range map[string]string{"userName": p.UserName, "externalId": p.ExternalID, "emails": p.Email,
		"name.givenName": p.GivenName, "name.familyName": p.FamilyName, "displayName": p.DisplayName} {
		if len(v) > maxField {
			return refused(400, "invalidValue", "%s is longer than %d characters", name, maxField)
		}
		if strings.ContainsFunc(v, unicode.IsControl) {
			return refused(400, "invalidValue", "%s holds a control character", name)
		}
	}
	return nil
}

// Address is the person's address, lower-cased: the one in emails, or the
// userName when it is one and emails says none
func (p Person) Address() string {
	if p.Email != "" {
		return strings.ToLower(p.Email)
	}
	if strings.Contains(p.UserName, "@") {
		return strings.ToLower(p.UserName)
	}
	return ""
}

// Shown is the name a new account of theirs is given
func (p Person) Shown() string {
	if p.DisplayName != "" {
		return p.DisplayName
	}
	return strings.TrimSpace(p.GivenName + " " + p.FamilyName)
}

// ---------------------------------------------------------------------------
// patches

// Op is one operation of a PATCH (RFC 7644 3.5.2), op lower-cased.
type Op struct {
	Op    string          `json:"op"`
	Path  string          `json:"path"`
	Value json.RawMessage `json:"value"`
}

// Patch is the body of a PATCH.
type Patch struct {
	Schemas    []string `json:"schemas"`
	Operations []Op     `json:"Operations"`
}

// the most operations one PATCH may carry
const MaxOps = 1000

// Ops are a patch's operations, each op lower-cased and known.
func (p Patch) Ops() ([]Op, error) {
	if len(p.Operations) == 0 {
		return nil, refused(400, "invalidSyntax", "a patch has at least one operation")
	}
	if len(p.Operations) > MaxOps {
		return nil, refused(400, "tooMany", "a patch has at most %d operations", MaxOps)
	}
	out := make([]Op, len(p.Operations))
	for i, op := range p.Operations {
		op.Op = strings.ToLower(strings.TrimSpace(op.Op))
		op.Path = strings.TrimSpace(op.Path)
		if op.Op != "add" && op.Op != "replace" && op.Op != "remove" {
			return nil, refused(400, "invalidSyntax", "%q is not an operation", op.Op)
		}
		out[i] = op
	}
	return out, nil
}

// the attributes of a user a patch may name, by the lower-cased path
func (p *Person) set(path string, raw json.RawMessage, remove bool) error {
	str := func() (string, error) {
		if remove {
			return "", nil
		}
		var s string
		if err := json.Unmarshal(raw, &s); err != nil {
			return "", refused(400, "invalidValue", "%s takes a string", path)
		}
		return strings.TrimSpace(s), nil
	}
	var err error
	switch path {
	case "active":
		if remove {
			return refused(400, "mutability", "active is not removed: set it to false")
		}
		p.Active, err = boolOf(raw)
	case "username":
		p.UserName, err = str()
	case "externalid":
		p.ExternalID, err = str()
	case "displayname":
		p.DisplayName, err = str()
	case "name.givenname":
		p.GivenName, err = str()
	case "name.familyname":
		p.FamilyName, err = str()
	case "name.formatted":
		// kept as the shown name where none other is said
		var s string
		if s, err = str(); err == nil && p.DisplayName == "" {
			p.DisplayName = s
		}
	case "name":
		if remove {
			p.GivenName, p.FamilyName = "", ""
			return nil
		}
		var n Name
		if json.Unmarshal(raw, &n) != nil {
			return refused(400, "invalidValue", "name takes an object")
		}
		p.GivenName, p.FamilyName = strings.TrimSpace(n.GivenName), strings.TrimSpace(n.FamilyName)
	case "emails", `emails[type eq "work"].value`, `emails[primary eq true].value`, "emails.value":
		if remove {
			p.Email = ""
			return nil
		}
		var list []Email
		if json.Unmarshal(raw, &list) == nil {
			p.Email = addressOf(list)
			return nil
		}
		var one string
		if json.Unmarshal(raw, &one) != nil {
			return refused(400, "invalidValue", "emails takes a list of addresses")
		}
		p.Email = strings.TrimSpace(one)
	default:
		// what piazza keeps nothing of - a title, a phone, the enterprise
		// extension's department - is taken and let go, as the standard
		// lets a server do with attributes it does not hold
		return nil
	}
	return err
}

// ApplyToPerson is a patch to a user, applied to what is kept of them.
func ApplyToPerson(p Person, ops []Op) (Person, error) {
	for _, op := range ops {
		path := normalPath(op.Path, SchemaUser)
		if path == "" {
			if op.Op == "remove" {
				return p, refused(400, "noTarget", "a remove names a path")
			}
			// Okta and Entra both: an object of what changes, each key a path
			var fields map[string]json.RawMessage
			if err := json.Unmarshal(op.Value, &fields); err != nil {
				return p, refused(400, "invalidValue", "an operation without a path carries an object")
			}
			for key, raw := range fields {
				if err := p.set(normalPath(key, SchemaUser), raw, false); err != nil {
					return p, err
				}
			}
			continue
		}
		if err := p.set(path, op.Value, op.Op == "remove"); err != nil {
			return p, err
		}
	}
	return p, p.check()
}

// normalPath is a path lower-cased, with the core schema's prefix taken off
// and the extension's left on, so that nothing of it is mistaken for a core
// attribute
func normalPath(path, schema string) string {
	path = strings.TrimSpace(path)
	if rest, ok := cutFold(path, schema+":"); ok {
		path = rest
	}
	return strings.ToLower(path)
}

func cutFold(s, prefix string) (string, bool) {
	if len(s) >= len(prefix) && strings.EqualFold(s[:len(prefix)], prefix) {
		return s[len(prefix):], true
	}
	return s, false
}

// GroupChange is what a patch does to a group.
type GroupChange struct {
	// a new name, a new external id: nil for none
	DisplayName *string
	ExternalID  *string
	// every member replaced by these: nil for no replacement
	Members *[]string
	Add     []string
	Remove  []string
	// every member taken out
	RemoveAll bool
}

// ApplyToGroup reads a patch of a group.
func ApplyToGroup(ops []Op) (GroupChange, error) {
	var c GroupChange
	for _, op := range ops {
		said, _ := cutFold(strings.TrimSpace(op.Path), SchemaGroup+":")
		path := strings.ToLower(said)
		switch {
		case path == "":
			if op.Op == "remove" {
				return c, refused(400, "noTarget", "a remove names a path")
			}
			var fields map[string]json.RawMessage
			if err := json.Unmarshal(op.Value, &fields); err != nil {
				return c, refused(400, "invalidValue", "an operation without a path carries an object")
			}
			for key, raw := range fields {
				if err := c.field(op.Op, normalPath(key, SchemaGroup), raw); err != nil {
					return c, err
				}
			}
		case strings.HasPrefix(path, "members["):
			// members[value eq "2819c223"]: one member, taken out
			if op.Op != "remove" {
				return c, refused(400, "invalidPath", "a member is added under members")
			}
			if !strings.HasSuffix(said, "]") {
				return c, refused(400, "invalidPath", "a member is named as members[value eq \"id\"]")
			}
			f, err := ParseFilter(said[len("members[") : len(said)-1])
			if err != nil || len(f) != 1 || f[0].Attr != "value" || f[0].Op != "eq" {
				return c, refused(400, "invalidPath", "a member is named as members[value eq \"id\"]")
			}
			c.Remove = append(c.Remove, f[0].Value)
		default:
			if err := c.field(op.Op, path, op.Value); err != nil {
				return c, err
			}
		}
	}
	return c, nil
}

func (c *GroupChange) field(op, path string, raw json.RawMessage) error {
	switch path {
	case "displayname", "externalid":
		if op == "remove" {
			if path == "displayname" {
				return refused(400, "mutability", "a group keeps its name")
			}
			empty := ""
			c.ExternalID = &empty
			return nil
		}
		var s string
		if json.Unmarshal(raw, &s) != nil {
			return refused(400, "invalidValue", "%s takes a string", path)
		}
		s = strings.TrimSpace(s)
		if path == "displayname" {
			c.DisplayName = &s
		} else {
			c.ExternalID = &s
		}
		return nil
	case "members":
		if op == "remove" && len(raw) == 0 {
			c.RemoveAll = true
			return nil
		}
		var list []Member
		if len(raw) > 0 && json.Unmarshal(raw, &list) != nil {
			return refused(400, "invalidValue", "members takes a list of {\"value\": id}")
		}
		ids := make([]string, 0, len(list))
		for _, m := range list {
			if v := strings.TrimSpace(m.Value); v != "" {
				ids = append(ids, v)
			}
		}
		switch op {
		case "add":
			c.Add = append(c.Add, ids...)
		case "remove":
			c.Remove = append(c.Remove, ids...)
		case "replace":
			c.Members, c.Add, c.Remove, c.RemoveAll = &ids, nil, nil, false
		}
		return nil
	}
	// nothing else of a group is kept
	return nil
}

// ---------------------------------------------------------------------------
// filters

// Cond is one comparison of a filter: attr lower-cased and without the
// core schema's prefix; op one of eq, ne, co, sw, ew, pr.
type Cond struct {
	Attr  string
	Op    string
	Value string
}

// Filter is comparisons that must all hold. "or", "not" and parentheses
// are refused: no provider piazza is told by sends them to find a person.
type Filter []Cond

var errFilter = refused(400, "invalidFilter", "a filter here is attribute eq \"value\", joined by and")

// ParseFilter reads a filter as the providers write one:
// userName eq "ada@example.com", externalId eq "00u1", displayName eq
// "Sales", emails[type eq "work"].value eq "ada@example.com", and two of
// them joined by "and".
func ParseFilter(raw string) (Filter, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, nil
	}
	// a NUL is no text the database keeps: the filter is refused, not run
	if len(raw) > 1024 || strings.ContainsRune(raw, 0) {
		return nil, errFilter
	}
	var out Filter
	rest := raw
	for {
		var c Cond
		var err error
		c, rest, err = condition(rest)
		if err != nil {
			return nil, err
		}
		out = append(out, c)
		rest = strings.TrimSpace(rest)
		if rest == "" {
			return out, nil
		}
		word, after, _ := strings.Cut(rest, " ")
		if !strings.EqualFold(word, "and") {
			return nil, errFilter
		}
		rest = after
	}
}

func condition(s string) (Cond, string, error) {
	s = strings.TrimSpace(s)
	// the attribute runs to the first space outside brackets
	depth, end := 0, -1
	for i, r := range s {
		switch {
		case r == '[':
			depth++
		case r == ']':
			depth--
		case r == ' ' && depth == 0:
			end = i
		}
		if end >= 0 {
			break
		}
	}
	if end <= 0 || depth != 0 {
		return Cond{}, "", errFilter
	}
	attr := s[:end]
	rest := strings.TrimSpace(s[end:])
	op, rest, _ := strings.Cut(rest, " ")
	op = strings.ToLower(op)
	c := Cond{Attr: attrOf(attr), Op: op}
	switch op {
	case "pr":
		return c, rest, nil
	case "eq", "ne", "co", "sw", "ew":
	default:
		return Cond{}, "", errFilter
	}
	rest = strings.TrimSpace(rest)
	value, after, err := literal(rest)
	if err != nil {
		return Cond{}, "", err
	}
	c.Value = value
	return c, after, nil
}

// attrOf is an attribute path as a filter compares it: emails[type eq
// "work"].value is emails.value, every address being one
func attrOf(path string) string {
	path = normalPath(path, SchemaUser)
	path = normalPath(path, SchemaGroup)
	if open := strings.IndexByte(path, '['); open >= 0 {
		if close := strings.LastIndexByte(path, ']'); close > open {
			path = path[:open] + path[close+1:]
		}
	}
	return path
}

// literal is a quoted string, true, false, null or a number, and what follows
func literal(s string) (string, string, error) {
	if strings.HasPrefix(s, `"`) {
		// the end is the first quote no backslash escapes
		for i := 1; i < len(s); i++ {
			switch s[i] {
			case '\\':
				i++
			case '"':
				var v string
				if err := json.Unmarshal([]byte(s[:i+1]), &v); err != nil {
					return "", "", errFilter
				}
				return v, s[i+1:], nil
			}
		}
		return "", "", errFilter
	}
	word, rest, _ := strings.Cut(s, " ")
	if word == "" {
		return "", "", errFilter
	}
	if rest != "" {
		rest = " " + rest
	}
	return word, rest, nil
}

// Matches says whether a value of an attribute meets a condition: strings
// compared without case, as userName and the addresses are by the standard
// (caseExact false) and as the providers expect of a name
func (c Cond) Matches(values ...string) bool {
	for _, v := range values {
		a, b := strings.ToLower(v), strings.ToLower(c.Value)
		var ok bool
		switch c.Op {
		case "pr":
			ok = v != ""
		case "eq":
			ok = a == b
		case "ne":
			ok = a != b
		case "co":
			ok = strings.Contains(a, b)
		case "sw":
			ok = strings.HasPrefix(a, b)
		case "ew":
			ok = strings.HasSuffix(a, b)
		}
		if ok {
			return true
		}
	}
	return false
}

// Paging is startIndex and count, as asked: startIndex from 1, count from
// 0 to most, def when none is asked.
func Paging(startIndex, count string, def, most int) (int, int, error) {
	start, n := 1, def
	if startIndex != "" {
		v, err := strconv.Atoi(startIndex)
		if err != nil {
			return 0, 0, refused(400, "invalidValue", "startIndex is a number")
		}
		// the standard: less than one is one
		start = max(v, 1)
	}
	if count != "" {
		v, err := strconv.Atoi(count)
		if err != nil {
			return 0, 0, refused(400, "invalidValue", "count is a number")
		}
		n = min(max(v, 0), most)
	}
	return start, n, nil
}

// ErrNotFound is the 404 of a resource not here.
var ErrNotFound = errors.New("not found")
