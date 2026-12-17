// A SAML identity provider for probes/saml.ts, on 127.0.0.1:5191 by
// default: piazza/saml/samltest behind a few addresses. It writes its
// metadata to a file, which the app is started with:
//
//	go run ./probes/samlidp -sp http://localhost:3000 -metadata idp.xml &
//	SAML_IDP_METADATA_FILE=idp.xml PUBLIC_URL=http://localhost:3000 bun run start
//
// GET  /sso      where piazza sends a browser; answers with the request's ID
// POST /answer   {"request": "<the ID>", "nameId": ..., "attributes": {...},
//                "mode": "ok" | "unsigned" | "response-signed" | "encrypted" |
//                "other-key" | "sha1" | "audience" | "recipient" | "expired" |
//                "wrapped" | "two"} -> {"SAMLResponse": "<base64>"}
//
// For tests only: it signs whatever it is asked to.
package main

import (
	"bytes"
	"compress/flate"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"flag"
	"io"
	"log"
	"net/http"
	"os"
	"regexp"
	"strings"
	"time"

	"github.com/beevik/etree"

	"piazza/saml/samltest"
)

func main() {
	addr := flag.String("addr", "127.0.0.1:5191", "where to listen")
	sp := flag.String("sp", "http://localhost:3000", "piazza's PUBLIC_URL")
	out := flag.String("metadata", "", "write the provider's metadata to this file")
	flag.Parse()
	idp, err := samltest.New("http://"+*addr+"/metadata", "http://"+*addr+"/sso")
	if err != nil {
		log.Fatal(err)
	}
	if *out != "" {
		if err := os.WriteFile(*out, idp.Metadata(), 0o644); err != nil {
			log.Fatal(err)
		}
	}
	attacker, err := samltest.New(idp.EntityID, idp.SSOURL)
	if err != nil {
		log.Fatal(err)
	}
	audience, acs := *sp+"/api/saml/metadata", *sp+"/api/saml/acs"
	idRe := regexp.MustCompile(`ID="([^"]+)"`)

	http.HandleFunc("GET /metadata", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/samlmetadata+xml")
		w.Write(idp.Metadata())
	})
	http.HandleFunc("GET /sso", func(w http.ResponseWriter, r *http.Request) {
		raw, err := base64.StdEncoding.DecodeString(r.URL.Query().Get("SAMLRequest"))
		if err != nil {
			http.Error(w, "no request", http.StatusBadRequest)
			return
		}
		xml, err := io.ReadAll(flate.NewReader(bytes.NewReader(raw)))
		m := idRe.FindSubmatch(xml)
		if err != nil || m == nil {
			http.Error(w, "no request", http.StatusBadRequest)
			return
		}
		json.NewEncoder(w).Encode(map[string]any{"request": string(m[1]), "signed": r.URL.Query().Get("Signature") != ""})
	})
	http.HandleFunc("POST /answer", func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			Request    string              `json:"request"`
			NameID     string              `json:"nameId"`
			Attributes map[string][]string `json:"attributes"`
			Mode       string              `json:"mode"`
		}
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		a := samltest.Answer{Audience: audience, Recipient: acs, InResponseTo: in.Request, NameID: in.NameID, Attributes: in.Attributes, SignAssertion: true}
		switch in.Mode {
		case "", "ok":
		case "unsigned":
			a.SignAssertion = false
		case "response-signed":
			a.SignAssertion, a.SignResponse = false, true
		case "encrypted":
			cert, err := spCert(*sp)
			if err != nil {
				http.Error(w, err.Error(), http.StatusBadGateway)
				return
			}
			a.EncryptTo = cert
		case "other-key":
			a.SignWith, a.SignCert = attacker.Key, attacker.Cert
		case "sha1":
			a.SHA1 = true
		case "audience":
			a.Audience = "https://elsewhere.test/saml"
		case "recipient":
			a.Recipient = "https://elsewhere.test/acs"
		case "expired":
			a.NotBefore, a.NotOnOrAfter = time.Now().Add(-time.Hour), time.Now().Add(-10*time.Minute)
		case "wrapped", "two":
			// the signed assertion for this person, and beside it one for
			// somebody else that nobody signed: first, where a careless
			// reader looks ("wrapped"), or last ("two")
			doc, err := idp.Response(a)
			if err != nil {
				http.Error(w, err.Error(), http.StatusInternalServerError)
				return
			}
			b := a
			b.NameID, b.Attributes, b.AssertionID = "root@example.test", map[string][]string{"email": {"root@example.test"}}, ""
			evil, err := idp.AssertionXML(b)
			if err != nil {
				http.Error(w, err.Error(), http.StatusInternalServerError)
				return
			}
			if in.Mode == "wrapped" {
				doc.Root().InsertChildAt(2, evil)
			} else {
				doc.Root().AddChild(evil)
			}
			json.NewEncoder(w).Encode(map[string]string{"SAMLResponse": samltest.Encoded(doc)})
			return
		default:
			http.Error(w, "no such mode", http.StatusBadRequest)
			return
		}
		posted, err := idp.Post(a)
		if err != nil {
			http.Error(w, err.Error(), http.StatusInternalServerError)
			return
		}
		json.NewEncoder(w).Encode(map[string]string{"SAMLResponse": posted})
	})
	log.Printf("samlidp: %s, for %s", *addr, *sp)
	log.Fatal(http.ListenAndServe(*addr, nil))
}

// the certificate piazza's metadata names for encryption
func spCert(sp string) (*x509.Certificate, error) {
	res, err := http.Get(sp + "/api/saml/metadata")
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	doc := etree.NewDocument()
	if _, err := doc.ReadFrom(res.Body); err != nil {
		return nil, err
	}
	for _, kd := range doc.FindElements("//KeyDescriptor") {
		if kd.SelectAttrValue("use", "") != "encryption" {
			continue
		}
		if c := kd.FindElement(".//X509Certificate"); c != nil {
			der, err := base64.StdEncoding.DecodeString(strings.TrimSpace(c.Text()))
			if err != nil {
				return nil, err
			}
			return x509.ParseCertificate(der)
		}
	}
	return nil, io.ErrUnexpectedEOF
}
