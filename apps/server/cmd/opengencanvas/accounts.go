package main

import (
	"fmt"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/config"
	"opengencanvas.local/server/internal/database"
)

func newAccounts(cfg config.Config, db *database.DB) (*auth.Service, error) {
	var mailer auth.Mailer
	if cfg.SMTP.Host != "" {
		mailer = auth.NewSMTPMailer(cfg.SMTP)
	}
	accounts := auth.New(db.ORM, cfg.PublicURL, mailer)
	accounts.AdminPublicURL = cfg.AdminPublicURL
	if err := accounts.ConfigureGoogle(cfg.GoogleClientID); err != nil {
		return nil, fmt.Errorf("initialize Google sign-in failed")
	}
	return accounts, nil
}
