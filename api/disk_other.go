//go:build !linux && !darwin

package api

// where the free space cannot be read, the floor is not held: piazza ships
// for Linux, and a developer's machine is not refused its files
func freeBytes(string) (int64, bool) { return 0, false }
