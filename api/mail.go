package api

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"encoding/hex"
	"fmt"
	"log"
	"mime"
	"mime/quotedprintable"
	"net"
	"net/mail"
	"net/smtp"
	"strconv"
	"strings"
	"time"

	"piazza/db"
	"piazza/env"
)

// Mail goes out through whatever smtp relay the operator names. The standard
// library speaks it, so the binary gains no dependency and the operator is
// tied to no provider: a transactional service, a mailbox, a relay on the
// same machine all look alike from here.
type mailer struct {
	host, username, password string
	port                     int
	from                     mail.Address
}

var outbox = readMailer(env.Must())

func readMailer(e env.Server) *mailer {
	host, from := deref(e.SMTP_HOST), deref(e.MAIL_FROM)
	if host == "" && from == "" {
		return nil
	}
	if host == "" || from == "" {
		log.Fatalf("piazza: SMTP_HOST and MAIL_FROM go together: one is set and the other is not")
	}
	address, err := mail.ParseAddress(from)
	if err != nil {
		log.Fatalf(`piazza: MAIL_FROM: expected an address or "Name <address>", got %q`, from)
	}
	if address.Name == "" {
		address.Name = "piazza"
	}
	return &mailer{host: host, port: e.SMTP_PORT, username: deref(e.SMTP_USERNAME), password: deref(e.SMTP_PASSWORD), from: *address}
}

// mail is on when there is a relay to send through and an address to build
// links from. Without PUBLIC_URL a link would have to trust the Host header
// of whoever asked for the reset, which is how a reset is stolen
func mailEnabled() bool { return outbox != nil && instance.publicURL != "" }

func link(path string) string { return instance.publicURL + path }

func (m *mailer) send(to, subject, body string) error {
	address := net.JoinHostPort(m.host, strconv.Itoa(m.port))
	dialer := &net.Dialer{Timeout: 15 * time.Second}
	var conn net.Conn
	var err error
	if m.port == 465 {
		conn, err = tls.DialWithDialer(dialer, "tcp", address, &tls.Config{ServerName: m.host})
	} else {
		conn, err = dialer.Dial("tcp", address)
	}
	if err != nil {
		return err
	}
	conn.SetDeadline(time.Now().Add(45 * time.Second))
	client, err := smtp.NewClient(conn, m.host)
	if err != nil {
		conn.Close()
		return err
	}
	defer client.Close()
	if ok, _ := client.Extension("STARTTLS"); ok && m.port != 465 {
		if err := client.StartTLS(&tls.Config{ServerName: m.host}); err != nil {
			return err
		}
	}
	if m.username != "" {
		// PlainAuth refuses to send a password over a connection that is not
		// encrypted, unless the relay is this machine: the right refusal
		if err := client.Auth(smtp.PlainAuth("", m.username, m.password, m.host)); err != nil {
			return err
		}
	}
	if err := client.Mail(m.from.Address); err != nil {
		return err
	}
	if err := client.Rcpt(to); err != nil {
		return err
	}
	w, err := client.Data()
	if err != nil {
		return err
	}
	if _, err := w.Write(m.compose(to, subject, body)); err != nil {
		return err
	}
	if err := w.Close(); err != nil {
		return err
	}
	return client.Quit()
}

func (m *mailer) compose(to, subject, body string) []byte {
	var id [12]byte
	rand.Read(id[:])
	domain := m.from.Address[strings.LastIndex(m.from.Address, "@")+1:]
	var out bytes.Buffer
	header := func(name, value string) { fmt.Fprintf(&out, "%s: %s\r\n", name, value) }
	header("From", m.from.String())
	header("To", (&mail.Address{Address: to}).String())
	header("Subject", mime.QEncoding.Encode("utf-8", subject))
	header("Date", time.Now().Format(time.RFC1123Z))
	header("Message-ID", "<"+hex.EncodeToString(id[:])+"@"+domain+">")
	header("MIME-Version", "1.0")
	header("Content-Type", `text/plain; charset="utf-8"`)
	header("Content-Transfer-Encoding", "quoted-printable")
	// a person asked for this one message: it is not a list, and saying so
	// keeps an out-of-office from answering it
	header("Auto-Submitted", "auto-generated")
	out.WriteString("\r\n")
	qp := quotedprintable.NewWriter(&out)
	qp.Write([]byte(strings.ReplaceAll(body, "\n", "\r\n")))
	qp.Close()
	return out.Bytes()
}

// Sent after the request has answered: a relay that takes ten seconds must
// not be something a visitor can time to learn whether an address has an
// account here. A letter that fails is logged, with its subject and not its
// body, which carries a link.
func sendMail(to, subject, body string) {
	if !mailEnabled() {
		return
	}
	body += "\n\n--\n" + instance.publicURL + "\n"
	go func() {
		if err := outbox.send(to, subject, body); err != nil {
			log.Printf("mail: %q to %s was not sent: %v", subject, to, err)
		}
	}()
}

const (
	resetLife  = time.Hour
	verifyLife = 3 * 24 * time.Hour
)

func tokenHash(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

// a link that arrives by mail: 32 random bytes in the letter, their hash in
// the database. Writing a new one of a kind withdraws the ones before it
func newEmailToken(ctx context.Context, userID int64, kind, email string, life time.Duration) (string, error) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return "", err
	}
	token := hex.EncodeToString(raw)
	tx, err := db.DB.BeginTx(ctx, nil)
	if err != nil {
		return "", err
	}
	defer tx.Rollback()
	if _, err := tx.ExecContext(ctx, `delete from email_tokens where user_id = $1 and kind = $2`, userID, kind); err != nil {
		return "", err
	}
	if _, err := tx.ExecContext(ctx,
		`insert into email_tokens (token_hash, user_id, kind, email, expires_at) values ($1, $2, $3, $4, $5)`,
		tokenHash(token), userID, kind, email, time.Now().Add(life)); err != nil {
		return "", err
	}
	return token, tx.Commit()
}

func sendVerification(ctx context.Context, userID int64, email, displayName string) {
	if !mailEnabled() {
		return
	}
	token, err := newEmailToken(ctx, userID, "verify", email, verifyLife)
	if err != nil {
		log.Printf("verification token: %v", err)
		return
	}
	sendMail(email, "Confirm your address on piazza",
		"Ciao "+displayName+",\n\n"+
			"confirm that this address is yours by opening this link:\n\n"+
			link("/verify/"+token)+"\n\n"+
			"It works for three days. If you did not create an account on piazza, ignore this letter: nothing happens without the link.")
}

func sweepEmailTokens(ctx context.Context) {
	if _, err := db.DB.ExecContext(ctx,
		`delete from email_tokens where expires_at < now() - interval '1 day' or used_at < now() - interval '1 day'`); err != nil {
		log.Printf("sweep email tokens: %v", err)
	}
}
