package storage

import (
	"bytes"
	"errors"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"os"
	"path/filepath"
	"regexp"

	_ "golang.org/x/image/webp"
)

var ErrInvalid = errors.New("invalid_image_asset")
var keyPattern = regexp.MustCompile(`^[a-f0-9-]{36}$`)

type Info struct {
	MIME          string
	Size          int64
	Width, Height int
	DurationMS    int64
}

func NewLocal(root string) (*Store, error) {
	path, e := filepath.Abs(root)
	if e != nil {
		return nil, errors.New("storage_unavailable")
	}
	if e = os.MkdirAll(path, 0700); e != nil {
		return nil, errors.New("storage_unavailable")
	}
	// Root confinement also rejects symlink traversal for reads and writes.
	return &Store{root: path}, nil
}
func Inspect(data []byte) (Info, error) {
	if len(data) == 0 || len(data) > 30*1024*1024 {
		return Info{}, ErrInvalid
	}
	c, format, e := image.DecodeConfig(bytes.NewReader(data))
	if e != nil || c.Width <= 0 || c.Height <= 0 || c.Width > 16384 || c.Height > 16384 || int64(c.Width)*int64(c.Height) > 70_000_000 {
		return Info{}, ErrInvalid
	}
	mime := map[string]string{"png": "image/png", "jpeg": "image/jpeg", "webp": "image/webp"}[format]
	if mime == "" {
		return Info{}, ErrInvalid
	}
	return Info{MIME: mime, Size: int64(len(data)), Width: c.Width, Height: c.Height}, nil
}
func (s *Store) Put(key string, data []byte) (Info, error) {
	info, e := Inspect(data)
	if e != nil || !keyPattern.MatchString(key) {
		return Info{}, ErrInvalid
	}
	return s.put(key, data, info)
}
func (s *Store) put(key string, data []byte, info Info) (Info, error) {
	if !keyPattern.MatchString(key) {
		return Info{}, ErrInvalid
	}
	root, e := os.OpenRoot(s.root)
	if e != nil {
		return Info{}, errors.New("storage_unavailable")
	}
	defer root.Close()
	tmp, e := os.CreateTemp(s.root, ".image-*")
	if e != nil {
		return Info{}, errors.New("storage_unavailable")
	}
	name := filepath.Base(tmp.Name())
	defer root.Remove(name)
	if _, e = tmp.Write(data); e == nil {
		e = tmp.Sync()
	}
	closeErr := tmp.Close()
	if e != nil || closeErr != nil {
		return Info{}, errors.New("storage_unavailable")
	}
	if e = root.Rename(name, key); e != nil {
		return Info{}, errors.New("storage_unavailable")
	}
	return info, nil
}
func (s *Store) Open(key string) (*os.File, error) {
	if !keyPattern.MatchString(key) {
		return nil, ErrInvalid
	}
	root, e := os.OpenRoot(s.root)
	if e != nil {
		return nil, errors.New("storage_unavailable")
	}
	defer root.Close()
	file, e := root.Open(key)
	if e != nil {
		return nil, errors.New("image_asset_unavailable")
	}
	return file, nil
}

func (s *Store) RemoveLocal(key string) error {
	if !keyPattern.MatchString(key) {
		return ErrInvalid
	}
	root, err := os.OpenRoot(s.root)
	if err != nil {
		return err
	}
	defer root.Close()
	return root.Remove(key)
}
func (s *Store) Read(key string) ([]byte, error) {
	file, e := s.Open(key)
	if e != nil {
		return nil, e
	}
	defer file.Close()
	data, e := io.ReadAll(io.LimitReader(file, 30*1024*1024+1))
	if e != nil || len(data) > 30*1024*1024 {
		return nil, ErrInvalid
	}
	return data, nil
}
