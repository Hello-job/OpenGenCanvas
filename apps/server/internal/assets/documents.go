package assets

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/xml"
	"errors"
	"io"
	"path"
	"strings"
	"unicode/utf8"

	"github.com/ledongthuc/pdf"
)

var ErrFileInvalid = errors.New("invalid_agent_file")
var ErrFileTooLarge = errors.New("agent_file_too_large")
var ErrFileNoText = errors.New("agent_file_no_text")

const FileTextLimit = 32768

func documentName(raw string) (string, error) {
	name := path.Base(strings.ReplaceAll(raw, "\\", "/"))
	if name == "." || strings.TrimSpace(name) == "" || len([]rune(name)) > 200 || strings.ContainsAny(name, "\x00\r\n") {
		return "", ErrFileInvalid
	}
	return name, nil
}

// ExtractDocument never follows links or executes embedded document content.
func ExtractDocument(ctx context.Context, name string, data []byte) (text, mime string, err error) {
	defer func() {
		if recover() != nil {
			text, mime, err = "", "", ErrFileInvalid
		}
	}()
	if len(data) == 0 || len(data) > 20*1024*1024 {
		return "", "", ErrFileTooLarge
	}
	if ctx.Err() != nil {
		return "", "", ctx.Err()
	}
	switch strings.ToLower(path.Ext(name)) {
	case ".txt", ".md":
		if !utf8.Valid(data) || bytes.IndexByte(data, 0) >= 0 {
			return "", "", ErrFileInvalid
		}
		text, mime = strings.TrimPrefix(string(data), "\ufeff"), "text/plain"
		if strings.HasSuffix(strings.ToLower(name), ".md") {
			mime = "text/markdown"
		}
	case ".docx":
		mime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
		reader, e := zip.NewReader(bytes.NewReader(data), int64(len(data)))
		if e != nil || len(reader.File) > 2000 {
			return "", "", ErrFileInvalid
		}
		found := false
		for _, file := range reader.File {
			if file.Name != "word/document.xml" {
				continue
			}
			if found || file.UncompressedSize64 > 4*1024*1024 {
				return "", "", ErrFileTooLarge
			}
			found = true
			body, e := file.Open()
			if e != nil {
				return "", "", ErrFileInvalid
			}
			xmlData, e := io.ReadAll(io.LimitReader(body, 4*1024*1024+1))
			body.Close()
			if e != nil || len(xmlData) > 4*1024*1024 {
				return "", "", ErrFileTooLarge
			}
			decoder := xml.NewDecoder(bytes.NewReader(xmlData))
			var result strings.Builder
			inText := false
			for {
				if ctx.Err() != nil {
					return "", "", ctx.Err()
				}
				token, e := decoder.Token()
				if e == io.EOF {
					break
				}
				if e != nil {
					return "", "", ErrFileInvalid
				}
				switch element := token.(type) {
				case xml.StartElement:
					if element.Name.Space != "http://schemas.openxmlformats.org/wordprocessingml/2006/main" {
						continue
					}
					switch element.Name.Local {
					case "t":
						inText = true
					case "tab":
						result.WriteString("\t")
					case "br":
						result.WriteString("\n")
					}
				case xml.CharData:
					if inText {
						result.Write(element)
					}
				case xml.EndElement:
					if element.Name.Space != "http://schemas.openxmlformats.org/wordprocessingml/2006/main" {
						continue
					}
					if element.Name.Local == "t" {
						inText = false
					}
					if element.Name.Local == "p" {
						result.WriteString("\n")
					}
				}
				if result.Len() > FileTextLimit {
					return "", "", ErrFileTooLarge
				}
			}
			text = result.String()
		}
		if !found {
			return "", "", ErrFileInvalid
		}
	case ".pdf":
		mime = "application/pdf"
		if !bytes.HasPrefix(data, []byte("%PDF-")) {
			return "", "", ErrFileInvalid
		}
		reader, e := pdf.NewReader(&documentReader{ctx: ctx, reader: bytes.NewReader(data), budget: 64 * 1024 * 1024}, int64(len(data)))
		if e != nil || reader.NumPage() < 1 {
			return "", "", ErrFileInvalid
		}
		if reader.NumPage() > 100 {
			return "", "", ErrFileTooLarge
		}
		var result strings.Builder
		for i := 1; i <= reader.NumPage(); i++ {
			if ctx.Err() != nil {
				return "", "", ctx.Err()
			}
			page := reader.Page(i)
			fonts := map[string]*pdf.Font{}
			for _, name := range page.Fonts() {
				if fonts[name] == nil {
					font := page.Font(name)
					fonts[name] = &font
				}
			}
			value, e := page.GetPlainText(fonts)
			if e != nil {
				return "", "", ErrFileInvalid
			}
			result.WriteString(value)
			result.WriteByte('\n')
			if result.Len() > FileTextLimit {
				return "", "", ErrFileTooLarge
			}
		}
		text = result.String()
	default:
		return "", "", ErrFileInvalid
	}
	text = strings.TrimSpace(strings.ReplaceAll(text, "\r\n", "\n"))
	if !utf8.ValidString(text) || strings.ContainsRune(text, 0) {
		return "", "", ErrFileInvalid
	}
	if len(text) > FileTextLimit {
		return "", "", ErrFileTooLarge
	}
	if text == "" {
		return "", "", ErrFileNoText
	}
	return text, mime, nil
}

type documentReader struct {
	ctx    context.Context
	reader *bytes.Reader
	budget int
}

func (r *documentReader) ReadAt(p []byte, offset int64) (int, error) {
	if err := r.ctx.Err(); err != nil {
		return 0, err
	}
	r.budget -= len(p)
	if r.budget < 0 {
		return 0, ErrFileTooLarge
	}
	return r.reader.ReadAt(p, offset)
}
