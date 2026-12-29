package config

import (
	"testing"
	"time"

	"opengencanvas.local/server/internal/database"
)

func TestPoolConfiguration(t *testing.T) {
	t.Setenv("DATABASE_URL", "postgres://user@localhost/test")
	for _, name := range []string{"DB_MAX_OPEN", "DB_MAX_IDLE", "DB_MAX_IDLE_TIME", "DB_MAX_LIFETIME"} {
		t.Setenv(name, "")
	}
	c, err := Load()
	if err != nil || c.Pool != database.DefaultPool() {
		t.Fatal(c.Pool, err)
	}
	t.Setenv("DB_MAX_OPEN", "2")
	t.Setenv("DB_MAX_LIFETIME", "1h")
	t.Setenv("DB_MAX_IDLE_TIME", "30s")
	c, err = Load()
	if err != nil || c.Pool.MaxOpen != 2 || c.Pool.MaxIdle != 2 ||
		c.Pool.Lifetime != time.Hour || c.Pool.IdleTime != 30*time.Second {
		t.Fatal(c.Pool, err)
	}
	for key, value := range map[string]string{
		"DB_MAX_OPEN": "1", "DB_MAX_IDLE": "3", "DB_MAX_LIFETIME": "-1m", "DB_MAX_IDLE_TIME": "abc",
	} {
		t.Run(key, func(t *testing.T) {
			t.Setenv(key, value)
			if _, err := Load(); err == nil {
				t.Fatal("accepted invalid pool configuration")
			}
		})
	}
}
