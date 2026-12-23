package auth

import (
	"bufio"
	"context"
	"crypto/tls"
	"crypto/x509"
	"fmt"
	"net"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestSMTPTransport(t *testing.T) {
	for _, encrypted := range []bool{true, false} {
		t.Run(fmt.Sprintf("tls=%v", encrypted), func(t *testing.T) {
			certServer := httptest.NewTLSServer(nil)
			cert := certServer.TLS.Certificates[0]
			pool := x509.NewCertPool()
			pool.AddCert(certServer.Certificate())
			certServer.Close()
			var listener net.Listener
			var err error
			if encrypted {
				listener, err = tls.Listen("tcp", "127.0.0.1:0", &tls.Config{Certificates: []tls.Certificate{cert}, MinVersion: tls.VersionTLS12})
			} else {
				listener, err = net.Listen("tcp", "127.0.0.1:0")
			}
			if err != nil {
				t.Fatal(err)
			}
			defer listener.Close()
			delivered := make(chan string, 1)
			go func() {
				conn, err := listener.Accept()
				if err != nil {
					delivered <- ""
					return
				}
				defer conn.Close()
				_ = conn.SetDeadline(time.Now().Add(5 * time.Second))
				fmt.Fprint(conn, "220 localhost ESMTP\r\n")
				scan := bufio.NewScanner(conn)
				body := ""
				for scan.Scan() {
					line := scan.Text()
					switch {
					case strings.HasPrefix(line, "EHLO"), strings.HasPrefix(line, "HELO"):
						fmt.Fprint(conn, "250 localhost\r\n")
					case strings.HasPrefix(line, "MAIL FROM:"), strings.HasPrefix(line, "RCPT TO:"):
						fmt.Fprint(conn, "250 OK\r\n")
					case line == "DATA":
						fmt.Fprint(conn, "354 End with dot\r\n")
						for scan.Scan() {
							if scan.Text() == "." {
								break
							}
							body += scan.Text() + "\n"
						}
						fmt.Fprint(conn, "250 Accepted\r\n")
					case line == "QUIT":
						fmt.Fprint(conn, "221 Bye\r\n")
						delivered <- body
						return
					default:
						fmt.Fprint(conn, "250 OK\r\n")
					}
				}
				delivered <- body
			}()
			host, portRaw, _ := net.SplitHostPort(listener.Addr().String())
			port, _ := strconv.Atoi(portRaw)
			cfg := SMTPConfig{Host: host, Port: port, From: "mailer@example.com", Mode: "starttls"}
			if encrypted {
				cfg.Mode = "tls"
			}
			mailer := NewSMTPMailer(cfg)
			mailer.tlsConfig = &tls.Config{RootCAs: pool, ServerName: "example.com", MinVersion: tls.VersionTLS12}
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			err = mailer.SendReset(ctx, "user@example.com", "https://example.com/reset-password#token=test-token")
			if encrypted && err != nil {
				t.Fatal(err)
			}
			if !encrypted && err == nil {
				t.Fatal("plaintext fallback accepted")
			}
			body := <-delivered
			if encrypted && (!strings.Contains(body, "user@example.com") || !strings.Contains(body, "test-token")) {
				t.Fatal("SMTP message missing expected recipient/link")
			}
			if !encrypted && body != "" {
				t.Fatal("sent message without TLS")
			}
		})
	}
}
