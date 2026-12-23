package platform

import (
	"context"
	"encoding/json"
	"errors"
	"net/url"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const (
	announcementKey          = "announcement"
	announcementCheckPeriod  = 60 * time.Second
	announcementMinCheckTime = time.Second
)

type AnnouncementLink struct {
	Label string `json:"label"`
	Href  string `json:"href"`
}

type AnnouncementContent struct {
	Message     string            `json:"message"`
	Link        *AnnouncementLink `json:"link"`
	Dismissible bool              `json:"dismissible"`
	Style       string            `json:"style"`
}

type AnnouncementConfig struct {
	AnnouncementContent
	Enabled  bool       `json:"enabled"`
	StartsAt *time.Time `json:"startsAt"`
	EndsAt   *time.Time `json:"endsAt"`
}

type AnnouncementInput struct {
	Version      int64              `json:"version"`
	Announcement AnnouncementConfig `json:"announcement"`
}

type AnnouncementSetting struct {
	AnnouncementInput
	Status    string    `json:"status"`
	UpdatedAt time.Time `json:"updatedAt"`
}

type PublishedAnnouncement struct {
	AnnouncementContent
	ID          string `json:"id"`
	ExpiresInMS *int64 `json:"expiresInMs"`
}

type AnnouncementFeed struct {
	Announcement   *PublishedAnnouncement `json:"announcement"`
	RefreshAfterMS int64                  `json:"refreshAfterMs"`
}

func (s *Service) GetAnnouncement(ctx context.Context) (AnnouncementSetting, error) {
	var row Setting
	if err := s.DB.WithContext(ctx).First(&row, "key = ?", announcementKey).Error; err != nil {
		return AnnouncementSetting{}, err
	}
	config := AnnouncementConfig{AnnouncementContent: AnnouncementContent{Dismissible: true, Style: "neutral"}}
	if err := json.Unmarshal([]byte(row.Value), &config); err != nil {
		return AnnouncementSetting{}, err
	}
	if !normalizeAnnouncement(&config) {
		return AnnouncementSetting{}, errors.New("invalid stored announcement configuration")
	}
	return announcementSetting(row, config, time.Now().UTC()), nil
}

func (s *Service) UpdateAnnouncement(
	ctx context.Context,
	actor string,
	input AnnouncementInput,
) (AnnouncementSetting, error) {
	config := input.Announcement
	var result AnnouncementSetting
	err := s.DB.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := RequireAdmin(tx, actor); err != nil {
			return err
		}
		var row Setting
		err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).First(&row, "key = ?", announcementKey).Error
		if err != nil {
			return err
		}
		if row.Version != input.Version {
			return ErrConflict
		}
		if !normalizeAnnouncement(&config) {
			return ErrInvalid
		}
		value, err := json.Marshal(config)
		if err != nil {
			return err
		}
		now := time.Now().UTC()
		row.Value, row.Version, row.UpdatedBy, row.UpdatedAt = string(value), row.Version+1, &actor, now
		if err := tx.Save(&row).Error; err != nil {
			return err
		}
		audit := Audit{SettingKey: row.Key, Version: row.Version, ActorID: actor, PublicValue: row.Value}
		if err := tx.Create(&audit).Error; err != nil {
			return err
		}
		result = announcementSetting(row, config, now)
		return nil
	})
	return result, err
}

func (s *Service) ActiveAnnouncement(ctx context.Context) (AnnouncementFeed, error) {
	setting, err := s.GetAnnouncement(ctx)
	if err != nil {
		return AnnouncementFeed{}, err
	}
	config := setting.Announcement
	now := time.Now().UTC()
	feed := AnnouncementFeed{RefreshAfterMS: announcementCheckPeriod.Milliseconds()}
	switch announcementStatus(config, now) {
	case "scheduled":
		feed.RefreshAfterMS = announcementRefresh(config.StartsAt.Sub(now))
	case "active":
		feed.Announcement = &PublishedAnnouncement{
			ID: strconv.FormatInt(setting.Version, 10), AnnouncementContent: config.AnnouncementContent,
		}
		if config.EndsAt != nil {
			remaining := config.EndsAt.Sub(now)
			expires := max(int64(1), remaining.Milliseconds())
			feed.Announcement.ExpiresInMS = &expires
			feed.RefreshAfterMS = announcementRefresh(remaining)
		}
	}
	return feed, nil
}

func announcementRefresh(remaining time.Duration) int64 {
	return max(announcementMinCheckTime, min(remaining, announcementCheckPeriod)).Milliseconds()
}

func announcementSetting(row Setting, config AnnouncementConfig, now time.Time) AnnouncementSetting {
	return AnnouncementSetting{
		AnnouncementInput: AnnouncementInput{Version: row.Version, Announcement: config},
		Status:            announcementStatus(config, now),
		UpdatedAt:         row.UpdatedAt,
	}
}

func announcementStatus(config AnnouncementConfig, now time.Time) string {
	switch {
	case !config.Enabled:
		return "disabled"
	case config.EndsAt != nil && !now.Before(*config.EndsAt):
		return "expired"
	case config.StartsAt != nil && now.Before(*config.StartsAt):
		return "scheduled"
	default:
		return "active"
	}
}

func normalizeAnnouncement(config *AnnouncementConfig) bool {
	config.Message = strings.TrimSpace(config.Message)
	if (config.Enabled && config.Message == "") || !validAnnouncementText(config.Message, 80) {
		return false
	}
	if config.Style != "neutral" && config.Style != "gradient" {
		return false
	}
	if config.StartsAt != nil && config.EndsAt != nil && !config.StartsAt.Before(*config.EndsAt) {
		return false
	}
	for _, boundary := range []**time.Time{&config.StartsAt, &config.EndsAt} {
		if *boundary == nil {
			continue
		}
		utc := (*boundary).UTC()
		if utc.Year() < 1 || utc.Year() > 9999 {
			return false
		}
		*boundary = &utc
	}
	if config.Link == nil {
		return true
	}
	link := AnnouncementLink{Label: strings.TrimSpace(config.Link.Label), Href: strings.TrimSpace(config.Link.Href)}
	config.Link = &link
	return link.Label != "" && validAnnouncementText(link.Label, 20) && validAnnouncementHref(link.Href)
}

func validAnnouncementText(value string, limit int) bool {
	return utf8.RuneCountInString(value) <= limit && !strings.ContainsFunc(value, unicode.IsControl)
}

func validAnnouncementHref(href string) bool {
	if len(href) > 2048 || strings.ContainsFunc(href, func(r rune) bool {
		return r == '\\' || unicode.IsSpace(r) || unicode.IsControl(r)
	}) {
		return false
	}
	link, err := url.Parse(href)
	if err != nil || link.User != nil {
		return false
	}
	if strings.HasPrefix(href, "/") {
		return link.Host == "" && !strings.HasPrefix(href, "//") &&
			!strings.HasPrefix(link.Path, "//") && !strings.Contains(link.Path, "\\")
	}
	return strings.EqualFold(link.Scheme, "https") && link.Hostname() != ""
}
