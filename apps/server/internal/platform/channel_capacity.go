package platform

import "gorm.io/gorm"

// Claimants must persist the running state in this same transaction. Switching
// workers can already own another channel, so never block on a second lock.
func ChannelAvailable(tx *gorm.DB, connectionID string, limit int, excludeRun string) (bool, error) {
	return channelAvailable(tx, connectionID, limit, excludeRun, "", true)
}
func VoiceChannelAvailable(tx *gorm.DB, connectionID string, limit int, voice string) (bool, error) {
	return channelAvailable(tx, connectionID, limit, "", voice, true)
}
func AlternativeAvailable(tx *gorm.DB, id string, limit int, excludeRun string) (bool, error) {
	return channelAvailable(tx, id, limit, excludeRun, "", false)
}
func channelAvailable(tx *gorm.DB, id string, limit int, excludeRun, voice string, wait bool) (bool, error) {
	if wait {
		if err := tx.Exec("SELECT pg_advisory_xact_lock(hashtextextended(?,72))", id).Error; err != nil {
			return false, err
		}
	} else {
		var locked bool
		lockErr := tx.Raw("SELECT pg_try_advisory_xact_lock(hashtextextended(?,72))", id).Scan(&locked).Error
		if err := lockErr; err != nil || !locked {
			return false, err
		}
	}
	// A synchronous memory call borrows the calling run's slot on the same connection.
	// A different connection needs its own slot. No lease survives a terminal state.
	var count int64
	err := tx.Raw(`SELECT
 (SELECT count(*) FROM image_tasks WHERE connection_id=? AND status IN ('submitting','processing','saving'))+
 (SELECT count(*) FROM audio_voices WHERE connection_id=? AND status IN ('uploading','cloning') AND id::text<>?)+
 (SELECT count(*) FROM agent_runs WHERE connection_id=? AND status='running' AND id::text<>?)+
 (SELECT count(*) FROM agent_memory_calls c JOIN agent_memory_operations o ON o.id=c.operation_id
 WHERE c.connection_id=? AND c.status='sending' AND o.status='running'
 AND NOT EXISTS (SELECT FROM agent_runs r WHERE r.id=o.run_id AND r.connection_id=c.connection_id
 AND r.status='running' AND r.id::text<>?))+
 (SELECT count(*) FROM admin_model_trials WHERE connection_id=? AND kind='chat' AND status='submitting')`,
		id, id, voice, id, excludeRun, id, excludeRun, id).Scan(&count).Error
	return count < int64(limit), err
}
