package backup

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"filippo.io/age"
)

var dump = bytes.Repeat([]byte("PGDMP the whole workspace, every message "), 4000)

func write(t *testing.T, name, body string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), name)
	if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func newKey(t *testing.T) (identityFile, recipient string) {
	t.Helper()
	var b bytes.Buffer
	recipient, err := NewKey(&b, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(recipient, "age1pq1") || !strings.Contains(b.String(), "# public key: "+recipient) {
		t.Fatalf("the key is not a post-quantum one, or its file does not say its public half: %q", recipient)
	}
	return write(t, "key.txt", b.String()), recipient
}

func seal(t *testing.T, c Config) []byte {
	t.Helper()
	var out bytes.Buffer
	if err := Seal(&out, bytes.NewReader(dump), c); err != nil {
		t.Fatal(err)
	}
	if !bytes.HasPrefix(out.Bytes(), []byte("age-encryption.org/v1\n")) {
		t.Fatal("a sealed backup is not an age file")
	}
	if bytes.Contains(out.Bytes(), []byte("PGDMP")) || bytes.Contains(out.Bytes(), []byte("every message")) {
		t.Fatal("the sealed backup holds the dump")
	}
	return out.Bytes()
}

func TestSealedToARecipient(t *testing.T) {
	id, recipient := newKey(t)
	sealedDump := seal(t, Config{Recipients: recipient})
	var got bytes.Buffer
	if err := Open(&got, bytes.NewReader(sealedDump), id, ""); err != nil || !bytes.Equal(got.Bytes(), dump) {
		t.Fatalf("open: %v, %d bytes", err, got.Len())
	}

	// a key of somebody else's does not open it
	other, _ := newKey(t)
	if err := Open(&bytes.Buffer{}, bytes.NewReader(sealedDump), other, ""); err == nil {
		t.Fatal("another key opened the backup")
	}
	// a backup cut short does not open, even where it is cut between pieces
	for _, cut := range []int{len(sealedDump) - 1, len(sealedDump) - 17, len(sealedDump) / 2} {
		if err := Open(&bytes.Buffer{}, bytes.NewReader(sealedDump[:cut]), id, ""); err == nil {
			t.Fatalf("a backup cut at %d of %d opened", cut, len(sealedDump))
		}
	}
	// a byte changed does not open
	changed := bytes.Clone(sealedDump)
	changed[len(changed)-100] ^= 1
	if err := Open(&bytes.Buffer{}, bytes.NewReader(changed), id, ""); err == nil {
		t.Fatal("a changed backup opened")
	}
}

// several recipients, separated as an .env line allows, each opens; a
// classic X25519 key is taken too
func TestSeveralRecipients(t *testing.T) {
	a, ra := newKey(t)
	x, err := age.GenerateX25519Identity()
	if err != nil {
		t.Fatal(err)
	}
	b := write(t, "b.txt", x.String()+"\n")
	// age does not mix a post-quantum recipient with a classic one: a file
	// either opens would be no safer than the classic one. Refused, in
	// age's words, before a byte is written
	var mixed bytes.Buffer
	if err := Seal(&mixed, bytes.NewReader(dump), Config{Recipients: ra + ", " + x.Recipient().String()}); err == nil || mixed.Len() > 0 {
		t.Fatalf("a post-quantum and a classic recipient together: %v, %d bytes", err, mixed.Len())
	}
	_, rb := newKey(t)
	sealedDump := seal(t, Config{Recipients: ra + "\n  " + rb + "\n"})
	if err := Open(&bytes.Buffer{}, bytes.NewReader(sealedDump), a, ""); err != nil {
		t.Fatalf("the first of two recipients: %v", err)
	}
	classic := seal(t, Config{Recipients: x.Recipient().String()})
	if err := Open(&bytes.Buffer{}, bytes.NewReader(classic), b, ""); err != nil {
		t.Fatalf("a classic key: %v", err)
	}
}

func TestSealedWithAPassphrase(t *testing.T) {
	pass := write(t, "pass", "correct horse battery staple, at length\n")
	sealedDump := seal(t, Config{PassphraseFile: pass})
	var got bytes.Buffer
	if err := Open(&got, bytes.NewReader(sealedDump), "", pass); err != nil || !bytes.Equal(got.Bytes(), dump) {
		t.Fatalf("open: %v", err)
	}
	wrong := write(t, "wrong", "correct horse battery staple, at lengtH\n")
	if err := Open(&bytes.Buffer{}, bytes.NewReader(sealedDump), "", wrong); err == nil {
		t.Fatal("another passphrase opened the backup")
	}
}

func TestWhatIsRefused(t *testing.T) {
	_, recipient := newKey(t)
	pass := write(t, "pass", "correct horse battery staple, at length\n")
	short := write(t, "short", "hunter2\n")
	for what, c := range map[string]Config{
		"nothing set":               {},
		"both set":                  {Recipients: recipient, PassphraseFile: pass},
		"a passphrase too short":    {PassphraseFile: short},
		"a passphrase file missing": {PassphraseFile: filepath.Join(t.TempDir(), "none")},
		"a recipient malformed":     {Recipients: "age1nope"},
		"a secret key as recipient": {Recipients: "AGE-SECRET-KEY-1QQQQ"},
	} {
		var out bytes.Buffer
		err := Seal(&out, bytes.NewReader(dump), c)
		if err == nil {
			t.Errorf("%s: sealed", what)
			continue
		}
		if out.Len() > 0 {
			t.Errorf("%s: wrote %d bytes before refusing", what, out.Len())
		}
		if strings.Contains(err.Error(), "hunter2") || strings.Contains(err.Error(), "AGE-SECRET-KEY") {
			t.Errorf("%s: the refusal carries a secret: %v", what, err)
		}
	}
	if _, err := (Config{}).Way(); !errors.Is(err, ErrNoWay) {
		t.Errorf("nothing set: %v", err)
	}
	if err := Open(&bytes.Buffer{}, bytes.NewReader(nil), "", ""); err == nil {
		t.Error("opened with nothing")
	}
}

func TestFromEnv(t *testing.T) {
	c := FromEnv(func(k string) string {
		return map[string]string{"BACKUP_RECIPIENTS": "age1x", "BACKUP_PASSPHRASE_FILE": " /run/secrets/p "}[k]
	})
	if c.Recipients != "age1x" || c.PassphraseFile != "/run/secrets/p" {
		t.Fatalf("%+v", c)
	}
}
