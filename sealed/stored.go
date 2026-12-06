package sealed

import "context"

// Entry is one stored value and the row it is on.
type Entry struct {
	// the row, as Purpose is given it where the value is written and read
	ID    string
	Value string
}

// Change is one value to write in place of another.
type Change struct {
	ID       string
	Old, New string
}

// Store is one column of values to keep sealed.
type Store interface {
	// Pending returns at most limit entries whose value is not empty and
	// does not begin with marker, in the order of their ID, after the ID
	// given ("" for the first).
	Pending(ctx context.Context, marker, after string, limit int) ([]Entry, error)
	// Replace writes every change or none. Each is written only where the
	// row still holds Old: a value somebody changed in the meantime is left
	// to them.
	Replace(ctx context.Context, changes []Change) error
}

// Report says what one pass over a column did.
type Report struct {
	// plain before, sealed now
	Sealed int
	// sealed with a previous key before, with the current one now
	Rekeyed int
	// could not be opened, and left as they were
	Unreadable int
}

// SealStored seals what a column still holds plain, and seals again with
// the current key what a previous key sealed. It works a batch at a time,
// every batch written whole or not at all, and it is safe to run at every
// boot: a row sealed with the current key is not looked at again, and a
// pass that was interrupted leaves rows the next one finds.
//
// A value that does not open - sealed with a key that is gone, or changed
// - is told to unreadable with its row and the reason, counted, and left
// alone: it is whoever uses it who refuses, not this.
func (k *Keyring) SealStored(ctx context.Context, kind string, store Store, batch int, unreadable func(id string, err error)) (Report, error) {
	var report Report
	if k == nil || len(k.keys) == 0 {
		return report, ErrNoKey
	}
	if batch < 1 {
		batch = 1
	}
	after := ""
	for {
		entries, err := store.Pending(ctx, k.Marker(), after, batch)
		if err != nil {
			return report, err
		}
		if len(entries) == 0 {
			return report, nil
		}
		var changes []Change
		sealed, rekeyed := 0, 0
		for _, e := range entries {
			// past this row whatever becomes of it: one that cannot be opened
			// must not be the one every batch begins with
			after = e.ID
			purpose := Purpose(kind, e.ID)
			plain, err := k.Open(purpose, e.Value)
			if err != nil {
				report.Unreadable++
				if unreadable != nil {
					unreadable(e.ID, err)
				}
				continue
			}
			fresh, err := k.Seal(purpose, plain)
			if err != nil {
				return report, err
			}
			changes = append(changes, Change{ID: e.ID, Old: e.Value, New: fresh})
			if Sealed(e.Value) {
				rekeyed++
			} else {
				sealed++
			}
		}
		if len(changes) > 0 {
			if err := store.Replace(ctx, changes); err != nil {
				return report, err
			}
		}
		report.Sealed += sealed
		report.Rekeyed += rekeyed
		if err := ctx.Err(); err != nil {
			return report, err
		}
	}
}
