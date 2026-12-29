package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"strings"

	"golang.org/x/term"
	"opengencanvas.local/server/internal/auth"
)

func adminCommand(ctx context.Context, s *auth.Service, args []string) error {
	if len(args) < 1 || (args[0] != "init" && args[0] != "recover") {
		return errors.New("usage: opengencanvas admin [init|recover] --email user@example.com " +
			"[--password-file /run/secrets/admin_password]")
	}
	flags := flag.NewFlagSet("admin "+args[0], flag.ContinueOnError)
	email := flags.String("email", "", "administrator email")
	passwordFile := flags.String("password-file", "", "read password from a private secret file (never pass passwords as arguments)")
	if err := flags.Parse(args[1:]); err != nil {
		return err
	}
	if flags.NArg() != 0 || *email == "" {
		return errors.New("--email is required")
	}
	var password string
	if *passwordFile != "" {
		f, err := os.Open(*passwordFile)
		if err != nil {
			return errors.New("cannot open password file")
		}
		defer f.Close()
		info, err := f.Stat()
		if err != nil || !info.Mode().IsRegular() || info.Size() > 1024 || info.Mode().Perm()&0077 != 0 {
			return errors.New("password file must be a private regular file (0600 or 0400), at most 1024 bytes")
		}
		b, err := io.ReadAll(io.LimitReader(f, 1025))
		if err != nil || len(b) > 1024 {
			return errors.New("cannot read password file")
		}
		password = strings.TrimSuffix(strings.TrimSuffix(string(b), "\n"), "\r")
	} else {
		fd := int(os.Stdin.Fd())
		if !term.IsTerminal(fd) {
			return errors.New("use an interactive terminal or --password-file")
		}
		fmt.Fprint(os.Stderr, "密码（12–128 字符）：")
		b, err := term.ReadPassword(fd)
		fmt.Fprintln(os.Stderr)
		if err != nil {
			return err
		}
		fmt.Fprint(os.Stderr, "再次输入密码：")
		confirm, err := term.ReadPassword(fd)
		fmt.Fprintln(os.Stderr)
		if err != nil {
			return err
		}
		if string(b) != string(confirm) {
			return errors.New("passwords do not match")
		}
		password = string(b)
	}
	var err error
	if args[0] == "init" {
		err = s.InitAdmin(ctx, *email, password)
	} else {
		err = s.RecoverAdmin(ctx, *email, password)
	}
	if err != nil {
		return err
	}
	fmt.Println("管理员账户已更新。")
	return nil
}
