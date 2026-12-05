package totp

import (
	"strings"
	"testing"
	"time"
)

// RFC 6238, appendix B: the secret "12345678901234567890" and its codes,
// here as their last six digits
const rfcSecret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"

func TestTheCodesOfTheRFC(t *testing.T) {
	for unix, want := range map[int64]string{59: "287082", 1111111109: "081804", 1111111111: "050471", 1234567890: "005924", 2000000000: "279037", 20000000000: "353130"} {
		got, err := Code(rfcSecret, Counter(time.Unix(unix, 0)))
		if err != nil || got != want {
			t.Errorf("at %d: %q %v, want %q", unix, got, err, want)
		}
	}
}

func TestVerifyTakesACodeOnceAndForgivesAClockByOneStep(t *testing.T) {
	at := time.Unix(1111111111, 0)
	now, _ := Code(rfcSecret, Counter(at))
	before, _ := Code(rfcSecret, Counter(at)-1)
	after, _ := Code(rfcSecret, Counter(at)+1)
	old, _ := Code(rfcSecret, Counter(at)-2)

	counter, ok := Verify(rfcSecret, now, at, 0)
	if !ok || counter != Counter(at) {
		t.Fatalf("the code of now: %d %v", counter, ok)
	}
	if _, ok := Verify(rfcSecret, now, at, counter); ok {
		t.Error("the same code was taken twice")
	}
	if _, ok := Verify(rfcSecret, before, at, counter); ok {
		t.Error("an earlier code was taken after a later one")
	}
	if c, ok := Verify(rfcSecret, after, at, counter); !ok || c != Counter(at)+1 {
		t.Error("the next code was refused after this one")
	}
	if _, ok := Verify(rfcSecret, before, at, 0); !ok {
		t.Error("a clock thirty seconds behind was refused")
	}
	if _, ok := Verify(rfcSecret, old, at, 0); ok {
		t.Error("a code a minute old was taken")
	}
	if _, ok := Verify(rfcSecret, " "+now[:3]+" "+now[3:]+" ", at, 0); !ok {
		t.Error("a code typed with spaces was refused")
	}
	for _, bad := range []string{"", "12345", "1234567", "abcdef", now + "0"} {
		if _, ok := Verify(rfcSecret, bad, at, 0); ok {
			t.Errorf("%q was taken", bad)
		}
	}
	if _, ok := Verify("not base32!", now, at, 0); ok {
		t.Error("a secret that is none verified a code")
	}
}

func TestASecretIsNewEachTimeAndItsLinkNamesItsOwner(t *testing.T) {
	a, err := NewSecret()
	b, _ := NewSecret()
	if err != nil || a == b || len(a) != 32 {
		t.Fatalf("%q %q %v", a, b, err)
	}
	if _, err := Code(a, 1); err != nil {
		t.Fatal(err)
	}
	uri := URI("piazza", "ada@example.test", a)
	if !strings.HasPrefix(uri, "otpauth://totp/piazza:ada@example.test?") || !strings.Contains(uri, "secret="+a) || !strings.Contains(uri, "issuer=piazza") {
		t.Errorf("uri %q", uri)
	}
}
