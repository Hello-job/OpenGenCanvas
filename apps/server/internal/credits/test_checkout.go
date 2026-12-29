package credits

import (
	"context"
	"errors"
	"strings"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
	"opengencanvas.local/server/internal/scope"
)

const TestRechargeMinor int64 = 100 * Scale
const TestRechargeFen int64 = 100

type TestCheckout struct {
	db *gorm.DB
}

// The database name is verified from the live connection before enabling simulated payments.
func NewTestCheckout(db *gorm.DB) (*TestCheckout, error) {
	var name string
	if err := db.Raw("SELECT current_database()").Scan(&name).Error; err != nil {
		return nil, err
	}
	if name != "opengencanvas_recharge_test" && !strings.HasPrefix(name, "opengencanvas_auth_test_") {
		return nil, errors.New("test checkout requires an isolated recharge test database")
	}
	return &TestCheckout{db: db}, nil
}

type RechargeOrder struct {
	ID           string  `json:"id" gorm:"primaryKey"`
	RequestID    string  `json:"requestId"`
	ActorID      string  `json:"-"`
	ScopeID      string  `json:"scopeId"`
	PaymentMode  string  `json:"paymentMode"`
	AmountFen    int64   `json:"amountFen"`
	CreditsMinor int64   `json:"creditsMinor,string"`
	Status       string  `json:"status"`
	OperationID  *string `json:"operationId,omitempty"`
}

func (RechargeOrder) TableName() string { return "credit_recharge_orders" }

func rechargeAccess(tx *gorm.DB, actor, wallet string) error {
	p, err := scope.Resolve(tx, actor, wallet, scope.Write)
	if err != nil {
		return err
	}
	if p.Kind == "team" && !p.Permissions.ManageMembers {
		return ErrForbidden
	}
	return nil
}

func (s *TestCheckout) Create(ctx context.Context, actor, wallet, request string) (RechargeOrder, error) {
	var order RechargeOrder
	if !validID(request) {
		return order, ErrInvalid
	}
	err := s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := rechargeAccess(tx, actor, wallet); err != nil {
			return err
		}
		order = RechargeOrder{ID: newID(), RequestID: request, ActorID: actor, ScopeID: wallet,
			PaymentMode: "test", AmountFen: TestRechargeFen, CreditsMinor: TestRechargeMinor, Status: "pending"}
		res := tx.Clauses(clause.OnConflict{Columns: []clause.Column{{Name: "actor_id"}, {Name: "request_id"}},
			DoNothing: true}).Create(&order)
		if res.Error != nil || res.RowsAffected == 1 {
			return res.Error
		}
		order = RechargeOrder{}
		if err := tx.First(&order, "actor_id=? AND request_id=?", actor, request).Error; err != nil {
			return err
		}
		if order.ScopeID != wallet {
			return ErrConflict
		}
		return nil
	})
	return order, err
}

func (s *TestCheckout) Confirm(ctx context.Context, actor, wallet, id string) (RechargeOrder, error) {
	var order RechargeOrder
	if !validID(id) {
		return order, ErrInvalid
	}
	err := s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := rechargeAccess(tx, actor, wallet); err != nil {
			return err
		}
		err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).
			First(&order, "id=? AND actor_id=? AND scope_id=?", id, actor, wallet).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return scope.ErrNotFound
		}
		if err != nil || order.Status == "paid" {
			return err
		}
		if err = lock(tx, wallet); err != nil {
			return err
		}
		st, err := state(tx, wallet)
		if err != nil {
			return err
		}
		w, err := account(tx, wallet, "")
		if err != nil {
			return err
		}
		op, err := operation(tx, &st, actor, "test-recharge:"+id, digest(order), "test_recharge", "测试充值",
			Entry{AccountID: w.ID, AvailableDelta: order.CreditsMinor})
		if err != nil {
			return err
		}
		order.Status, order.OperationID = "paid", &op.ID
		return tx.Model(&order).Select("status", "operation_id").Updates(&order).Error
	})
	return order, err
}
