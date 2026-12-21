package client_test

import (
	"bufio"
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/Tencent/WeKnora/internal/mcp"
	"github.com/Tencent/WeKnora/internal/types"
)

// TestPublishedFacts exercises the checked-out WeKnora MCP client, independently of a model.
func TestPublishedFacts(t *testing.T) {
	if os.Getenv("W1_CLIENT_CHECK") != "1" {
		t.Skip("set W1_CLIENT_CHECK=1 to start the loopback fixture")
	}
	dir := t.TempDir()
	state, log := filepath.Join(dir, "state"), filepath.Join(dir, "calls.jsonl")
	switchTo := func(value string) {
		t.Helper()
		if err := os.WriteFile(state, []byte(value), 0600); err != nil {
			t.Fatal(err)
		}
	}
	switchTo("A")
	secret := make([]byte, 24)
	if _, err := rand.Read(secret); err != nil {
		t.Fatal(err)
	}
	token := hex.EncodeToString(secret)
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	server := exec.CommandContext(ctx, "python3", "-B", "../../mock/server.py", "--port", "0", "--state-file", state, "--evidence", log)
	server.Env = append(os.Environ(), "W1_MOCK_BEARER="+token)
	stdout, err := server.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := server.Start(); err != nil {
		t.Fatal(err)
	}
	defer func() { cancel(); _ = server.Wait() }()
	line, err := bufio.NewReader(stdout).ReadString('\n')
	if err != nil {
		t.Fatal(err)
	}
	url := strings.TrimPrefix(strings.TrimSpace(line), "MCP ")
	if !strings.HasPrefix(url, "http://127.0.0.1:") {
		t.Fatal("unexpected local fixture address")
	}
	t.Setenv("SSRF_WHITELIST_EXTRA", "127.0.0.1")
	client, err := mcp.NewMCPClient(&mcp.ClientConfig{Service: &types.MCPService{
		ID: "w1-test", Name: "ontology-gov-service", TransportType: types.MCPTransportHTTPStreamable,
		Enabled: true, URL: &url, AuthConfig: &types.MCPAuthConfig{AuthType: types.MCPAuthBearer, Token: token},
	}})
	if err != nil {
		t.Fatal(err)
	}
	if err := client.Connect(ctx); err != nil {
		t.Fatal(err)
	}
	defer client.Disconnect()
	if _, err := client.Initialize(ctx); err != nil {
		t.Fatal(err)
	}
	tools, err := client.ListTools(ctx)
	if err != nil || len(tools) != 6 {
		t.Fatalf("directory: count=%d err=%v", len(tools), err)
	}

	var traces []string
	call := func(name string, args map[string]any, status string, isError bool) map[string]any {
		t.Helper()
		got, err := client.CallTool(ctx, name, args)
		if err != nil {
			t.Fatal(err)
		}
		structured, ok := got.StructuredContent.(map[string]any)
		if !ok || got.IsError != isError || len(got.Content) == 0 || structured["status"] != status {
			t.Fatalf("invalid reply for %s: %v", name, got)
		}
		// Compare the JSON business values. The SDK preserves JSON numbers as json.Number.
		encoded, err := json.Marshal(structured)
		if err != nil {
			t.Fatal(err)
		}
		var businessFields map[string]any
		if err := json.Unmarshal(encoded, &businessFields); err != nil {
			t.Fatal(err)
		}
		var text map[string]any
		if err := json.Unmarshal([]byte(got.Content[0].Text), &text); err != nil || !reflect.DeepEqual(businessFields, text) {
			t.Fatalf("%s: structured and text results differ", name)
		}
		id, ok := structured["traceId"].(string)
		if !ok || id == "" {
			t.Fatal("missing trace")
		}
		traces = append(traces, id)
		t.Logf("%s status=%s version=%v trace=%s", name, status, structured["releaseId"], id)
		return businessFields
	}
	args := map[string]any{"query": "就医费用报销一件事", "regionHint": "测试办理区划"}
	for _, p := range []struct {
		state, release, material string
		copies                   float64
	}{{"A", "V11", "模拟材料甲", 1}, {"B", "V12", "模拟材料乙", 2}} {
		switchTo(p.state)
		found := call("search_handleable", args, "ok", false)
		row := found["data"].(map[string]any)["candidates"].([]any)[0].(map[string]any)
		materials := call("list_materials", map[string]any{"handlingPointId": row["handlingPointId"]}, "ok", false)
		material := materials["data"].(map[string]any)["materials"].([]any)[0].(map[string]any)
		if materials["releaseId"] != p.release || found["releaseId"] != p.release || material["materialName"] != p.material ||
			material["copies"].(map[string]any)["originalCopies"] != p.copies {
			t.Fatal("stale or incorrect material")
		}
	}
	call("get_scene", map[string]any{"sceneId": "med-scene"}, "ok", false)
	call("get_item", map[string]any{"itemId": "med-item"}, "ok", false)
	call("get_handling_entry", map[string]any{"handlingPointId": "med-scene-01", "channel": "wechat"}, "entry_unavailable", false)
	call("query_ontology_graph", map[string]any{"objectId": "med-scene-01", "depth": 2}, "ok", false)
	call("search_handleable", map[string]any{"query": "未知合成事项"}, "no_match", false)
	switchTo("suspended")
	call("search_handleable", args, "suspended", false)
	switchTo("unavailable")
	call("search_handleable", args, "unavailable", true)
	evidence, err := os.ReadFile(log)
	if err != nil {
		t.Fatal(err)
	}
	rows := strings.Split(strings.TrimSpace(string(evidence)), "\n")
	if len(rows) != len(traces) {
		t.Fatal("expected one Mock event per tool call")
	}
	for i, row := range rows {
		var entry struct {
			TraceID string `json:"traceId"`
		}
		if err := json.Unmarshal([]byte(row), &entry); err != nil || entry.TraceID != traces[i] {
			t.Fatalf("trace mismatch on call %d", i+1)
		}
	}
}
