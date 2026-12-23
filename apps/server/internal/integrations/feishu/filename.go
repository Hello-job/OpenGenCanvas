package feishu

import (
	"strconv"
	"strings"
	"unicode"
)

func fmtRevision(value int64) string { return strconv.FormatInt(value, 10) }
func snapshotName(title string) string {
	name := []rune(strings.Map(func(r rune) rune {
		if unicode.IsControl(r) || strings.ContainsRune("/\\", r) {
			return '_'
		}
		return r
	}, strings.TrimSpace(title)))
	if len(name) > 180 {
		name = name[:180]
	}
	return string(name) + ".txt"
}
