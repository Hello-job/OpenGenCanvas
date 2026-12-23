package auth

import (
	"context"
	"crypto/tls"
	"fmt"
	mail "github.com/wneessen/go-mail"
	"time"
)

type SMTPConfig struct {
	Host                           string
	Port                           int
	Username, Password, From, Mode string
}
type SMTPMailer struct {
	config    SMTPConfig
	tlsConfig *tls.Config
}

func NewSMTPMailer(c SMTPConfig) *SMTPMailer { return &SMTPMailer{config: c} }
func (m *SMTPMailer) SendReset(ctx context.Context, to, url string) error {
	c := m.config
	opts := []mail.Option{mail.WithPort(c.Port), mail.WithTimeout(10 * time.Second), mail.WithTLSPolicy(mail.TLSMandatory)}
	if m.tlsConfig != nil {
		opts = append(opts, mail.WithTLSConfig(m.tlsConfig))
	}
	if c.Mode == "tls" {
		opts = append(opts, mail.WithSSL())
	}
	if c.Username != "" {
		opts = append(opts, mail.WithSMTPAuth(mail.SMTPAuthAutoDiscover), mail.WithUsername(c.Username), mail.WithPassword(c.Password))
	}
	client, err := mail.NewClient(c.Host, opts...)
	if err != nil {
		return err
	}
	msg := mail.NewMsg()
	if err = msg.From(c.From); err != nil {
		return err
	}
	if err = msg.To(to); err != nil {
		return err
	}
	msg.Subject("OpenGenCanvas · 设置密码")
	msg.SetBodyString(mail.TypeTextPlain, fmt.Sprintf("请在一小时内打开链接设置密码：\n\n%s\n\n如果不是你发起的请求，请忽略此邮件。", url))
	return client.DialAndSendWithContext(ctx, msg)
}
