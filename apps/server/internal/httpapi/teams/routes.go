package teamsapi

import (
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	"opengencanvas.local/server/internal/auth"
	"opengencanvas.local/server/internal/httpapi/shared"
	"opengencanvas.local/server/internal/httpapi/transport"
	"opengencanvas.local/server/internal/scope"
	"opengencanvas.local/server/internal/teams"
)

func Register(r *gin.Engine, accounts *auth.Service) {
	service := &teams.Service{DB: accounts.DB}
	csrf, authenticated, _ := shared.AccountMiddleware(accounts)
	api := r.Group("/api/v1", csrf, authenticated)
	actor := func(c *gin.Context) string { return c.MustGet("user").(auth.User).ID }
	api.GET("/scopes", func(c *gin.Context) {
		var rows []scope.Principal
		err := accounts.DB.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error { var err error; rows, err = scope.List(tx, actor(c)); return err })
		if err != nil {
			shared.TeamError(c, err)
			return
		}
		c.JSON(200, gin.H{"scopes": rows})
	})
	api.GET("/scopes/:scopeId", func(c *gin.Context) {
		var p scope.Principal
		err := accounts.DB.WithContext(c.Request.Context()).Transaction(func(tx *gorm.DB) error {
			var err error
			p, err = scope.Resolve(tx, actor(c), c.Param("scopeId"), scope.Read)
			return err
		})
		if err != nil {
			shared.TeamError(c, err)
			return
		}
		c.JSON(200, p)
	})
	api.PUT("/teams/:teamId", func(c *gin.Context) {
		var b struct {
			Name string `json:"name"`
		}
		if !transport.Bind(c, &b) {
			return
		}
		d, err := service.Create(c.Request.Context(), actor(c), c.Param("teamId"), b.Name)
		if err != nil {
			shared.TeamError(c, err)
			return
		}
		c.JSON(200, d)
	})
	api.GET("/teams/:teamId", func(c *gin.Context) {
		d, err := service.Get(c.Request.Context(), actor(c), c.Param("teamId"))
		if err != nil {
			shared.TeamError(c, err)
			return
		}
		c.JSON(200, d)
	})
	api.PATCH("/teams/:teamId", func(c *gin.Context) {
		var b struct {
			Name     string `json:"name"`
			Archived *bool  `json:"archived"`
			Version  int64  `json:"version"`
		}
		if !transport.Bind(c, &b) {
			return
		}
		if b.Archived == nil {
			shared.TeamError(c, teams.ErrInvalid)
			return
		}
		err := service.Update(c.Request.Context(), actor(c), c.Param("teamId"), b.Version, b.Name, *b.Archived)
		if err != nil {
			shared.TeamError(c, err)
			return
		}
		c.Status(204)
	})
	api.POST("/teams/:teamId/invitations", func(c *gin.Context) {
		var b struct {
			Email   string `json:"email"`
			Role    string `json:"role"`
			Version int64  `json:"version"`
		}
		if !transport.Bind(c, &b) {
			return
		}
		if err := service.Invite(c.Request.Context(), actor(c), c.Param("teamId"), b.Version, b.Email, b.Role); err != nil {
			shared.TeamError(c, err)
			return
		}
		c.Status(204)
	})
	api.POST("/teams/:teamId/invitations/:invitationId/revoke", func(c *gin.Context) {
		var b struct {
			Version int64 `json:"version"`
		}
		if !transport.Bind(c, &b) {
			return
		}
		if err := service.RevokeInvitation(c.Request.Context(), actor(c), c.Param("teamId"), c.Param("invitationId"), b.Version); err != nil {
			shared.TeamError(c, err)
			return
		}
		c.Status(204)
	})
	api.PATCH("/teams/:teamId/members/:userId", func(c *gin.Context) {
		var b struct {
			Role    string `json:"role"`
			Remove  bool   `json:"remove"`
			Version int64  `json:"version"`
		}
		if !transport.Bind(c, &b) {
			return
		}
		if err := service.ChangeMember(c.Request.Context(), actor(c), c.Param("teamId"), c.Param("userId"), b.Role, b.Version, b.Remove); err != nil {
			shared.TeamError(c, err)
			return
		}
		c.Status(204)
	})
	api.POST("/teams/:teamId/transfer", func(c *gin.Context) {
		var b struct {
			UserID  string `json:"userId"`
			Version int64  `json:"version"`
		}
		if !transport.Bind(c, &b) {
			return
		}
		if err := service.Transfer(c.Request.Context(), actor(c), c.Param("teamId"), b.UserID, b.Version); err != nil {
			shared.TeamError(c, err)
			return
		}
		c.Status(204)
	})
	api.GET("/team-invitations", func(c *gin.Context) {
		rows, err := service.Inbox(c.Request.Context(), actor(c))
		if err != nil {
			shared.TeamError(c, err)
			return
		}
		c.JSON(200, gin.H{"invitations": rows})
	})
	api.POST("/team-invitations/:invitationId/respond", func(c *gin.Context) {
		var b struct {
			Accept *bool `json:"accept"`
		}
		if !transport.Bind(c, &b) {
			return
		}
		if b.Accept == nil {
			shared.TeamError(c, teams.ErrInvalid)
			return
		}
		if err := service.Respond(c.Request.Context(), actor(c), c.Param("invitationId"), *b.Accept); err != nil {
			shared.TeamError(c, err)
			return
		}
		c.Status(204)
	})
}
