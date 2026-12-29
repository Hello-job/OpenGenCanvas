package main

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"

	"opengencanvas.local/server/internal/agent"
	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/credits"
	"opengencanvas.local/server/internal/database"
	creditsapi "opengencanvas.local/server/internal/httpapi/credits"
	"opengencanvas.local/server/internal/newapi"
	"opengencanvas.local/server/internal/storefront"
)

func gatewayClient() (*newapi.Client, error) {
	return newapi.New(os.Getenv("NEW_API_BASE_URL"), os.Getenv("NEW_API_TOKEN"))
}

func listGatewayModels() error {
	gateway, err := gatewayClient()
	if err != nil {
		return err
	}
	if gateway == nil {
		return errors.New("New API service is not configured")
	}
	rows, err := gateway.Models(context.Background())
	if err != nil {
		return err
	}
	return json.NewEncoder(os.Stdout).Encode(rows)
}

func configureChannels(agents *agent.Service) error {
	gateway, err := newapi.Deployment(os.Getenv("NEW_API_BASE_URL"))
	if err != nil {
		return err
	}
	agents.Models.Deployment = gateway
	agents.Gateway = gateway
	agents.Media.Gateway = gateway
	agents.Media.Upstream.Deployment = gateway
	return nil
}

func registerCheckout(router *gin.Engine, accounts *auth.Service) error {
	var checkout *credits.TestCheckout
	if os.Getenv("OPENGENCANVAS_TEST_RECHARGE") == "true" {
		var err error
		checkout, err = credits.NewTestCheckout(accounts.DB)
		if err != nil {
			return err
		}
	}

	creditsapi.RegisterCheckout(router, accounts, checkout)
	return nil
}

func refreshChannelReceipts(ctx context.Context, agents *agent.Service, failed func(string)) {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for {
		if err := agents.RefreshProviderLogs(ctx); err != nil && ctx.Err() == nil {
			failed("provider_receipts")
		}
		if err := agents.RefreshGatewayReceipts(ctx); err != nil && ctx.Err() == nil {
			failed("gateway_receipts")
		}
		if err := agents.Media.RefreshGatewayImageReceipts(ctx); err != nil && ctx.Err() == nil {
			failed("media_receipts")
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

// Explicit, one-shot import for the original sandbox fixture and pre-channel installations.
func importLegacyGateway(ctx context.Context, db *database.DB, key string) error {
	gateway, err := gatewayClient()
	if err != nil {
		return err
	}
	if gateway == nil {
		return errors.New("legacy gateway is not configured")
	}
	chat, err := legacyReserve("NEW_API_CHAT_RESERVE_MINOR")
	if err != nil {
		return err
	}
	image, err := legacyReserve("NEW_API_IMAGE_RESERVE_MINOR")
	if err != nil {
		return err
	}
	directory, err := storefront.New(db.ORM, key)
	if err != nil {
		return err
	}
	if err = directory.BootstrapChannel(ctx, gateway, os.Getenv("NEW_API_TOKEN")); err != nil {
		return err
	}
	if chat == 0 && image == 0 {
		return nil
	}
	service := credits.Service{DB: db.ORM, Models: directory}
	return service.SyncGateway(ctx, gateway, chat, image)
}

func legacyReserve(key string) (int64, error) {
	raw := os.Getenv(key)
	if raw == "" {
		return 0, nil
	}
	amount, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || amount <= 0 || amount > credits.MaxAmount/1000 {
		return 0, errors.New("invalid legacy reserve: " + key)
	}
	// The legacy environment keys are denominated in thousandths.
	return amount * 1000, nil
}
