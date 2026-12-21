package service

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/Tencent/WeKnora/internal/agent/approval"
	"github.com/Tencent/WeKnora/internal/agent/tools"
	"github.com/Tencent/WeKnora/internal/mcp"
	"github.com/Tencent/WeKnora/internal/types"
	"github.com/Tencent/WeKnora/internal/types/interfaces"
	"github.com/stretchr/testify/require"
)

type w2ServiceDirectory struct {
	interfaces.MCPServiceService
	service *types.MCPService
}

func (s w2ServiceDirectory) ListMCPServicesByIDs(context.Context, uint64, []string) ([]*types.MCPService, error) {
	return []*types.MCPService{s.service}, nil
}

func (s w2ServiceDirectory) GetMCPServiceByID(context.Context, uint64, string) (*types.MCPService, error) {
	return s.service, nil
}

func (s w2ServiceDirectory) GetMCPMetadata(context.Context, uint64, string) (*types.MCPMetadata, error) {
	return &types.MCPMetadata{Tools: []*types.MCPTool{
		{Name: "lookup", Annotations: &types.MCPToolAnnotations{ReadOnlyHint: new(true)}},
	}}, nil
}

func (w2ServiceDirectory) PersistMCPMetadata(
	context.Context, uint64, string, []*types.MCPTool, string, types.MCPServerInfo, time.Time,
) error {
	return nil
}

func (s w2ServiceDirectory) RefreshMCPMetadata(ctx context.Context, tenant uint64, id string) (*types.MCPMetadata, error) {
	return s.GetMCPMetadata(ctx, tenant, id)
}

func TestW2AgentServiceOptInReachesModel(t *testing.T) {
	ctx := types.WithExecutionTenant(t.Context(), 7)
	svc := &agentService{
		mcpServiceService: w2ServiceDirectory{service: &types.MCPService{ID: "sample", Name: "Sample", Enabled: true}},
		mcpManager:        &mcp.MCPManager{},
		toolApprovalGate:  approval.NewGate(nil, nil, nil),
	}
	for _, optIn := range []string{"", "sample"} {
		t.Setenv("WEKNORA_MCP_DIRECT_SERVICE_ID", optIn)
		model := &fakeAgentChatModel{}
		engine, err := svc.CreateAgentEngine(ctx, &types.AgentConfig{
			MCPSelectionMode: "selected", MCPServices: []string{"sample"}, MaxIterations: 2,
		}, model, nil, nil, "session", "assistant")
		require.NoError(t, err)
		_, err = engine.Execute(ctx, "session", "assistant", "look up the record", nil)
		require.NoError(t, err)
		require.Contains(t, model.lastToolNames, tools.ToolDiscoverMCPTools)
		require.Equal(t, optIn != "", toolOffered(model.lastToolNames, tools.ToolCallMCPTool))
		found := false
		for _, name := range model.lastToolNames {
			if strings.HasPrefix(name, "mcp_sample_lookup_") {
				found = true
			}
		}
		require.Equal(t, optIn != "", found)
	}
}

// recordingMCPService pins how many times each list path is reached. It
// embeds the full interface and overrides only the methods registerMCPTools
// consults, so an unset mode that must not load services fails loudly if it
// reaches any of them.
type recordingMCPService struct {
	interfaces.MCPServiceService
	listAllCalls int
	listByIDs    []string
}

func (s *recordingMCPService) ListMCPServices(_ context.Context, _ uint64) ([]*types.MCPService, error) {
	s.listAllCalls++
	return nil, nil
}

func (s *recordingMCPService) ListMCPServicesByIDs(
	_ context.Context, _ uint64, ids []string,
) ([]*types.MCPService, error) {
	s.listByIDs = append([]string(nil), ids...)
	return nil, nil
}

func TestRegisterMCPToolsUnsetModeLoadsNoServices(t *testing.T) {
	ctx := types.WithExecutionTenant(context.Background(), 7)
	rec := &recordingMCPService{}
	svc := &agentService{
		mcpServiceService: rec,
		mcpManager:        &mcp.MCPManager{},
	}

	cfg := &types.AgentConfig{} // MCPSelectionMode left unset
	svc.registerMCPTools(ctx, tools.NewToolRegistry(), cfg)

	require.Equal(t, 0, rec.listAllCalls,
		"an unset MCP mode must not enumerate every service in the tenant")
	require.Empty(t, rec.listByIDs,
		"an unset MCP mode must not resolve a selected list")
	require.Empty(t, cfg.MCPServices,
		"an unset MCP mode must freeze to no services, not to every service")
	require.NotEqual(t, "all", cfg.MCPSelectionMode,
		"an unset MCP mode must not resolve to the all-services scope")
}
