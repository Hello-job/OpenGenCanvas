package skills

import (
	"archive/zip"
	"bytes"
	"compress/gzip"
	"encoding/json"
	"errors"
	"io"
	"io/fs"
	"path"
	"sort"
	"strings"
	"unicode/utf8"
)

const (
	maxPackageFiles = 2048
	maxPackageBytes = 64 << 20
	maxPackageFile  = 48 << 20
)

var ErrArchive = errors.New("creative_skill_archive_invalid")

func ValidResourcePath(name string) bool {
	return fs.ValidPath(name) && name != "." && !strings.ContainsAny(name, "\\\x00")
}

// Resource describes a frozen package entry. Binary content never enters model context.
type Resource struct {
	Path  string `json:"path"`
	Bytes int64  `json:"bytes"`
	Text  bool   `json:"text"`
}

type Package struct {
	entries map[string]*zip.File
	legacy  map[string]string
}

func loadPackage(directory string, guides []string) ([]byte, error) {
	var out bytes.Buffer
	writer := zip.NewWriter(&out)
	count, total := 0, 0
	// Freeze each guide with the suite so it never reads outside its own run snapshot.
	seen := map[string]bool{}
	write := func(relative string, body []byte) error {
		if seen[relative] {
			return ErrArchive
		}
		seen[relative] = true
		count++
		total += len(body)
		if !ValidResourcePath(relative) ||
			count > maxPackageFiles ||
			total > maxPackageBytes ||
			len(body) > maxPackageFile {
			return ErrArchive
		}
		file, err := writer.Create(relative)
		if err != nil {
			return err
		}
		_, err = file.Write(body)
		return err
	}
	add := func(dir, prefix string) error {
		return fs.WalkDir(files, dir, func(name string, entry fs.DirEntry, walkErr error) error {
			if walkErr != nil {
				return walkErr
			}
			if entry.IsDir() {
				return nil
			}
			relative := prefix + webResourcePath(strings.TrimPrefix(name, dir+"/"))
			body, err := files.ReadFile(name)
			if err != nil {
				return err
			}
			if err := write(relative, webResource(name, body)); err != nil {
				return err
			}
			if adapted := webReference(name); adapted != "" {
				return write(prefix+adapted, webResource(dir+"/"+adapted, body))
			}
			return nil
		})
	}
	if err := add(directory, ""); err != nil {
		return nil, err
	}
	if err := addSkillGuides(directory, guides, add); err != nil {
		return nil, err
	}
	if err := writer.Close(); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}

func addSkillGuides(directory string, guides []string, add func(dir, prefix string) error) error {
	for _, guide := range guides {
		if !fs.ValidPath(guide) || guide == "." || strings.Contains(guide, "/") || guide == directory {
			return ErrArchive
		}
		if _, err := fs.Stat(files, guide+"/SKILL.md"); err != nil {
			return err
		}
		if err := add(guide, "guides/"+guide+"/"); err != nil {
			return err
		}
	}
	return nil
}

// OpenPackage accepts new ZIP packages and old gzip/JSON run snapshots.
// ZIP metadata is checked before extraction; a read also checks size and CRC.
func OpenPackage(archive []byte) (*Package, error) {
	p := &Package{entries: map[string]*zip.File{}, legacy: map[string]string{}}
	if len(archive) == 0 {
		return p, nil
	}
	if len(archive) > maxPackageBytes {
		return nil, ErrArchive
	}
	if !bytes.HasPrefix(archive, []byte("PK")) {
		legacy, err := decodeLegacy(archive)
		p.legacy = legacy
		return p, err
	}
	reader, err := zip.NewReader(bytes.NewReader(archive), int64(len(archive)))
	if err != nil || len(reader.File) > maxPackageFiles {
		return nil, ErrArchive
	}
	var total uint64
	for _, file := range reader.File {
		total += file.UncompressedSize64
		if !ValidResourcePath(file.Name) || file.Mode()&fs.ModeType != 0 ||
			file.UncompressedSize64 > maxPackageFile || total > maxPackageBytes || p.entries[file.Name] != nil {
			return nil, ErrArchive
		}
		p.entries[file.Name] = file
	}
	return p, nil
}

func textResource(name string) bool {
	switch strings.ToLower(path.Ext(name)) {
	case ".md", ".txt", ".json", ".jsonl", ".yaml", ".yml", ".py", ".js", ".mjs", ".cjs",
		".html", ".css", ".svg", ".csv", ".tsv", ".sh", ".jsx", ".ts", ".tsx", ".srt", ".abc", ".toml", ".xml", "":
		return true
	}
	return false
}

func (p *Package) List() []Resource {
	result := make([]Resource, 0, len(p.entries)+len(p.legacy))
	for name, file := range p.entries {
		result = append(result, Resource{name, int64(file.UncompressedSize64), textResource(name)})
	}
	for name, body := range p.legacy {
		result = append(result, Resource{name, int64(len(body)), true})
	}
	sort.Slice(result, func(i, j int) bool { return result[i].Path < result[j].Path })
	return result
}

func (p *Package) Read(name string) ([]byte, error) {
	if !ValidResourcePath(name) {
		return nil, ErrArchive
	}
	if body, ok := p.legacy[name]; ok {
		return []byte(body), nil
	}
	file := p.entries[name]
	if file == nil {
		return nil, fs.ErrNotExist
	}
	reader, err := file.Open()
	if err != nil {
		return nil, err
	}
	defer reader.Close()
	body, err := io.ReadAll(io.LimitReader(reader, maxPackageFile+1))
	if err != nil || len(body) != int(file.UncompressedSize64) {
		return nil, ErrArchive
	}
	return body, nil
}

func decodeLegacy(archive []byte) (map[string]string, error) {
	reader, err := gzip.NewReader(bytes.NewReader(archive))
	if err != nil {
		return nil, ErrArchive
	}
	defer reader.Close()
	data, err := io.ReadAll(io.LimitReader(reader, (1<<20)+1))
	if err != nil || len(data) > 1<<20 {
		return nil, ErrArchive
	}
	var result map[string]string
	if json.Unmarshal(data, &result) != nil || len(result) > 128 {
		return nil, ErrArchive
	}
	for name, body := range result {
		if !ValidResourcePath(name) || len(body) > 64<<10 {
			return nil, ErrArchive
		}
	}
	return result, nil
}

// DecodeArchive remains for legacy consumers. New tools use Package for lazy reads.
func DecodeArchive(archive []byte) (map[string]string, error) {
	p, err := OpenPackage(archive)
	if err != nil {
		return nil, err
	}
	result := map[string]string{}
	for _, resource := range p.List() {
		if !resource.Text {
			continue
		}
		body, err := p.Read(resource.Path)
		if err != nil {
			return nil, err
		}
		if utf8.Valid(body) {
			result[resource.Path] = string(body)
		}
	}
	return result, nil
}
