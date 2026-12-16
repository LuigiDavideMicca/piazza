package sealed

import (
	"errors"
	"fmt"
	"os"
	"runtime"
	"strings"
)

// Load makes the keyring from the environment.
//
// DATA_KEY is the key. Without one, the key is derived from SESSION_SECRET:
// an instance that was running before values were sealed starts as it is,
// with nothing to set. The note says so, for the log.
//
// What still opens, and never seals: the keys in DATA_KEY_PREVIOUS, comma
// separated, and the keys derived from SESSION_SECRET and from
// SESSION_SECRET_PREVIOUS. The last two are what make setting a DATA_KEY on
// a running instance, or rotating its SESSION_SECRET the way borgo
// documents, a change that strands nothing: SealStored then seals again,
// with the current key, whatever an older one sealed.
//
// DATA_KEY_FILE names a file that holds the key in place of DATA_KEY: a
// secret mounted into the container, kept out of the environment, where
// every process the app starts and every `docker inspect` can read it. Its
// first line is the key; any line after it is a previous key, as
// DATA_KEY_PREVIOUS is. Lines that are empty or begin with # are passed
// over. Both DATA_KEY and DATA_KEY_FILE set is an error: which one seals
// must never be a guess.
//
// A DATA_KEY or a previous one that is malformed or short is an error, and
// the boot is refused: a weak key is a mistake, not an omission. With no
// DATA_KEY and no SESSION_SECRET the keyring is nil, sealing fails for each
// use that needs it, and the note says why.
func Load(getenv func(string) string) (ring *Keyring, note string, err error) {
	var current *Source
	var previous []Source

	var notes []string
	previousRaw := list(getenv("DATA_KEY_PREVIOUS"))
	if path := strings.TrimSpace(getenv("DATA_KEY_FILE")); path != "" {
		if strings.TrimSpace(getenv("DATA_KEY")) != "" {
			return nil, "", errors.New("DATA_KEY and DATA_KEY_FILE are both set: keep one")
		}
		keys, warning, err := readKeyFile(path)
		if err != nil {
			return nil, "", fmt.Errorf("DATA_KEY_FILE: %w", err)
		}
		if warning != "" {
			notes = append(notes, warning)
		}
		src, err := DataKey(keys[0])
		if err != nil {
			return nil, "", fmt.Errorf("DATA_KEY_FILE: the first line: %w", err)
		}
		current = &src
		for i, raw := range keys[1:] {
			src, err := DataKey(raw)
			if err != nil {
				return nil, "", fmt.Errorf("DATA_KEY_FILE: line %d of the keys: %w", i+2, err)
			}
			previous = append(previous, src)
		}
	} else if raw := strings.TrimSpace(getenv("DATA_KEY")); raw != "" {
		src, err := DataKey(raw)
		if err != nil {
			return nil, "", fmt.Errorf("DATA_KEY: %w", err)
		}
		current = &src
	}
	for i, raw := range previousRaw {
		src, err := DataKey(raw)
		if err != nil {
			return nil, "", fmt.Errorf("DATA_KEY_PREVIOUS: key %d: %w", i+1, err)
		}
		previous = append(previous, src)
	}
	// a SESSION_SECRET too short to derive from is borgo's to refuse, in its
	// own words; here it is no key
	if src, err := SessionSecret(getenv("SESSION_SECRET")); err == nil {
		if current == nil {
			current = &src
			notes = append(notes, "secrets in the database are sealed with a key derived from SESSION_SECRET, and files are kept as they come; setting DATA_KEY separates the two and seals the files (docs/configuration.md)")
		} else {
			previous = append(previous, src)
		}
	}
	for _, raw := range list(getenv("SESSION_SECRET_PREVIOUS")) {
		if src, err := SessionSecret(raw); err == nil {
			previous = append(previous, src)
		}
	}
	if current == nil {
		return nil, "neither DATA_KEY nor SESSION_SECRET is set: nothing can be sealed, so a second step, an outgoing webhook and a push subscription cannot be set up", nil
	}
	ring, err = New(*current, previous...)
	if err != nil {
		return nil, "", err
	}
	return ring, strings.Join(notes, "; "), nil
}

// readKeyFile reads the keys of DATA_KEY_FILE, the current one first. The
// error names the file and what is wrong with it, never a key. A file other
// accounts of the machine may read is said, not refused: a secret mount is
// often made so by the tool that mounts it, and the container is the one
// account there
func readKeyFile(path string) (keys []string, warning string, err error) {
	info, err := os.Stat(path)
	if err != nil {
		return nil, "", err
	}
	if !info.Mode().IsRegular() {
		return nil, "", fmt.Errorf("%s is not a file", path)
	}
	if info.Size() > 64<<10 {
		return nil, "", fmt.Errorf("%s is %d bytes: a file of keys is a few lines", path, info.Size())
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, "", err
	}
	for _, line := range strings.Split(string(raw), "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		keys = append(keys, line)
	}
	if len(keys) == 0 {
		return nil, "", fmt.Errorf("%s holds no key", path)
	}
	if runtime.GOOS != "windows" && info.Mode().Perm()&0o077 != 0 {
		warning = fmt.Sprintf("DATA_KEY_FILE %s may be read by other accounts of this machine (mode %04o): chmod 600 it, or 400", path, info.Mode().Perm())
	}
	return keys, warning, nil
}

func list(raw string) []string {
	var out []string
	for _, item := range strings.Split(raw, ",") {
		if item = strings.TrimSpace(item); item != "" {
			out = append(out, item)
		}
	}
	return out
}
