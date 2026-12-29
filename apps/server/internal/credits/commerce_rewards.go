package credits

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"strings"
	"time"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"

	"opengencanvas.local/server/internal/scope"
)

var chinaDay = time.FixedZone("CST", 8*60*60)

func postCommerce(tx *gorm.DB, actor, wallet, request, kind, label string, available, reserved int64) (Operation,
	error) {
	if err := lock(tx, wallet); err != nil {
		return Operation{}, err
	}
	st, err := state(tx, wallet)
	if err != nil {
		return Operation{}, err
	}
	a, err := account(tx, wallet, "")
	if err != nil {
		return Operation{}, err
	}
	hash := digest([]any{wallet, kind, available, reserved})
	return operation(tx, &st, actor, request, hash, kind, label, Entry{AccountID: a.ID, AvailableDelta: available,
		ReservedDelta: reserved})
}

// GrantSignup is invoked only inside the transaction creating a new account.
func GrantSignup(tx *gorm.DB, actor string) error {
	cfg, err := currentCommerce(tx)
	if err != nil || cfg.Policy.SignupMinor == 0 {
		return err
	}
	_, err = postCommerce(tx, actor, scope.PersonalID(actor), "reward:signup", "signup", "注册赠送",
		cfg.Policy.SignupMinor, 0)
	return err
}

func checkinRequest(now time.Time) string {
	return "reward:checkin:" + now.In(chinaDay).Format("2006-01-02")
}

func checkedIn(tx *gorm.DB, actor string, now time.Time) (bool, error) {
	var count int64
	err := tx.Model(&Operation{}).Where("actor_id=? AND request_id=? AND kind='checkin'", actor,
		checkinRequest(now)).Count(&count).Error
	return count > 0, err
}

func (s *Service) Checkin(ctx context.Context, actor string) error {
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		wallet := scope.PersonalID(actor)
		if err := rechargeAccess(tx, actor, wallet); err != nil {
			return err
		}
		if err := lock(tx, wallet); err != nil {
			return err
		}
		now, err := dbNow(tx)
		if err != nil {
			return err
		}
		if done, err := checkedIn(tx, actor, now); err != nil || done {
			return err
		}
		cfg, err := currentCommerce(tx)
		if err != nil {
			return err
		}
		if cfg.Policy.CheckinMinor == 0 {
			return ErrForbidden
		}
		_, err = postCommerce(tx, actor, wallet, checkinRequest(now), "checkin", "每日签到", cfg.Policy.CheckinMinor, 0)
		return err
	})
}

type CommerceCode struct {
	RedeemedBy *string    `json:"redeemedBy,omitempty" gorm:"->;-:migration"`
	RedeemedAt *time.Time `json:"redeemedAt,omitempty" gorm:"->;-:migration"`

	ID           string     `json:"id"`
	BatchID      string     `json:"batchId"`
	ActorID      string     `json:"-"`
	Hash         string     `json:"-"`
	Suffix       string     `json:"suffix"`
	CreditsMinor int64      `json:"creditsMinor,string"`
	CreatedAt    time.Time  `json:"createdAt"`
	ExpiresAt    *time.Time `json:"expiresAt,omitempty"`
	DisabledBy   *string    `json:"disabledBy,omitempty"`
	OperationID  *string    `json:"operationId,omitempty"`
}

type CodeIssue struct {
	CreditsMinor int64      `json:"creditsMinor,string"`
	Count        int        `json:"count"`
	ExpiresAt    *time.Time `json:"expiresAt,omitempty"`
}

func (s *Service) IssueCodes(ctx context.Context, actor string, in CodeIssue) ([]string, error) {
	if in.CreditsMinor <= 0 || in.CreditsMinor > MaxAmount || in.Count < 1 || in.Count > 200 {
		return nil, ErrInvalid
	}
	var codes []string
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := admin(tx, actor); err != nil {
			return err
		}
		now, err := dbNow(tx)
		if err != nil {
			return err
		}
		if in.ExpiresAt != nil && !in.ExpiresAt.After(now) {
			return ErrInvalid
		}
		batch := newID()
		rows := make([]CommerceCode, 0, in.Count)
		for range in.Count {
			var buf [16]byte
			if _, err := rand.Read(buf[:]); err != nil {
				return err
			}
			code := hex.EncodeToString(buf[:])
			rows = append(rows, CommerceCode{ID: newID(), BatchID: batch, ActorID: actor, Hash: digest(code),
				Suffix: code[26:], CreditsMinor: in.CreditsMinor, ExpiresAt: in.ExpiresAt})
			codes = append(codes, code)
		}
		return tx.Create(&rows).Error
	})
	if err != nil {
		return nil, err
	}
	return codes, nil
}

func (s *Service) Codes(ctx context.Context, actor string, offset int, batch, status string) ([]CommerceCode, error) {
	rows := []CommerceCode{}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := admin(tx, actor); err != nil {
			return err
		}
		q := tx.Model(&CommerceCode{}).
			Select("commerce_codes.*,op.actor_id AS redeemed_by,op.created_at AS redeemed_at").
			Joins("LEFT JOIN credit_operations op ON op.id=commerce_codes.operation_id")
		if batch != "" {
			if !validID(batch) {
				return ErrInvalid
			}
			q = q.Where("batch_id=?", batch)
		}
		switch status {
		case "":
		case "used":
			q = q.Where("operation_id IS NOT NULL")
		case "disabled":
			q = q.Where("disabled_by IS NOT NULL")
		case "expired":
			q = q.Where("operation_id IS NULL AND disabled_by IS NULL AND expires_at<=now()")
		case "available":
			q = q.Where("operation_id IS NULL AND disabled_by IS NULL AND (expires_at IS NULL OR expires_at>now())")
		default:
			return ErrInvalid
		}
		return q.Order("commerce_codes.created_at DESC,commerce_codes.id").Offset(offset).Limit(20).Find(&rows).Error
	})
	return rows, err
}

func (s *Service) DisableCode(ctx context.Context, actor, id string) error {
	if !validID(id) {
		return ErrInvalid
	}
	return s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := admin(tx, actor); err != nil {
			return err
		}
		result := tx.Model(&CommerceCode{}).Where("id=? AND disabled_by IS NULL AND operation_id IS NULL", id).
			Update("disabled_by", actor)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return ErrConflict
		}
		return nil
	})
}

type RedemptionReceipt struct {
	CreditsMinor int64 `json:"creditsMinor,string"`
	Available    int64 `json:"available,string"`
	Replayed     bool  `json:"replayed"`
}

func (s *Service) Redeem(ctx context.Context, actor, wallet, raw string) (RedemptionReceipt, error) {
	var receipt RedemptionReceipt
	code := strings.ToLower(strings.TrimSpace(raw))
	if len(code) != 32 {
		return receipt, ErrInvalid
	}
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := rechargeAccess(tx, actor, wallet); err != nil {
			return err
		}
		var row CommerceCode
		err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&row, "hash=?", digest(code)).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return ErrInvalid
		}
		if err != nil {
			return err
		}
		receipt.CreditsMinor = row.CreditsMinor
		balance := func() error {
			var account Account
			err := tx.Where("scope_id=? AND member_id=''", wallet).Take(&account).Error
			receipt.Available = account.Available
			return err
		}
		if row.OperationID != nil {
			if err := verifyRedemption(tx, *row.OperationID, actor, wallet); err != nil {
				return err
			}
			receipt.Replayed = true
			return balance()
		}
		now, err := dbNow(tx)
		if err != nil {
			return err
		}
		if row.DisabledBy != nil || (row.ExpiresAt != nil && !row.ExpiresAt.After(now)) {
			return ErrInvalid
		}
		op, err := postCommerce(tx, actor, wallet, "redeem:"+row.ID, "redeem", "兑换码", row.CreditsMinor, 0)
		if err != nil {
			return err
		}
		if err := tx.Model(&row).Update("operation_id", op.ID).Error; err != nil {
			return err
		}
		return balance()
	})
	if err != nil {
		return RedemptionReceipt{}, err
	}
	return receipt, nil
}

func verifyRedemption(tx *gorm.DB, id, actor, wallet string) error {
	var count int64
	if err := tx.Model(&Operation{}).Where("id=? AND actor_id=? AND scope_id=?", id, actor, wallet).
		Count(&count).Error; err != nil {
		return err
	}
	if count != 1 {
		return ErrInvalid
	}
	return nil
}
