// Package backup seals a backup before it leaves the machine, and opens it
// again for a restore: deploy/backup.sh pipes the dump and the tarball of
// the files through `piazza backup-seal`, deploy/restore.sh through
// `piazza backup-open`.
//
// A sealed backup is an age file (age-encryption.org/v1, the C2SP
// specification), written by filippo.io/age, the specification's own
// implementation: the same file the age command opens, on any machine,
// without piazza. Nothing here is a format of piazza's.
//
// Two ways to seal, one at a time, as age allows:
//
//   - to recipients (BACKUP_RECIPIENTS): public keys, whose secret halves
//     live somewhere else than the server. The server can seal and cannot
//     open, so a server broken into does not open the backups it made. A
//     key `piazza backup-key` makes is a hybrid of ML-KEM-768 and X25519,
//     as age 1.3 makes them, so that what is recorded today is not opened
//     by a quantum computer later; plain X25519 keys (age1...) are taken
//     too.
//   - with a passphrase (BACKUP_PASSPHRASE_FILE): scrypt as age does it,
//     at age's own work factor. The passphrase is on the server, so it
//     keeps a copy off the machine closed and not the server itself.
//
// The plain dump is never written to the disk on the way: it goes from
// pg_dump through the seal into the file.
package backup

import (
	"bufio"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
	"time"

	"filippo.io/age"
)

// MinPassphrase is the shortest passphrase taken, in characters.
const MinPassphrase = 16

// ErrNoWay: neither recipients nor a passphrase is set.
var ErrNoWay = errors.New("no way to seal a backup is set: BACKUP_RECIPIENTS (public keys, `piazza backup-key` makes one) or BACKUP_PASSPHRASE_FILE")

// Config is how backups are sealed.
type Config struct {
	// public keys, separated by spaces, commas or lines
	Recipients string
	// the path of a file whose first line is the passphrase
	PassphraseFile string
}

// FromEnv reads the configuration from the environment.
func FromEnv(getenv func(string) string) Config {
	return Config{Recipients: getenv("BACKUP_RECIPIENTS"), PassphraseFile: strings.TrimSpace(getenv("BACKUP_PASSPHRASE_FILE"))}
}

// Way says how backups would be sealed, for a line of the log: never a key.
func (c Config) Way() (string, error) {
	rs, err := c.recipients()
	if err != nil {
		return "", err
	}
	if len(rs) > 0 {
		return fmt.Sprintf("to %d recipient key(s)", len(rs)), nil
	}
	return "with the passphrase of BACKUP_PASSPHRASE_FILE", nil
}

func (c Config) recipients() ([]age.Recipient, error) {
	fields := strings.FieldsFunc(c.Recipients, func(r rune) bool { return r == ',' || r == ' ' || r == '\n' || r == '\r' || r == '\t' })
	hasKeys, hasPass := len(fields) > 0, c.PassphraseFile != ""
	switch {
	case hasKeys && hasPass:
		return nil, errors.New("BACKUP_RECIPIENTS and BACKUP_PASSPHRASE_FILE are both set: an age file is sealed to keys or with a passphrase, not both - keep one")
	case hasKeys:
		rs, err := age.ParseRecipients(strings.NewReader(strings.Join(fields, "\n")))
		if err != nil {
			return nil, fmt.Errorf("BACKUP_RECIPIENTS: %w", err)
		}
		return rs, nil
	case hasPass:
		pass, err := readPassphrase(c.PassphraseFile)
		if err != nil {
			return nil, err
		}
		r, err := age.NewScryptRecipient(pass)
		if err != nil {
			return nil, err
		}
		return []age.Recipient{r}, nil
	}
	return nil, ErrNoWay
}

// the first line of the file, as it is but for the line's end. The error
// names the file, never what is in it
func readPassphrase(path string) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", fmt.Errorf("BACKUP_PASSPHRASE_FILE: %w", err)
	}
	defer f.Close()
	line, err := bufio.NewReader(io.LimitReader(f, 4096)).ReadString('\n')
	if err != nil && !errors.Is(err, io.EOF) {
		return "", fmt.Errorf("BACKUP_PASSPHRASE_FILE: %w", err)
	}
	line = strings.TrimRight(line, "\r\n")
	if len([]rune(line)) < MinPassphrase {
		return "", fmt.Errorf("BACKUP_PASSPHRASE_FILE: the passphrase in %s is shorter than %d characters (openssl rand -base64 32)", path, MinPassphrase)
	}
	return line, nil
}

// Seal writes what src holds to dst, sealed as the configuration says. An
// error leaves dst with an age file that does not open: the caller removes
// it.
func Seal(dst io.Writer, src io.Reader, c Config) error {
	rs, err := c.recipients()
	if err != nil {
		return err
	}
	w, err := age.Encrypt(dst, rs...)
	if err != nil {
		return err
	}
	if _, err := io.Copy(w, src); err != nil {
		return err
	}
	return w.Close()
}

// Open writes what a sealed backup holds to dst, with the identities of a
// file (`piazza backup-key` writes one) or with the passphrase of a file.
// A file that was cut short, changed, or sealed for somebody else is an
// error, and what was written before it must not be used.
func Open(dst io.Writer, src io.Reader, identityFile, passphraseFile string) error {
	var ids []age.Identity
	switch {
	case identityFile != "" && passphraseFile != "":
		return errors.New("an identity file or a passphrase file, not both")
	case identityFile != "":
		f, err := os.Open(identityFile)
		if err != nil {
			return err
		}
		ids, err = age.ParseIdentities(f)
		f.Close()
		if err != nil {
			return fmt.Errorf("%s: %w", identityFile, err)
		}
	case passphraseFile != "":
		pass, err := readPassphrase(passphraseFile)
		if err != nil {
			return err
		}
		id, err := age.NewScryptIdentity(pass)
		if err != nil {
			return err
		}
		ids = []age.Identity{id}
	default:
		return errors.New("say what opens the backup: -i <identity file> or -p <passphrase file>")
	}
	r, err := age.Decrypt(src, ids...)
	if err != nil {
		return err
	}
	_, err = io.Copy(dst, r)
	return err
}

// NewKey writes a new identity, as age-keygen -pq writes one, and returns
// its recipient: the line for BACKUP_RECIPIENTS. The identity is the secret
// that opens every backup sealed to it, and belongs somewhere other than
// the server.
func NewKey(w io.Writer, now time.Time) (string, error) {
	id, err := age.GenerateHybridIdentity()
	if err != nil {
		return "", err
	}
	recipient := id.Recipient().String()
	_, err = fmt.Fprintf(w, "# piazza backups, made %s: this opens them. Keep it away from the server and its backups.\n# public key: %s\n%s\n",
		now.UTC().Format(time.RFC3339), recipient, id.String())
	return recipient, err
}
