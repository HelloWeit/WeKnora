package tools

import (
	"context"
	"encoding/json"
	"slices"

	"github.com/Tencent/WeKnora/internal/types"
)

// MCPCallGuard can return a non-nil result to decline a new MCP invocation
// before it opens an approval or contacts the server. It grants no authority.
// Identity and arguments are the resolved native target, never proxy input.
type MCPCallGuard func(context.Context, string, string, json.RawMessage) (*types.ToolResult, error)

// MCPRoundGuard returns a read-only authorization constraint for a model batch.
// Only completed earlier steps are supplied. A guard never grants permission.
type MCPRoundGuard func([]types.AgentStep) MCPBatch

// The check and model view use the same immutable pre-batch evidence.
type MCPBatch struct {
    Check MCPCallGuard
    ModelView MCPModelView
}

// MCPModelView changes the model copy only. The actual tool result is retained
// for receipts, history storage and validation of later calls.
type MCPModelView func(types.ToolCall) *types.ToolResult
type modelViewKey struct{}

func MCPModelViewFrom(ctx context.Context) MCPModelView {
	view, _ := ctx.Value(modelViewKey{}).(MCPModelView)
	return view
}

func (view MCPModelView) Step(step types.AgentStep) types.AgentStep {
	if view == nil {
		return step
	}
	copied := false
	for i, call := range step.ToolCalls {
		result := view(call)
		if result == call.Result {
			continue
		}
		if !copied {
			step.ToolCalls = slices.Clone(step.ToolCalls)
			copied = true
		}
		step.ToolCalls[i].Result = result
	}
	return step
}

type roundGuardKey struct{}
type roundCheckKey struct{}

func WithMCPRoundGuard(ctx context.Context, rule MCPRoundGuard, view MCPModelView) context.Context {
	if rule == nil {
		return ctx
	}
	if view != nil {
		ctx = context.WithValue(ctx, modelViewKey{}, view)
	}
	return context.WithValue(ctx, roundGuardKey{}, rule)
}

// BeginMCPRound freezes the execution constraint before any calls are dispatched.
func BeginMCPRound(ctx context.Context, previous []types.AgentStep) context.Context {
	if rule, ok := ctx.Value(roundGuardKey{}).(MCPRoundGuard); ok {
		batch := rule(previous)
        if batch.ModelView != nil { ctx = context.WithValue(ctx, modelViewKey{}, batch.ModelView) }
        return context.WithValue(ctx, roundCheckKey{}, batch.Check)
	}
	return ctx
}

type mcpCallGuardKey struct{}

// SetMCPCallGuard applies only to this engine's registry, including MCP targets
// discovered later and direct tools rebuilt from refreshed service metadata.
func (r *ToolRegistry) SetMCPCallGuard(guard MCPCallGuard) { r.mcpCallGuard = guard }

func withMCPCallGuard(ctx context.Context, guard MCPCallGuard) context.Context {
	if guard == nil {
		return ctx
	}
	return context.WithValue(ctx, mcpCallGuardKey{}, guard)
}

func checkMCPCallGuard(ctx context.Context, service, tool string, args json.RawMessage) (*types.ToolResult, error) {
	guard, _ := ctx.Value(mcpCallGuardKey{}).(MCPCallGuard)
	round, _ := ctx.Value(roundCheckKey{}).(MCPCallGuard)
	if guard == nil && round == nil {
		return nil, nil
	}
	// An already-issued parent approval must finish its own consume/resume
	// lifecycle. This fence prevents new duplicate calls and new prompt cards.
	if exec, ok := ToolExecFromContext(ctx); ok && exec.Answered != nil {
		return nil, nil
	}
	if guard != nil {
		if result, err := guard(ctx, service, tool, args); result != nil || err != nil {
			return result, err
		}
	}
	if round != nil {
		return round(ctx, service, tool, args)
	}
	return nil, nil
}
