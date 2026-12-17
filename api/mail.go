package api

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/tls"
	"encoding/hex"
	"fmt"
	"github.com/LuigiDavideMicca/borgo"
	"log"
	"mime"
	"mime/quotedprintable"
	"net"
	"net/mail"
	"net/smtp"
	"strconv"
	"strings"
	"time"

	"github.com/LuigiDavideMicca/borgo/jobs"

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

// send writes one letter. key is the job's: the letter's Message-ID is
// made from it, so that a letter sent again after its first sending was not
// heard of is the same letter to whoever receives both
func (m *mailer) send(ctx context.Context, to, subject, body, key string) error {
	address := net.JoinHostPort(m.host, strconv.Itoa(m.port))
	dialer := &net.Dialer{Timeout: 15 * time.Second}
	var conn net.Conn
	var err error
	if m.port == 465 {
		conn, err = (&tls.Dialer{NetDialer: dialer, Config: &tls.Config{ServerName: m.host}}).DialContext(ctx, "tcp", address)
	} else {
		conn, err = dialer.DialContext(ctx, "tcp", address)
	}
	if err != nil {
		return err
	}
	deadline := time.Now().Add(45 * time.Second)
	if at, ok := ctx.Deadline(); ok && at.Before(deadline) {
		deadline = at
	}
	conn.SetDeadline(deadline)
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
	if _, err := w.Write(m.compose(to, subject, body, key)); err != nil {
		return err
	}
	if err := w.Close(); err != nil {
		return err
	}
	return client.Quit()
}

func (m *mailer) compose(to, subject, body, key string) []byte {
	id := sha256.Sum256([]byte("piazza-letter:" + key))
	domain := m.from.Address[strings.LastIndex(m.from.Address, "@")+1:]
	var out bytes.Buffer
	header := func(name, value string) { fmt.Fprintf(&out, "%s: %s\r\n", name, value) }
	header("From", m.from.String())
	header("To", (&mail.Address{Address: to}).String())
	header("Subject", mime.QEncoding.Encode("utf-8", subject))
	header("Date", time.Now().Format(time.RFC1123Z))
	header("Message-ID", "<"+hex.EncodeToString(id[:12])+"@"+domain+">")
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

// sendMail writes a letter to be sent, as a job: kept until the relay has
// taken it, tried again while it will not, and sent after the request has
// answered - a relay that takes ten seconds must not be something a visitor
// can time to learn whether an address has an account here. Written in a
// transaction, it is sent if the transaction commits, and the caller wakes
// the queue then. key says which event it is about; the same key is one
// letter however many times it is written. It names rows, never a person.
func sendMail(ctx context.Context, ex jobs.Executor, key, to, subject, body string) error {
	if !mailEnabled() {
		return nil
	}
	// .invalid is a name no letter reaches (RFC 2606): the addresses of the
	// demo's people, of bots and of placeholders. Not even tried
	if undeliverable(to) {
		return nil
	}
	body += "\n\n--\n" + instance.publicURL + "\n"
	return enqueue(ctx, ex, "mail", key, letterJob{To: to, Subject: subject, Body: body})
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
// the database. Writing a new one of a kind withdraws the ones before it.
// letter, when there is one, is the letter that carries it, written in the
// same transaction: the link and the letter are both kept or neither is
func newEmailToken(ctx context.Context, userID int64, kind, email string, life time.Duration, letter func(token string) (subject, body string)) (string, error) {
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
	if letter != nil {
		subject, body := letter(token)
		// the job is named by a piece of the token's hash, which opens nothing
		if err := sendMail(ctx, tx, kind+":"+itoa(userID)+":"+tokenHash(token)[:16], email, subject, body); err != nil {
			return "", err
		}
	}
	if err := tx.Commit(); err != nil {
		return "", err
	}
	wakeWork()
	return token, nil
}

func sendVerification(ctx context.Context, userID int64, email, displayName string) {
	if !mailEnabled() {
		return
	}
	code := tongueOfUser(ctx, userID)
	_, err := newEmailToken(ctx, userID, "verify", email, verifyLife, func(token string) (string, string) {
		l := verifyLetter(code, displayName, link("/verify/"+token))
		return l.Subject, l.Body
	})
	if err != nil {
		borgo.LogContext(ctx).Error("verification letter", "err", err)
	}
}

// rescueLife is how long the link sent with a new second step works: long
// enough for an owner who reads their mail on Mondays
const rescueLife = 3 * 24 * time.Hour

// sendRescue writes the letter of a second step turned on, to the account's
// address, with the link for whoever did not turn it on
func sendRescue(ctx context.Context, userID int64) {
	if !mailEnabled() {
		return
	}
	var email, name string
	if err := db.DB.QueryRowContext(ctx, `select email, display_name from users where id = $1`, userID).Scan(&email, &name); err != nil {
		borgo.LogContext(ctx).Error("rescue letter", "err", err)
		return
	}
	code := tongueOfUser(ctx, userID)
	if _, err := newEmailToken(ctx, userID, "rescue", email, rescueLife, func(token string) (string, string) {
		l := rescueLetter(code, name, link("/reset/"+token))
		return l.Subject, l.Body
	}); err != nil {
		borgo.LogContext(ctx).Error("rescue letter", "err", err)
	}
}

func sweepEmailTokens(ctx context.Context) {
	if _, err := db.DB.ExecContext(ctx,
		`delete from email_tokens where expires_at < now() - interval '1 day' or used_at < now() - interval '1 day'`); err != nil {
		borgo.LogContext(ctx).Error("sweep email tokens", "err", err)
	}
}

// undeliverable says whether an address is one no letter can reach
func undeliverable(to string) bool {
	return strings.HasSuffix(strings.ToLower(strings.TrimSpace(to)), ".invalid")
}
