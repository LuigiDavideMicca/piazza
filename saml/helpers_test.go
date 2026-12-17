package saml_test

import (
	"crypto/x509"
	"testing"

	"piazza/saml/samltest"
)

type x509Cert = x509.Certificate

func parseCert(der []byte) (*x509.Certificate, error) { return x509.ParseCertificate(der) }

func mustCert(t *testing.T) *x509.Certificate {
	t.Helper()
	_, c, err := samltest.KeyPair("somebody else")
	if err != nil {
		t.Fatal(err)
	}
	return c
}
