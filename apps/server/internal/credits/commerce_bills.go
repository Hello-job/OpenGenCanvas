package credits

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha1"
	"encoding/csv"
	"encoding/hex"
	"io"
	"net/http"
	"net/url"
	"strings"
	"unicode/utf8"

	"golang.org/x/text/encoding/simplifiedchinese"
)

const billLimit = 32 << 20

type billLine struct {
	Order string `json:"order"`
	Trade string `json:"trade"`
	Kind  string `json:"kind"`
	Fen   int64  `json:"fen"`
}

func (c cashier) bill(ctx context.Context, day string) ([]billLine, error) {
	if c.channel == wechat {
		var out struct {
			URL       string `json:"download_url"`
			Hash      string `json:"hash_value"`
			Algorithm string `json:"hash_type"`
		}
		err := c.wx(ctx, "/v3/bill/tradebill?bill_date="+day+"&bill_type=ALL", nil, &out)
		u, e := url.Parse(out.URL)
		if err != nil || e != nil || u.Scheme != "https" || u.Host != "api.mch.weixin.qq.com" ||
			u.Path != "/v3/billdownload/file" {
			return nil, ErrPayment
		}
		req, err := c.wxRequest(ctx, u.RequestURI(), nil)
		if err != nil {
			return nil, err
		}
		raw, _, err := paymentBody(req, billLimit)
		// 微信交易账单接口指定 SHA1 校验下载文件，摘要来自验签后的响应。
		sum := sha1.Sum(raw)
		if err != nil || out.Algorithm != "SHA1" || !strings.EqualFold(hex.EncodeToString(sum[:]), out.Hash) {
			return nil, ErrPayment
		}
		return readBill(raw, wechat)
	}
	var out struct {
		URL string `json:"bill_download_url"`
	}
	in := map[string]string{"bill_type": "trade", "bill_date": day}
	if err := c.ali(ctx, "alipay.data.dataservice.bill.downloadurl.query", "", in, &out); err != nil {
		return nil, err
	}
	u, err := url.Parse(out.URL)
	if err != nil || u.Scheme != "https" || u.User != nil || !(strings.HasSuffix(u.Host, ".alipay.com") ||
		c.Sandbox && strings.HasSuffix(u.Host, ".alipaydev.com")) {
		return nil, ErrPayment
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, out.URL, nil)
	if err != nil {
		return nil, ErrPayment
	}
	raw, _, err := paymentBody(req, billLimit)
	if err != nil {
		return nil, err
	}
	return aliBill(raw)
}

func aliBill(raw []byte) ([]billLine, error) {
	z, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil {
		return nil, ErrPayment
	}
	var lines []billLine
	found := false
	var total int
	for _, f := range z.File {
		if !strings.HasSuffix(strings.ToLower(f.Name), ".csv") {
			continue
		}
		r, err := f.Open()
		if err != nil {
			return nil, ErrPayment
		}
		b, err := io.ReadAll(io.LimitReader(r, billLimit+1))
		r.Close()
		total += len(b)
		if err != nil || total > billLimit {
			return nil, ErrPayment
		}
		if !utf8.Valid(b) {
			b, err = simplifiedchinese.GBK.NewDecoder().Bytes(b)
			if err != nil {
				return nil, ErrPayment
			}
		}
		if !bytes.Contains(b, []byte("支付宝交易号")) {
			continue
		}
		rows, err := readBill(b, alipay)
		if err != nil {
			return nil, err
		}
		found = true
		lines = append(lines, rows...)
	}
	if !found {
		return nil, ErrPayment
	}
	return lines, nil
}

func cleanBill(s string) string {
	return strings.TrimSpace(strings.TrimPrefix(strings.TrimSpace(s), "`"))
}

func readBill(raw []byte, channel string) ([]billLine, error) {
	csvr := csv.NewReader(bytes.NewReader(bytes.TrimPrefix(raw, []byte("\xef\xbb\xbf"))))
	csvr.FieldsPerRecord = -1
	rows, err := csvr.ReadAll()
	if err != nil {
		return nil, ErrPayment
	}
	var result []billLine
	var header []string
	for _, row := range rows {
		if len(row) == 0 || strings.HasPrefix(row[0], "#") {
			continue
		}
		if header == nil {
			if !strings.Contains(strings.Join(row, ","), "商户订单号") {
				continue
			}
			header = row
			continue
		}
		if strings.HasPrefix(row[0], "总交易单数") {
			break
		}
		fields := map[string]string{}
		for i, k := range header {
			if i < len(row) {
				fields[cleanBill(k)] = cleanBill(row[i])
			}
		}
		line, err := billEntry(channel, fields)
		if err != nil {
			return nil, err
		}
		result = append(result, line)
	}
	if header == nil {
		return nil, ErrPayment
	}
	return result, nil
}

func billEntry(channel string, v map[string]string) (billLine, error) {
	l := billLine{Order: v["商户订单号"], Kind: "paid"}
	var money string
	if channel == wechat {
		l.Trade = v["微信订单号"]
		switch v["交易状态"] {
		case "SUCCESS":
			money = v["订单金额"]
			if money == "" {
				money = v["应结订单金额"]
			}
		case "REFUND":
			l.Kind = "refunded"
			money = v["申请退款金额"]
			if money == "" {
				money = v["退款金额"]
			}
		default:
			return l, ErrPayment
		}
	} else {
		l.Trade = v["支付宝交易号"]
		switch v["业务类型"] {
		case "交易", "支付":
		case "退款":
			l.Kind = "refunded"
		default:
			return l, ErrPayment
		}
		money = v["订单金额（元）"]
		if money == "" {
			money = v["订单金额(元)"]
		}
		if l.Kind == "refunded" {
			money = strings.TrimPrefix(money, "-")
		}
	}
	l.Fen = fen(money)
	if l.Order == "" || len(l.Order) > 128 || l.Trade == "" || len(l.Trade) > 128 || l.Fen < 1 {
		return l, ErrPayment
	}
	return l, nil
}
