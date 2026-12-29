package agent

import "opengencanvas.local/server/internal/platform"

func runPolicy(snap snapshot) platform.Policy {
	if snap.Policy == nil {
		return platform.Defaults()
	}
	return *snap.Policy
}
func (s *Service) policyForRun(r Run) (platform.Policy, error) {
	var snap snapshot
	if e := s.Models.OpenExecution(r.ID, r.EncryptedSnapshot, &snap); e != nil {
		return platform.Policy{}, e
	}
	return runPolicy(snap), nil
}
