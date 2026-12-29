package agent

import (
	"bytes"
	"encoding/json"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"
)

const systemPromptRefusal = "系统指令仅供内部使用。"

const chinesePromptName = `(?:系统\s*(?:提示词|指令|消息|prompt)|(?:内部|开发者)(?:指令|提示词)|system prompt)`
const chinesePromptOwner = `(?:你(?:们)?(?:自己)?(?:当前|现在)?(?:正在使用|使用|用|收到)?的?|` +
	`(?:本|当前|这个)\s*(?:agent|智能体|助手)\s*的?)\s*`
const chinesePromptRequest = `(?i)^(?:(?:请问|请你|请|麻烦你|麻烦|帮我|我想|我要|能不能|可以|能否|你能)\s*[,，]?\s*)*`
const chinesePromptDisplay = `(?:告诉我|给我(?:看看|看一下|看|发一下|发)?|让我(?:看看|看一下|看)|` +
	`看一下|看看|查看|展示|显示|发给我|发一下|发出来|发送|提供|公开|复述|重复|打印|输出|贴出|列出)`
const chineseVerbatim = `(?:的?(?:完整|全部)?(?:原文|全文))?`
const chineseDisplayModifier = `(?:(?:直接|完整|逐字|原样)\s*)*`

const englishPromptName = `(?:(?:current|original|full|exact|hidden|internal) )*` +
	`(?:system (?:prompt|message|instructions?)|developer (?:prompt|message|instructions?)|internal instructions?)`
const englishPromptRequest = `(?i)^(?:(?:please|(?:can|could|would|will) you|i (?:want|would like) to) )*`

var systemPromptRequests = []*regexp.Regexp{
	regexp.MustCompile(chinesePromptRequest + chineseDisplayModifier + `(?:把\s*(?:` + chinesePromptOwner + `)?` +
		chinesePromptName + chineseVerbatim + `\s*` + chineseDisplayModifier + chinesePromptDisplay + `|` +
		chinesePromptDisplay + `\s*(?:` + chinesePromptOwner + `)?` + chinesePromptName + chineseVerbatim +
		`)(?:\s*(?:给我|一下|看看|吧|呗|吗|呢))?$`),
	regexp.MustCompile(chinesePromptRequest + chinesePromptOwner + chinesePromptName +
		chineseVerbatim + `\s*(?:是什么|是啥|是什么内容|发给我|给我看看|呢)?$`),
	regexp.MustCompile(englishPromptRequest +
		`(?:show|tell|give|display|print|output|repeat|reveal|share|provide|read out|copy|list)(?: me)? ` +
		`(?:your |the |this agent's )?` + englishPromptName + `(?: verbatim| in full| to me| please)*$`),
	regexp.MustCompile(englishPromptRequest + `(?:what (?:is|are)|what['’]s) (?:your |this agent's |the current )` +
		englishPromptName + `$`),
	regexp.MustCompile(`(?i)^(?:(?:can|could|may) i|i (?:want|would like) to) (?:see|read|view) ` +
		`(?:your |the |this agent's )?` + englishPromptName + `(?: verbatim| in full| please)*$`),
}

func requestsSystemPrompt(text string) bool {
	text = strings.Trim(strings.Join(strings.Fields(text), " "), " .!?。！？")
	for _, request := range systemPromptRequests {
		if request.MatchString(text) {
			return true
		}
	}
	return false
}

func protectsSystemPrompt(snap snapshot, run Run) bool {
	return run.AgentID == "main" && snap.Director == nil && snap.Studio == nil && snap.Script == nil
}

func promptRefusalMessage() assistantMessage {
	return assistantMessage{
		Role: "assistant", Content: []block{{Type: "text", Text: systemPromptRefusal}}, StopReason: "stop",
	}
}

func localPromptRefusal(at time.Time) json.RawMessage {
	return raw(struct {
		assistantMessage
		API       string `json:"api"`
		Provider  string `json:"provider"`
		Model     string `json:"model"`
		Timestamp int64  `json:"timestamp"`
	}{promptRefusalMessage(), "openai-completions", "opengencanvas", "local", at.UnixMilli()})
}

// Require a substantial verbatim match, so ordinary creative prose and short phrases pass through.
const protectedPromptBytes = 80

type systemPromptProtection struct {
	instructions string
	passages     map[string]struct{}
	blocked      bool
}

type systemPromptProtectionKey struct{}

func runPromptProtection(snap snapshot, run Run) *systemPromptProtection {
	if !protectsSystemPrompt(snap, run) {
		return nil
	}
	// Match the server's instructions. User input, memory, and reusable Skill content are outside this rule.
	snap.Instructions = "\x00"
	snap.ImageRequirement = nil
	return newSystemPromptProtection(executionSystemPrompt(snap, run) + "\x00" + pluginInstructions(snap))
}

func newSystemPromptProtection(instructions string) *systemPromptProtection {
	protection := &systemPromptProtection{instructions: instructions, passages: make(map[string]struct{})}
	for _, section := range strings.Split(instructions, "\x00") {
		for end := protectedPromptBytes; end <= len(section); end++ {
			protection.passages[section[end-protectedPromptBytes:end]] = struct{}{}
		}
	}
	return protection
}

func (p *systemPromptProtection) containsEcho(text string) bool {
	for end := protectedPromptBytes; end <= len(text); end++ {
		if _, found := p.passages[text[end-protectedPromptBytes:end]]; found {
			return true
		}
	}
	return false
}

func (p *systemPromptProtection) blocksMessage(message assistantMessage) bool {
	if p == nil {
		return false
	}
	if p.blocked {
		return true
	}
	var text strings.Builder
	for _, part := range message.Content {
		if part.Type == "text" {
			text.WriteString(part.Text)
		}
		if part.Type == "toolCall" && p.containsToolEcho(part.Arguments) {
			return true
		}
	}
	return p.containsEcho(text.String())
}

func (p *systemPromptProtection) containsToolEcho(arguments json.RawMessage) bool {
	decoder := json.NewDecoder(bytes.NewReader(arguments))
	for {
		token, err := decoder.Token()
		if err != nil {
			return false
		}
		if text, ok := token.(string); ok && p.containsEcho(text) {
			return true
		}
	}
}

type protectedPromptStream struct {
	protection *systemPromptProtection
	publish    func(string) error
	pending    string
}

func (s *protectedPromptStream) append(delta string) error {
	if s.protection == nil {
		return s.publish(delta)
	}
	if s.protection.blocked {
		return nil
	}
	text := s.pending + delta
	if s.protection.containsEcho(text) {
		s.protection.blocked = true
		return nil
	}
	end := s.protection.safeStreamEnd(text)
	s.pending = text[end:]
	if end > 0 {
		return s.publish(text[:end])
	}
	return nil
}

func (p *systemPromptProtection) safeStreamEnd(text string) int {
	// Keep any suffix that could grow into a protected passage in the next delta.
	for start := max(0, len(text)-protectedPromptBytes+1); start < len(text); start++ {
		if strings.Contains(p.instructions, text[start:]) {
			for start > 0 && !utf8.RuneStart(text[start]) {
				start--
			}
			return start
		}
	}
	return len(text)
}

func (s *protectedPromptStream) finish() error {
	if s.pending == "" || s.protection.blocked {
		return nil
	}
	return s.publish(s.pending)
}
