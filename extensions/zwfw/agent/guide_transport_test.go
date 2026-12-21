package guide

import (
	"context"
	"encoding/json"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	"github.com/Tencent/WeKnora/internal/agent/tools"
	transport "github.com/Tencent/WeKnora/internal/mcp"
	"github.com/Tencent/WeKnora/internal/types"
	"github.com/Tencent/WeKnora/internal/utils"
	sdk "github.com/mark3labs/mcp-go/mcp"
	server "github.com/mark3labs/mcp-go/server"
	"github.com/stretchr/testify/require"
)

func TestGuideActualMCPBatches(t *testing.T) {
	utils.SetSSRFWhitelistFromRaw("127.0.0.1")
	t.Cleanup(utils.ResetSSRFWhitelistForTest)
	for _, direct := range []bool{true, false} {
		t.Run(map[bool]string{true: "direct", false: "proxy"}[direct], func(t *testing.T) {
			s := server.NewMCPServer("guide", "1", server.WithToolCapabilities(false))
			counts := map[string]*atomic.Int32{}
			for name, body := range map[string]string{"search_handleable": pointData, "query_ontology_graph": graphData, "list_materials": "{}", "get_handling_entry": "{}"} {
				n := new(atomic.Int32)
				counts[name] = n
				var payload map[string]any
				require.NoError(t, json.Unmarshal([]byte(body), &payload))
				s.AddTool(sdk.NewTool(name), func(context.Context, sdk.CallToolRequest) (*sdk.CallToolResult, error) {
					n.Add(1)
					if !direct {
						return sdk.NewToolResultText(body), nil
					}
					return &sdk.CallToolResult{Content: []sdk.Content{}, StructuredContent: payload}, nil
				})
			}
			http := httptest.NewServer(server.NewStreamableHTTPServer(s, server.WithStateLess(true)))
			defer http.Close()
			manager := transport.NewMCPManager(nil)
			defer manager.Shutdown()
			ctx := context.WithValue(context.Background(), types.TenantIDContextKey, uint64(10000))
			ctx = types.WithPrincipal(ctx, types.EmbedSessionPrincipal(10000, testChannel, "session"))
			r := tools.NewToolRegistry()
			service := &types.MCPService{ID: testService, TenantID: 10000, Name: "published", Enabled: true, URL: &http.URL, TransportType: types.MCPTransportHTTPStreamable}
			_, err := tools.RegisterMCPTools(ctx, r, []*types.MCPService{service}, manager, nil, 0, nil, nil)
			require.NoError(t, err)
			names := map[string]string{}
			refs := map[string]string{}
			if direct {
				r.PrepareMCPToolsDirect(ctx)
				for _, name := range tools.MCPToolNamesByServiceID(r)[testService] {
					target := r.MCPCallTarget(ctx, name, json.RawMessage("{}"))
					require.NotNil(t, target)
					names[target.ToolName] = name
				}
			} else {
				for name := range counts {
					b, _ := json.Marshal(map[string]any{"mode": "describe", "server_id": testService, "tool_name": name})
					got, err := r.ExecuteTool(ctx, tools.ToolDiscoverMCPTools, b)
					require.NoError(t, err)
					require.True(t, got.Success, got.Error)
					var info struct {
						Ref string `json:"tool_ref"`
					}
					require.NoError(t, json.Unmarshal([]byte(got.Output), &info))
					require.NotEmpty(t, info.Ref)
					names[name] = tools.ToolCallMCPTool
					refs[name] = info.Ref
				}
			}
			invoke := func(batch context.Context, name, data string) types.ToolCall {
				t.Helper()
				b := json.RawMessage(data)
				if !direct {
					b, err = json.Marshal(map[string]any{"tool_ref": refs[name], "arguments": b})
					require.NoError(t, err)
				}
				target := r.MCPCallTarget(batch, names[name], b)
				require.NotNil(t, target)
				got, err := r.ExecuteTool(batch, names[name], b)
				require.NoError(t, err)
				return types.ToolCall{Target: target, Result: got}
			}
			wire := "出发前先登记要带啥？\n我选择在黄陵县办理。"
			bound := tools.WithMCPRoundGuard(ctx, NewRoundGuard(ctx, 10000, testAgent, "session", []string{testService}, wire), ModelResult)
			batch := tools.BeginMCPRound(bound, nil)
			search := invoke(batch, "search_handleable", pointArgs)
			require.True(t, search.Result.Success, search.Result.Error)
			for _, mix := range []struct{ name, args string }{{"get_handling_entry", entryArgs}, {"list_materials", materialsArgs}} {
				blocked := invoke(batch, mix.name, mix.args)
				require.False(t, blocked.Result.Success)
				require.Zero(t, counts[mix.name].Load())
			}
			steps := []types.AgentStep{{ToolCalls: []types.ToolCall{search}}}
			batch = tools.BeginMCPRound(bound, steps)
			graph := invoke(batch, "query_ontology_graph", graphArgs)
			require.True(t, graph.Result.Success, graph.Result.Error)
			require.False(t, invoke(batch, "list_materials", materialsArgs).Result.Success)
			require.Zero(t, counts["list_materials"].Load())
			batch = tools.BeginMCPRound(bound, append(steps, types.AgentStep{ToolCalls: []types.ToolCall{graph}}))
			m := invoke(batch, "list_materials", materialsArgs)
			require.True(t, m.Result.Success, m.Result.Error)
			require.EqualValues(t, 1, counts["list_materials"].Load())
			require.True(t, invoke(batch, "get_handling_entry", entryArgs).Result.Success)
			require.EqualValues(t, 1, counts["get_handling_entry"].Load())
		})
	}
}
