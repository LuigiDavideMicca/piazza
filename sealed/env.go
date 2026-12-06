package sealed

import (
	"fmt"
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
// A DATA_KEY or a previous one that is malformed or short is an error, and
// the boot is refused: a weak key is a mistake, not an omission. With no
// DATA_KEY and no SESSION_SECRET the keyring is nil, sealing fails for each
// use that needs it, and the note says why.
func Load(getenv func(string) string) (ring *Keyring, note string, err error) {
	var current *Source
	var previous []Source

	if raw := strings.TrimSpace(getenv("DATA_KEY")); raw != "" {
		src, err := DataKey(raw)
		if err != nil {
			return nil, "", fmt.Errorf("DATA_KEY: %w", err)
		}
		current = &src
	}
	for i, raw := range list(getenv("DATA_KEY_PREVIOUS")) {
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
			note = "secrets in the database are sealed with a key derived from SESSION_SECRET; setting DATA_KEY separates the two (docs/configuration.md)"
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
	return ring, note, nil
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
