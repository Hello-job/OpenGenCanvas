package credits

import (
	"gorm.io/gorm"
	"time"
)

// Platform-wide totals use the payment, refund and grant timestamps respectively.
// Do not attribute a top-up to a specific model, channel or execution.
type PeriodActivity struct {
	ReceivedFen  string `json:"receivedFen"`
	RefundedFen  string `json:"refundedFen"`
	Granted      string `json:"granted"`
	Titles       int64  `json:"titles"`
	TitleUsage   int64  `json:"titleUsage"`
	TitleUnknown int64  `json:"titleUnknown"`
}

func periodActivity(tx *gorm.DB, f FinanceFilter, out *PeriodActivity) error {
	end, err := dbNow(tx)
	if err != nil {
		return err
	}
	start := end.AddDate(0, 0, -f.Days)
	if f.From != "" {
		start, err = time.ParseInLocation(time.DateOnly, f.From, reportingZone)
		if err != nil {
			return ErrInvalid
		}
		end, err = time.ParseInLocation(time.DateOnly, f.To, reportingZone)
		if err != nil {
			return ErrInvalid
		}
		end = end.AddDate(0, 0, 1)
	}
	return tx.Raw(`SELECT
 (SELECT COALESCE(SUM(amount_fen),0)::text FROM commerce_orders WHERE paid_at>=? AND paid_at<?) AS received_fen,
 (SELECT COALESCE(SUM(amount_fen),0)::text FROM commerce_orders WHERE refunded_at>=? AND refunded_at<?) AS refunded_fen,
 (SELECT COALESCE(SUM(e.available_delta),0)::text FROM credit_operations o JOIN credit_entries e ON e.operation_id=o.id
 WHERE o.kind IN ('signup','checkin') AND o.created_at>=? AND o.created_at<?) AS granted,
 COUNT(*) AS titles,COUNT(*) FILTER (WHERE input_tokens IS NOT NULL AND output_tokens IS NOT NULL) AS title_usage,
 COUNT(*) FILTER (WHERE outcome='unknown') AS title_unknown
 FROM agent_title_usage WHERE created_at>=? AND created_at<?`,
		start, end, start, end, start, end, start, end).Scan(out).Error
}
