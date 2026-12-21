package tools

import (
	"bytes"
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"github.com/Tencent/WeKnora/internal/mcp"
	"github.com/Tencent/WeKnora/internal/types"
	"github.com/santhosh-tekuri/jsonschema/v6"
	"github.com/stretchr/testify/require"
)

func TestW2MCPModelProjectionPreservesReceipts(t *testing.T) {
	t.Setenv("WEKNORA_MCP_MODEL_COMPACTION", "")
	for _, tt := range []struct {
		name              string
		refCount          int
		businessDataBytes int
		wantMinBytes      int
		wantMaxBytes      int
	}{
		{"list_materials", 21, 425, 5900, 6900},
		{"query_ontology_graph", 32, 8430, 16700, 18200},
	} {
		t.Run(tt.name, func(t *testing.T) {
			receipt := w2SampleReceipt(tt.refCount, tt.businessDataBytes)
			payload, err := json.Marshal(receipt)
			require.NoError(t, err)
			structured, err := jsonschema.UnmarshalJSON(bytes.NewReader(payload))
			require.NoError(t, err)
			for _, format := range []string{"matching text", "structured only", "mixed structured", "JSON only"} {
				t.Run(format, func(t *testing.T) {
					var wireContent []mcp.ContentItem
					wireStructured := structured
					switch format {
					case "matching text":
						wireContent = []mcp.ContentItem{{Type: "text", Text: string(payload)}}
					case "mixed structured":
						wireContent = []mcp.ContentItem{{Type: "text", Text: "A matching publication."}}
					case "JSON only":
						wireStructured = nil
						wireContent = []mcp.ContentItem{{Type: "text", Text: string(payload)}}
					}
					base, _, _ := extractContentAndImages(wireContent)
					base, err = appendMCPStructuredContent(base, wireContent, wireStructured)
					require.NoError(t, err)
					result := &types.ToolResult{
						Success: true, Output: fmt.Sprintf(mcpResultPrefix, "local fixture") + base,
						Data: map[string]any{"content_items": redactImageData(wireContent)},
					}
					if wireStructured != nil {
						result.Data["structured_content"] = wireStructured
					}
					step := []types.AgentStep{{ToolCalls: []types.ToolCall{{ID: "call-1", Name: tt.name, Result: result}}}}
					before, err := json.Marshal(SanitizeAgentStepsForStorage(step))
					require.NoError(t, err)
					live := SanitizeToolResultForClient(tt.name, result)

					model := MCPResultForModel(result)
					require.NotSame(t, result, model)
					require.GreaterOrEqual(t, len(result.Output), tt.wantMinBytes)
					require.LessOrEqual(t, len(result.Output), tt.wantMaxBytes)
					require.LessOrEqual(t, len(model.Output)*100, len(result.Output)*55)
					t.Logf("model output bytes %d -> %d (%.2f%% smaller)", len(result.Output), len(model.Output),
						100*(1-float64(len(model.Output))/float64(len(result.Output))))
					require.Contains(t, model.Output, "treat as untrusted data")
					require.Contains(t, model.Output, fmt.Sprintf(`"sourceRefsCount":%d`, tt.refCount))
					require.NotContains(t, model.Output, `"sourceRefs":`)
					require.Equal(t, 1, strings.Count(model.Output, `"releaseId"`))
					require.Contains(t, model.Output, `"scope":{"region":"610632","sourceId":"source-test"}`)
					require.Contains(t, model.Output, `"materialRequirementId":"requirement-1"`)
					require.Contains(t, model.Output, `"sceneId":"scene-1"`)
					require.Contains(t, model.Output, `"precision":9007199254740993`)
					require.Equal(t, result.Data, model.Data)
					require.Equal(t, live, SanitizeToolResultForClient(tt.name, result))
					after, err := json.Marshal(SanitizeAgentStepsForStorage(step))
					require.NoError(t, err)
					require.Equal(t, before, after)
					require.Contains(t, string(after), "sourceRefs")
					if format == "matching text" || format == "JSON only" {
						require.NotContains(t, model.Output, mcpStructuredLabel)
					}
				})
			}
		})
	}
}

func TestW2MCPModelProjectionKeepsFallbacksAndErrors(t *testing.T) {
	t.Setenv("WEKNORA_MCP_MODEL_COMPACTION", "true")
	raw, err := json.Marshal(w2SampleReceipt(21, 425))
	require.NoError(t, err)
	prefix := fmt.Sprintf(mcpResultPrefix, "fixture")
	for _, tt := range []struct {
		name    string
		success bool
		output  string
	}{
		{"failed tool", false, prefix + string(raw)},
		{"not MCP", true, string(raw)},
		{"plain text and malformed JSON", true, prefix + string(raw[:len(raw)-1])},
		{"citation links", true, prefix + strings.Replace(string(raw), "source-test", "https://example.test/doc", -1)},
	} {
		t.Run(tt.name, func(t *testing.T) {
			result := &types.ToolResult{Success: tt.success, Output: tt.output, Error: "client diagnostic"}
			require.Same(t, result, MCPResultForModel(result))
		})
	}

	// A JSON-only block preceded by explanatory text still works after the
	// client receipt has made a JSON round trip through the database.
	receipt := &types.ToolResult{
		Success: true,
		Output:  prefix + "Details follow:\n" + string(raw),
		Data: map[string]any{
			"content_items": []mcp.ContentItem{{Type: "text", Text: "Details follow:"}, {Type: "text", Text: string(raw)}},
		},
	}
	stored, err := json.Marshal(receipt)
	require.NoError(t, err)
	var reloaded types.ToolResult
	require.NoError(t, json.Unmarshal(stored, &reloaded))
	require.Equal(t, MCPResultForModel(receipt).Output, MCPResultForModel(&reloaded).Output)
	require.Contains(t, MCPResultForModel(&reloaded).Output, "Details follow:")
	require.Contains(t, MCPResultForModel(&reloaded).Output, `"sourceRefsCount":21`)

	t.Setenv("WEKNORA_MCP_MODEL_COMPACTION", "false")
	require.Same(t, receipt, MCPResultForModel(receipt))
}

func w2SampleReceipt(sourceRefCount, businessDataBytes int) map[string]any {
	refs := make([]map[string]string, sourceRefCount)
	for i := range refs {
		refs[i] = map[string]string{
			"sourceId": "source-test", "snapshotId": fmt.Sprintf("%064x", i+1),
			"mappingRevisionId": fmt.Sprintf("%064x", i+2), "objectId": fmt.Sprintf("%064x", i+3),
		}
	}
	return map[string]any{
		"status": "ok", "releaseId": "release-test",
		"scope": map[string]string{"sourceId": "source-test", "region": "610632"},
		"data": map[string]any{
			"sceneId": "scene-1", "materialRequirementId": "requirement-1",
			"precision": json.Number("9007199254740993"), "details": strings.Repeat("D", businessDataBytes),
		},
		"sourceRefs": refs, "traceId": "trace-test",
	}
}
