package config

import (
	"errors"
	"os"
	"strings"
)

func (c *Config) loadFeishu() error {
	c.FeishuAppID = strings.TrimSpace(os.Getenv("FEISHU_APP_ID"))
	c.FeishuAppSecret = strings.TrimSpace(os.Getenv("FEISHU_APP_SECRET"))
	if (c.FeishuAppID == "") != (c.FeishuAppSecret == "") {
		return errors.New("FEISHU_APP_ID and FEISHU_APP_SECRET must be configured together")
	}
	if len(c.FeishuAppID) > 128 || len(c.FeishuAppSecret) > 512 ||
		strings.ContainsAny(c.FeishuAppID+c.FeishuAppSecret, "\r\n\t ") {
		return errors.New("invalid Feishu application configuration")
	}
	return nil
}

func withFeishu(c Config) (Config, error) {
	err := c.loadFeishu()
	return c, err
}
