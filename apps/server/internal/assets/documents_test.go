package assets

import (
	"archive/zip"
	"bytes"
	"context"
	"fmt"
	"strings"
	"testing"
)

func testDocument(t *testing.T, text string) []byte {
	t.Helper()
	var out bytes.Buffer
	writer := zip.NewWriter(&out)
	file, err := writer.Create("word/document.xml")
	if err != nil {
		t.Fatal(err)
	}
	_, err = file.Write([]byte(`<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>` + text + `</w:t></w:r></w:p></w:body></w:document>`))
	if err != nil {
		t.Fatal(err)
	}
	if err = writer.Close(); err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}

func testPDF(text string) []byte {
	content := "BT /F1 12 Tf 20 40 Td (" + text + ") Tj ET"
	objects := []string{"<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>", "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 200 100] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>", fmt.Sprintf("<< /Length %d >>\nstream\n%s\nendstream", len(content), content)}
	var result bytes.Buffer
	result.WriteString("%PDF-1.4\n")
	offsets := []int{0}
	for index, object := range objects {
		offsets = append(offsets, result.Len())
		fmt.Fprintf(&result, "%d 0 obj\n%s\nendobj\n", index+1, object)
	}
	start := result.Len()
	fmt.Fprintf(&result, "xref\n0 %d\n0000000000 65535 f \n", len(offsets))
	for _, offset := range offsets[1:] {
		fmt.Fprintf(&result, "%010d 00000 n \n", offset)
	}
	fmt.Fprintf(&result, "trailer << /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF", len(offsets), start)
	return result.Bytes()
}

func TestExtractAgentDocuments(t *testing.T) {
	for _, test := range []struct {
		name string
		data []byte
		want string
	}{{"brief.txt", []byte("\xef\xbb\xbf中文需求\r\n第二行"), "中文需求\n第二行"}, {"brief.md", []byte("# 需求\n画面保持简洁"), "# 需求\n画面保持简洁"}, {"brief.docx", testDocument(t, "中文文档内容"), "中文文档内容"}, {"brief.pdf", testPDF("PDF attachment content"), "PDF attachment content"}} {
		t.Run(test.name, func(t *testing.T) {
			text, _, err := ExtractDocument(context.Background(), test.name, test.data)
			if err != nil || !strings.Contains(text, test.want) {
				t.Fatalf("text=%q err=%v", text, err)
			}
		})
	}
	for _, test := range []struct {
		name string
		data []byte
	}{{"bad.doc", []byte("legacy Word")}, {"bad.docx", []byte("not a zip")}, {"bad.pdf", []byte("%PDF-invalid")}, {"bad.txt", []byte{0xff, 0}}, {"huge.txt", []byte(strings.Repeat("x", FileTextLimit+1))}, {"empty.txt", []byte("  ")}} {
		if _, _, err := ExtractDocument(context.Background(), test.name, test.data); err == nil {
			t.Fatal("invalid document accepted", test.name)
		}
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, _, err := ExtractDocument(ctx, "test.txt", []byte("text")); err == nil {
		t.Fatal("cancel ignored")
	}
}
