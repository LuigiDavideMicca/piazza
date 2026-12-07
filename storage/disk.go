package storage

import (
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"time"
)

// Disk keeps the files in a directory of this machine, laid out as piazza
// always laid them out: an attachment at the top, the faces in avatars/,
// the emoji in emoji/, and the small copies of pictures in thumbs/.
type Disk struct {
	Dir string
}

func (d Disk) Name() string { return "the directory " + d.Dir }

func (d Disk) path(key string) (string, error) {
	if !ValidKey(key) {
		return "", refused(key)
	}
	return filepath.Join(d.Dir, filepath.FromSlash(key)), nil
}

func (d Disk) Put(ctx context.Context, key string, r io.ReadSeeker, size int64) error {
	path, err := d.path(key)
	if err != nil {
		return err
	}
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return dirError(dir, err)
	}
	// written beside its name and moved onto it when whole: a reader never
	// sees half a file, and a write that fails leaves only the part, which
	// is removed
	tmp, err := os.CreateTemp(dir, ".part-*")
	if err != nil {
		return dirError(dir, err)
	}
	written, err := io.Copy(tmp, io.LimitReader(r, size+1))
	if err == nil && written != size {
		err = fmt.Errorf("storage: %d bytes were to be written, %d came", size, written)
	}
	// a close that fails is a write that failed: the bytes may not be there
	if closeErr := tmp.Close(); err == nil {
		err = closeErr
	}
	if err == nil {
		err = os.Rename(tmp.Name(), path)
	}
	if err != nil {
		os.Remove(tmp.Name())
		return err
	}
	return nil
}

func (d Disk) Open(ctx context.Context, key string) (Object, error) {
	path, err := d.path(key)
	if err != nil {
		return nil, err
	}
	// only a file Put could have written: a link pointing out of the
	// directory is not one
	link, err := os.Lstat(path)
	if errors.Is(err, fs.ErrNotExist) || (err == nil && !link.Mode().IsRegular()) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	file, err := os.Open(path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	info, err := file.Stat()
	if err != nil {
		file.Close()
		return nil, err
	}
	return diskObject{file, info}, nil
}

type diskObject struct {
	*os.File
	info fs.FileInfo
}

func (o diskObject) Size() int64        { return o.info.Size() }
func (o diskObject) ModTime() time.Time { return o.info.ModTime() }

func (d Disk) Remove(ctx context.Context, key string) error {
	path, err := d.path(key)
	if err != nil {
		return err
	}
	if err := os.Remove(path); err != nil && !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	return nil
}

// Walk calls fn with the key and the size of every file in the directory
// that is one piazza made; anything else there is passed over.
func (d Disk) Walk(fn func(key string, size int64) error) error {
	return filepath.WalkDir(d.Dir, func(path string, entry fs.DirEntry, err error) error {
		if err != nil {
			if errors.Is(err, fs.ErrNotExist) && path == d.Dir {
				return nil
			}
			return err
		}
		if !entry.Type().IsRegular() {
			return nil
		}
		rel, err := filepath.Rel(d.Dir, path)
		if err != nil {
			return err
		}
		key := filepath.ToSlash(rel)
		if !ValidKey(key) {
			return nil
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		return fn(key, info.Size())
	})
}

// dirError names the directory, and on a refused permission the trap a
// container sets: a volume mounted below a directory the image owns is
// created by root, and the app does not run as root
func dirError(dir string, err error) error {
	if errors.Is(err, fs.ErrPermission) {
		return fmt.Errorf("storage: cannot write to %s: %w (in a container, mount the volume at a directory the image creates for the app's user, not below it)", dir, err)
	}
	return fmt.Errorf("storage: cannot write to %s: %w", dir, err)
}
