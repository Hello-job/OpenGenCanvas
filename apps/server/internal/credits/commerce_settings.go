package credits

import (
	"context"
	"errors"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"gorm.io/gorm"

	"opengencanvas.local/server/internal/scope"
)

type Product struct {
	StartsAt *time.Time `json:"startsAt,omitempty"`
	EndsAt   *time.Time `json:"endsAt,omitempty"`
	Stock    int64      `json:"stock,omitempty"`
	PerUser  int64      `json:"perUser,omitempty"`
	Period   string     `json:"period,omitempty"`

	ID           string `json:"id"`
	Name         string `json:"name"`
	AmountFen    int64  `json:"amountFen"`
	CreditsMinor int64  `json:"creditsMinor,string"`
	Enabled      bool   `json:"enabled"`
}

type CommercePolicy struct {
	Enabled      bool           `json:"enabled"`
	Products     []Product      `json:"products"`
	SignupMinor  int64          `json:"signupMinor,string"`
	CheckinMinor int64          `json:"checkinMinor,string"`
	Gateway      PaymentGateway `json:"gateway"`
}

type CommerceSettings struct {
	Version    int64          `json:"version" gorm:"primaryKey;autoIncrement:false"`
	ActorID    string         `json:"-"`
	Policy     CommercePolicy `json:"policy" gorm:"serializer:json"`
	Sealed     []byte         `json:"-"`
	Configured bool           `json:"configured" gorm:"-"`
}

type CommerceInput struct {
	Version int64          `json:"version"`
	Policy  CommercePolicy `json:"policy"`
	Secrets PaymentSecrets `json:"secrets"`
	Clear   bool           `json:"clear"`
}

type Storefront struct {
	ServerTime   time.Time `json:"serverTime"`
	Unavailable  string    `json:"unavailable,omitempty"`
	Channels     []string  `json:"channels"`
	Version      int64     `json:"version"`
	Products     []Product `json:"products"`
	CheckinMinor int64     `json:"checkinMinor,string"`
	CheckedIn    bool      `json:"checkedIn"`
}

func currentCommerce(tx *gorm.DB) (CommerceSettings, error) {
	var cfg CommerceSettings
	err := tx.Order("version DESC").Take(&cfg).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		err = nil
	}
	if cfg.Policy.Products == nil {
		cfg.Policy.Products = []Product{}
	}
	cfg.Configured = len(cfg.Sealed) > 0
	return cfg, err
}

func (s *Service) Commerce(ctx context.Context, actor string) (CommerceSettings, error) {
	var cfg CommerceSettings
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := admin(tx, actor); err != nil {
			return err
		}
		var err error
		cfg, err = currentCommerce(tx)
		return err
	})
	return cfg, err
}

func validPolicy(p CommercePolicy) bool {
	if p.SignupMinor < 0 || p.SignupMinor > MaxAmount || p.CheckinMinor < 0 || p.CheckinMinor > MaxAmount ||
		len(p.Products) > 100 {
		return false
	}
	seen := map[string]bool{}
	active := false
	for _, v := range p.Products {
		if !v.validLimits() || !validID(v.ID) || seen[v.ID] ||
			strings.TrimSpace(v.Name) == "" || utf8.RuneCountInString(v.Name) > 64 ||
			v.AmountFen < 1 || v.AmountFen > 100000000 || v.CreditsMinor <= 0 || v.CreditsMinor > MaxAmount {
			return false
		}
		active = active || v.Enabled
		seen[v.ID] = true
	}
	return !p.Enabled || active
}

func paymentKey(v int64) string { return "payment:" + strconv.FormatInt(v, 10) }

func (s *Service) secrets(cfg CommerceSettings) (PaymentSecrets, error) {
	var keys PaymentSecrets
	if len(cfg.Sealed) == 0 {
		return keys, nil
	}
	if s.Models == nil {
		return keys, ErrInvalid
	}
	err := s.Models.OpenExecution(paymentKey(cfg.Version), cfg.Sealed, &keys)
	return keys, err
}

func (s *Service) SaveCommerce(ctx context.Context, actor string, in CommerceInput) (CommerceSettings, error) {
	var next CommerceSettings
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := admin(tx, actor); err != nil {
			return err
		}
		if err := lock(tx, "commerce:settings"); err != nil {
			return err
		}
		prev, err := currentCommerce(tx)
		if err != nil {
			return err
		}
		if prev.Version != in.Version {
			return ErrConflict
		}
		if in.Policy.Gateway.Alipay.Sandbox {
			var name string
			if err := tx.Raw("SELECT current_database()").Scan(&name).Error; err != nil {
				return err
			}
			if name != "opengencanvas_recharge_test" && !strings.HasPrefix(name, "opengencanvas_auth_test_") {
				return ErrForbidden
			}
		}
		if !validPolicy(in.Policy) {
			return ErrInvalid
		}
		if err := s.preparePaymentSettings(prev, in, actor, &next); err != nil {
			return err
		}
		return tx.Create(&next).Error
	})
	return next, err
}

func (s *Service) Storefront(ctx context.Context, actor, wallet string) (Storefront, error) {
	out := Storefront{Channels: []string{}, Products: []Product{}}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := rechargeAccess(tx, actor, wallet); err != nil {
			return err
		}
		cfg, err := currentCommerce(tx)
		if err != nil {
			return err
		}
		out.Version = cfg.Version
		now, err := dbNow(tx)
		if err != nil {
			return err
		}
		out.ServerTime = now
		if err := out.listProducts(tx, actor, now, cfg); err != nil {
			return err
		}
		if wallet != scope.PersonalID(actor) {
			return nil
		}
		out.CheckinMinor = cfg.Policy.CheckinMinor
		out.CheckedIn, err = checkedIn(tx, actor, now)
		return err
	})
	return out, err
}

func (out *Storefront) listProducts(tx *gorm.DB, actor string, now time.Time, cfg CommerceSettings) error {
	for _, k := range []string{"wechat", "alipay"} {
		if cfg.Policy.Enabled && cfg.Policy.Gateway.merchant(k).Enabled {
			out.Channels = append(out.Channels, k)
		}
	}
	for _, p := range cfg.Policy.Products {
		if !cfg.Policy.Enabled {
			break
		}
		ok, err := p.available(tx, actor, now)
		if err != nil {
			return err
		}
		if ok {
			out.Products = append(out.Products, p)
		}
	}
	switch {
	case !cfg.Policy.Enabled:
		out.Unavailable = "disabled"
	case len(out.Channels) == 0:
		out.Unavailable = "no_channels"
	case len(cfg.Policy.Products) == 0:
		out.Unavailable = "no_products"
	case len(out.Products) == 0:
		out.Unavailable = "restricted"
	}
	return nil
}

func (s *Service) preparePaymentSettings(prev CommerceSettings, in CommerceInput, actor string,
	next *CommerceSettings,
) error {
	keys := in.Secrets
	if !in.Clear {
		old, e := s.secrets(prev)
		if e != nil {
			return e
		}
		if keys.Wechat == (MerchantKeys{}) && in.Policy.Gateway.Wechat != (Merchant{}) {
			keys.Wechat = old.Wechat
		}
		if keys.Alipay == (MerchantKeys{}) && in.Policy.Gateway.Alipay != (Merchant{}) {
			keys.Alipay = old.Alipay
		}
	}
	if in.Policy.Enabled && !in.Policy.Gateway.Wechat.Enabled && !in.Policy.Gateway.Alipay.Enabled {
		return ErrInvalid
	}
	*next = CommerceSettings{Version: prev.Version + 1, Policy: in.Policy, ActorID: actor}
	next.Configured = keys != (PaymentSecrets{})
	if next.Policy.Products == nil {
		next.Policy.Products = []Product{}
	}
	if next.Policy.Enabled || next.Configured {
		if s.Models == nil || !validGateway(next.Policy.Gateway, keys) {
			return ErrInvalid
		}
		sealed, err := s.Models.SealExecution(paymentKey(next.Version), keys)
		if err != nil {
			return err
		}
		next.Sealed = sealed
	} else if next.Policy.Gateway != (PaymentGateway{}) {
		return ErrInvalid
	}
	return nil
}
