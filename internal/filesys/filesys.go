// Package filesys handles file I/O and atomic saves for Mado.
package filesys

import (
	"errors"
	"io"
	"os"
	"path/filepath"
)

// ReadFile returns the content of the file at path.
func ReadFile(path string) (string, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	return string(b), nil
}

// WriteFile writes content to path through a same-directory temporary file.
// The old target is left untouched until the complete replacement is ready.
func WriteFile(path, content string) error {
	// Rename replaces a symlink itself, so resolve an existing link before
	// creating the replacement. A dangling link fails closed instead.
	writePath := path
	if info, err := os.Lstat(path); err == nil && info.Mode()&os.ModeSymlink != 0 {
		writePath, err = filepath.EvalSymlinks(path)
		if err != nil {
			return err
		}
	} else if err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}

	mode := os.FileMode(0o644)
	if info, err := os.Stat(writePath); err == nil {
		mode = info.Mode().Perm()
	} else if !errors.Is(err, os.ErrNotExist) {
		return err
	}

	tmp, err := os.CreateTemp(filepath.Dir(writePath), ".mado-*")
	if err != nil {
		return err
	}
	committed := false
	defer func() {
		if !committed {
			_ = tmp.Close()
			_ = os.Remove(tmp.Name())
		}
	}()

	if err := tmp.Chmod(mode); err != nil {
		return err
	}
	written, err := tmp.Write([]byte(content))
	if err != nil {
		return err
	}
	if written != len(content) {
		return io.ErrShortWrite
	}
	if err := tmp.Sync(); err != nil {
		return err
	}
	if err := tmp.Close(); err != nil {
		return err
	}
	if err := os.Rename(tmp.Name(), writePath); err != nil {
		return err
	}
	committed = true
	return nil
}
