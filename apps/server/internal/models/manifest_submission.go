package models

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"strings"
)

var (
	manifestQueryName  = regexp.MustCompile(`^[a-zA-Z][a-zA-Z0-9_-]{0,47}$`)
	manifestQueryValue = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}$`)
	manifestSegment    = regexp.MustCompile(`^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,63}$`)
	manifestBodyKey    = regexp.MustCompile(`^[a-zA-Z_][a-zA-Z0-9_.-]{0,63}$`)
)

func (m Manifest) validSubmit() bool {
	if m.SubmitMethod != "" && m.SubmitMethod != http.MethodPost && m.SubmitMethod != http.MethodPut {
		return false
	}
	if _, ok := manifestSubmitPath(m.SubmitPath, "", nil, false); !ok ||
		!validSubmitFields(m.SubmitQuery, false) || !validSubmitFields(m.SubmitHeaders, true) {
		return false
	}
	if m.SubmitBody == nil {
		return true
	}
	if len(m.SubmitBody) == 0 || m.SubmitEncoding != "" && m.SubmitEncoding != "json" {
		return false
	}
	budget := 128
	return validBodyTemplate(m.SubmitBody, 0, &budget)
}

func manifestSubmitPath(template, model string, fields map[string]any, render bool) (string, bool) {
	if template == "" || template[0] != '/' || len(template) > 700 {
		return "", false
	}
	parts := strings.Split(template[1:], "/")
	if len(parts) > 10 {
		return "", false
	}
	for i, part := range parts {
		if isWirePlaceholder(part) {
			part = "placeholder"
			if render {
				part = wirePlaceholderValue(parts[i], model, fields)
			}
		}
		if !manifestSegment.MatchString(part) {
			return "", false
		}
		parts[i] = part
	}
	return "/" + strings.Join(parts, "/"), true
}

func validSubmitFields(fields map[string]string, headers bool) bool {
	if len(fields) > 8 {
		return false
	}
	seen := make(map[string]bool, len(fields))
	for key, value := range fields {
		name := strings.ToLower(key)
		if !manifestQueryName.MatchString(key) || credentialLikeName(name) ||
			!manifestQueryValue.MatchString(value) && !isWirePlaceholder(value) {
			return false
		}
		if headers &&
			(!strings.HasPrefix(name, "x-") || reservedHeader(name) || seen[name] || !isWirePlaceholder(value)) {
			return false
		}
		seen[name] = true
	}
	return true
}

func credentialLikeName(name string) bool {
	reservedNames := []string{"key", "secret", "token", "signature", "password", "auth", "credential", "cookie"}
	for _, reserved := range reservedNames {
		if strings.Contains(name, reserved) {
			return true
		}
	}
	return false
}

func isWirePlaceholder(value string) bool {
	if value == "{model}" {
		return true
	}
	return strings.HasPrefix(value, "{fields.") && strings.HasSuffix(value, "}") &&
		mediaIdentifier.MatchString(value[len("{fields."):len(value)-1])
}

func fieldReference(value string) string {
	if strings.HasPrefix(value, "{fields.") && isWirePlaceholder(value) {
		return value[len("{fields.") : len(value)-1]
	}
	return ""
}

func (m Manifest) validSubmitReferences(targets map[string]bool) bool {
	for _, part := range strings.Split(m.SubmitPath, "/") {
		if key := fieldReference(part); key != "" && !targets[key] {
			return false
		}
	}
	for _, fields := range []map[string]string{m.SubmitQuery, m.SubmitHeaders} {
		for _, value := range fields {
			if key := fieldReference(value); key != "" && !targets[key] {
				return false
			}
		}
	}
	for _, key := range []string{m.ModelField, m.PromptField, m.ImagesField, m.VideosField, m.AudioField} {
		targets[key] = key != ""
	}
	return validBodyReferences(m.SubmitBody, targets)
}

func validBodyReferences(value any, targets map[string]bool) bool {
	switch node := value.(type) {
	case string:
		key := fieldReference(node)
		return key == "" || targets[key]
	case []any:
		for _, item := range node {
			if !validBodyReferences(item, targets) {
				return false
			}
		}
	case map[string]any:
		for _, item := range node {
			if !validBodyReferences(item, targets) {
				return false
			}
		}
	}
	return true
}

func wirePlaceholderValue(value, model string, fields map[string]any) string {
	if value == "{model}" {
		return model
	}
	key := fieldReference(value)
	switch val := fields[key].(type) {
	case bool, string, float64, int, int64, json.Number:
		return fmt.Sprint(val)
	default:
		return ""
	}
}

func renderSubmitFields(values map[string]string, model string, fields map[string]any) (map[string]string, bool) {
	out := make(map[string]string, len(values))
	for key, value := range values {
		if isWirePlaceholder(value) {
			value = wirePlaceholderValue(value, model, fields)
		}
		if !manifestQueryValue.MatchString(value) {
			return nil, false
		}
		out[key] = value
	}
	return out, true
}

func (m Manifest) SubmissionEndpoint(model string, fields map[string]any) (string, string, bool) {
	if !m.validSubmit() {
		return "", "", false
	}
	parameters := m.submissionTransportFields(fields)
	path, ok := manifestSubmitPath(m.SubmitPath, model, parameters, true)
	query, queryOK := renderSubmitFields(m.SubmitQuery, model, parameters)
	if !ok || !queryOK {
		return "", "", false
	}
	method := m.SubmitMethod
	if method == "" {
		method = http.MethodPost
	}
	if len(query) == 0 {
		return method, path, true
	}
	q := url.Values{}
	for key, value := range query {
		q.Set(key, value)
	}
	return method, path + "?" + q.Encode(), true
}

func (m Manifest) SubmissionHeaders(model string, fields map[string]any) (map[string]string, bool) {
	if !validSubmitFields(m.SubmitHeaders, true) {
		return nil, false
	}
	values, ok := renderSubmitFields(m.SubmitHeaders, model, m.submissionTransportFields(fields))
	out := make(map[string]string, len(values))
	for key, value := range values {
		out[http.CanonicalHeaderKey(key)] = value
	}
	return out, ok
}

func (m Manifest) submissionTransportFields(fields map[string]any) map[string]any {
	params := make(map[string]any, len(fields))
	for key, value := range fields {
		if key != m.ModelField && key != m.PromptField && key != m.ImagesField &&
			key != m.VideosField && key != m.AudioField {
			params[key] = value
		}
	}
	return params
}

func validBodyTemplate(value any, depth int, budget *int) bool {
	*budget -= 1
	if *budget < 0 || depth > 8 {
		return false
	}
	switch node := value.(type) {
	case nil, bool, float64, int, int64, json.Number:
		return true
	case string:
		return len(node) <= 2048 && (!strings.HasPrefix(node, "{") || bodyPlaceholder(node))
	case []any:
		for _, item := range node {
			if !validBodyTemplate(item, depth+1, budget) {
				return false
			}
		}
		return true
	case map[string]any:
		for key, item := range node {
			if !validBodyKey(key) || !validBodyTemplate(item, depth+1, budget) {
				return false
			}
		}
		return true
	default:
		return false
	}
}

func validBodyKey(key string) bool {
	if !manifestBodyKey.MatchString(key) {
		return false
	}
	switch manifestKeySeparators.Replace(strings.ToLower(key)) {
	case "authorization", "apikey", "secretkey", "accesstoken", "bearertoken", "password", "cookie", "signature":
		return false
	default:
		return true
	}
}

var manifestKeySeparators = strings.NewReplacer("_", "", "-", "", ".", "")

func bodyPlaceholder(value string) bool {
	return isWirePlaceholder(value) || value == "{prompt}" || value == "{images}" ||
		value == "{videos}" || value == "{audio}"
}

func (m Manifest) SubmissionBody(fields map[string]any) map[string]any {
	if m.SubmitBody == nil {
		return fields
	}
	aliases := map[string]string{
		"{model}": m.ModelField, "{prompt}": m.PromptField, "{images}": m.ImagesField,
		"{videos}": m.VideosField, "{audio}": m.AudioField,
	}
	return renderBodyTemplate(m.SubmitBody, fields, aliases).(map[string]any)
}

func renderBodyTemplate(template any, fields map[string]any, aliases map[string]string) any {
	switch node := template.(type) {
	case string:
		if key := aliases[node]; key != "" {
			return fields[key]
		}
		if _, exists := aliases[node]; exists {
			return nil
		}
		if key := fieldReference(node); key != "" {
			return fields[key]
		}
	case []any:
		out := make([]any, len(node))
		for i, item := range node {
			out[i] = renderBodyTemplate(item, fields, aliases)
		}
		return out
	case map[string]any:
		out := make(map[string]any, len(node))
		for key, item := range node {
			out[key] = renderBodyTemplate(item, fields, aliases)
		}
		return out
	}
	return template
}
