package config

import (
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"

	"opengencanvas.local/server/internal/database"
)

func configurePool(c *Config) error {
	p := database.DefaultPool()
	for _, setting := range []struct {
		name string
		dst  *int
	}{{"DB_MAX_OPEN", &p.MaxOpen}, {"DB_MAX_IDLE", &p.MaxIdle}} {
		if value := strings.TrimSpace(os.Getenv(setting.name)); value != "" {
			n, err := strconv.ParseInt(value, 10, 32)
			if err != nil {
				return fmt.Errorf("invalid %s", setting.name)
			}
			*setting.dst = int(n)
		}
	}
	if strings.TrimSpace(os.Getenv("DB_MAX_IDLE")) == "" {
		p.MaxIdle = min(p.MaxIdle, p.MaxOpen)
	}
	for name, dst := range map[string]*time.Duration{
		"DB_MAX_IDLE_TIME": &p.IdleTime, "DB_MAX_LIFETIME": &p.Lifetime,
	} {
		if value := strings.TrimSpace(os.Getenv(name)); value != "" {
			d, err := time.ParseDuration(value)
			if err != nil || d < 0 {
				return fmt.Errorf("invalid %s", name)
			}
			*dst = d
		}
	}
	c.Pool = p
	return p.Validate()
}
