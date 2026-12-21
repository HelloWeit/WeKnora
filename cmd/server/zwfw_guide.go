//go:build zwfw_guide

package main

import (
	guide "github.com/Tencent/WeKnora/extensions/zwfw/agent"
	"github.com/Tencent/WeKnora/internal/application/service"
)

// Only the fixed-instance guide build includes this binding.
func init() {
	service.SessionMCPRoundGuard = guide.NewRoundGuard
	service.SessionMCPModelView = guide.ModelResult
	service.SessionMCPHistoryView = guide.HistoryWindows
}
