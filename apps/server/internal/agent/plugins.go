package agent

import (
	"slices"

	"gorm.io/gorm"
)

func (s *Service) freezePlugins(tx *gorm.DB, user string, session *Session, in Input, snap *snapshot) error {
	snap.PluginProtocol = 1
	if snap.Director != nil || snap.Studio != nil || in.ExternalExecution {
		// Delegated external-client authorization does not grant access to user's other apps.
		if in.PluginIDs != nil && len(*in.PluginIDs) > 0 {
			return ErrInvalid
		}
		return nil
	}
	if in.PluginIDs != nil {
		if *in.PluginIDs == nil {
			return ErrInvalid
		}
		session.PluginIDs = slices.Clone(*in.PluginIDs)
	}
	bindings, err := s.pluginService().Freeze(tx, user, session.PluginIDs)
	if err != nil {
		return err
	}
	snap.Plugins = bindings
	return nil
}

func (s *Service) freezeRunTools(tx *gorm.DB, user string, session *Session, in Input,
	snap *snapshot, options MediaOptions) error {
	if err := s.freezePlugins(tx, user, session, in, snap); err != nil {
		return err
	}
	var err error
	snap.MediaModels, err = s.selectedMediaModels(tx, options)
	for _, model := range snap.MediaModels {
		if len(imageSizingFor(model).options) > 0 && snap.MediaFollowup == nil {
			snap.RequireImageSize = true
			break
		}
	}
	return err
}
