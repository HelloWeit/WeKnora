package guide

import (
	"context"
	"encoding/json"
	"strings"
	"testing"

	"github.com/Tencent/WeKnora/internal/agent/tools"
	"github.com/Tencent/WeKnora/internal/types"
	"github.com/stretchr/testify/require"
)

const testService = "9b908b62-7b2e-4d86-a3de-ad030f865ee1"
const testChannel = "d998eb4f-1f27-4462-a826-3200a1115bf7"
const testAgent = "d2eec70b-e9a6-460f-857b-0cb805f4b528"
const county = "610632000000"
const source = "huangling-outcome-local"

func policy(t *testing.T, question string) tools.MCPRoundGuard {
	t.Helper()
	ctx := types.WithPrincipal(context.Background(), types.EmbedSessionPrincipal(10000, testChannel, "session"))
	p := NewRoundGuard(ctx, 10000, testAgent, "session", []string{testService}, question)
	require.NotNil(t, p)
	return p
}
func allowed(t *testing.T, guard tools.MCPBatch, name, args string) bool {
	t.Helper()
	res, err := guard.Check(context.Background(), testService, name, json.RawMessage(args))
	require.NoError(t, err)
	return res == nil
}
func step(name, args, data string) types.AgentStep {
	var a map[string]any
	var d map[string]any
	if err := json.Unmarshal([]byte(args), &a); err != nil {
		panic(err)
	}
	if err := json.Unmarshal([]byte(data), &d); err != nil {
		panic(err)
	}
	return types.AgentStep{ToolCalls: []types.ToolCall{{Target: &types.ToolCallTarget{ToolName: name, Args: a}, Result: &types.ToolResult{Success: true, Data: map[string]any{"structured_content": d}}}}}
}

const pointData = `{"status":"ok","releaseId":"V5","scope":{"sourceId":"huangling-outcome-local","region":"黄陵县"},"data":{"candidates":[{"objectType":"scene_implementation","handlingPointId":"p","standardObjectId":"s","region":{"name":"黄陵县","code":"610632000000"},"itemStatus":"active","availability":"ok"}]},"sourceRefs":[{"sourceId":"huangling-outcome-local","objectId":"p","snapshotId":"snap","mappingRevisionId":"map"}]}`
const pointArgs = `{"query":"就医费用报销一件事","regionHint":"黄陵县"}`
const graphArgs = `{"objectId":"p"}`
const materialsArgs = `{"region":"610632000000","handlingPointId":"p","selectedOutcomeId":"o","expectedReleaseId":"V5"}`
const entryArgs = `{"handlingPointId":"p","channel":"offline"}`
const graphData = `{"status":"ok","releaseId":"V5","scope":{"sourceId":"huangling-outcome-local"},"data":{"centerId":"p","nodes":[{"objectType":"scene_implementation","objectId":"p"},{"objectType":"guide_tree","objectId":"t"},{"objectType":"guide_question","objectId":"q"},{"objectType":"guide_option","objectId":"a"},{"objectType":"guide_outcome","objectId":"o"},{"objectType":"guide_outcome","objectId":"unrelated"}],"edges":[{"from":"p","type":"uses_tree","to":"t"},{"from":"q","type":"question_of_tree","to":"t"},{"from":"q","type":"has_option","to":"a"},{"from":"o","type":"from_option","to":"a"}]},"sourceRefs":[{"sourceId":"huangling-outcome-local","objectId":"p","snapshotId":"snap","mappingRevisionId":"map"}]}`

func TestBatchesAndPublishedScope(t *testing.T) {
	makeGuard := policy(t, "我在黄陵县办，下周去外省看病两三天，出发前先登记要带啥？\n我选择在黄陵县办理。")
	before := makeGuard(nil)
	require.True(t, allowed(t, before, "search_handleable", pointArgs))
	require.False(t, allowed(t, before, "query_ontology_graph", graphArgs))
	require.False(t, allowed(t, before, "get_handling_entry", entryArgs))
	require.False(t, allowed(t, before, "list_materials", materialsArgs))
	search := step("search_handleable", pointArgs, pointData)
	graph := step("query_ontology_graph", graphArgs, graphData)
	pointOnly := makeGuard([]types.AgentStep{search})
	require.True(t, allowed(t, pointOnly, "query_ontology_graph", graphArgs))
	require.True(t, allowed(t, pointOnly, "get_scene", `{"sceneId":"s"}`))
	require.False(t, allowed(t, pointOnly, "get_item", `{"itemId":"p"}`))
	require.True(t, allowed(t, pointOnly, "get_handling_entry", entryArgs))
	require.False(t, allowed(t, pointOnly, "list_materials", materialsArgs))
	full := makeGuard([]types.AgentStep{search, graph})
	require.True(t, allowed(t, full, "list_materials", materialsArgs))
	for _, change := range []string{`{"region":"610632000000","handlingPointId":"p","selectedOutcomeId":"unrelated","expectedReleaseId":"V5"}`, `{"region":"610632000000","handlingPointId":"p","selectedOutcomeId":"o","expectedReleaseId":"V4"}`, `{"region":"610100000000","handlingPointId":"p","selectedOutcomeId":"o","expectedReleaseId":"V5"}`} {
		require.False(t, allowed(t, full, "list_materials", change))
	}
	require.False(t, allowed(t, before, "get_handling_entry", entryArgs))
}
func TestPurposeChangeCareLocationAndUnknownStatus(t *testing.T) {
	keep := policy(t, "我去西安看病，费用已经垫了，现在要问报销。\n我选择在黄陵县办理。")
	require.False(t, allowed(t, keep(nil), "search_handleable", `{"query":"报销","regionHint":"西安"}`))
	require.True(t, allowed(t, keep(nil), "search_handleable", pointArgs))
	require.False(t, allowed(t, keep(nil), "list_materials", materialsArgs))
	changed := policy(t, "改西安办\n我选择在西安办理。")
	require.False(t, allowed(t, changed(nil), "search_handleable", pointArgs))
	require.True(t, allowed(t, changed(nil), "search_handleable", `{"query":"报销","regionHint":"西安"}`))
	careOnly := policy(t, "下周去西安看病，想在出发前备案。")
	require.False(t, allowed(t, careOnly(nil), "search_handleable", `{"query":"备案","regionHint":"西安"}`))
	require.True(t, allowed(t, careOnly(nil), "search_handleable", `{"query":"备案"}`))
	unknown := step("search_handleable", pointArgs, `{"status":"status_unknown","releaseId":"V5","scope":{"sourceId":"huangling-outcome-local"},"data":{"candidates":[],"unavailableMatches":[{"handlingPointId":"p"}]},"sourceRefs":[{"sourceId":"huangling-outcome-local"}]}`)
	require.False(t, allowed(t, keep([]types.AgentStep{unknown}), "get_handling_entry", entryArgs))
}
func TestChannelBinding(t *testing.T) {
	for _, p := range []types.Principal{types.EmbedSessionPrincipal(10000, "other", "session"), types.EmbedUserPrincipal(10000, testChannel, "session"), types.EmbedSessionPrincipal(5, testChannel, "session"), types.EmbedSessionPrincipal(10000, testChannel, "another")} {
		ctx := types.WithPrincipal(context.Background(), p)
		require.Nil(t, NewRoundGuard(ctx, 10000, testAgent, "session", []string{testService}, "test"))
	}
}

func TestReleasedPointAndOutcomeMustBelongToTheSameEdition(t *testing.T) {
	makeGuard := policy(t, "核对这个办理点的材料\n我选择在黄陵县办理。")
	search := step("search_handleable", pointArgs, pointData)
	graph := step("query_ontology_graph", graphArgs, graphData)
	for _, wrong := range []string{
		strings.ReplaceAll(graphData, "huangling-outcome-local", "unrelated-source"),
		strings.ReplaceAll(graphData, "V5", "V4"),
		strings.Replace(graphData, `"centerId":"p"`, `"centerId":"elsewhere"`, 1),
		strings.Replace(graphData, `"snapshotId":"snap"`, `"snapshotId":"another"`, 1),
		strings.Replace(graphData, `"mappingRevisionId":"map"`, `"mappingRevisionId":"another"`, 1),
		strings.Replace(graphData, `"from":"o","type":"from_option","to":"a"`, `"from":"a","type":"from_option","to":"o"`, 1),
	} {
		batch := makeGuard([]types.AgentStep{search, step("query_ontology_graph", graphArgs, wrong)})
		require.False(t, allowed(t, batch, "list_materials", materialsArgs))
	}
	// Even hand-constructed replay cannot claim a graph in the search batch.
	for _, order := range [][]types.ToolCall{{search.ToolCalls[0], graph.ToolCalls[0]}, {graph.ToolCalls[0], search.ToolCalls[0]}} {
		batch := makeGuard([]types.AgentStep{{ToolCalls: order}})
		require.False(t, allowed(t, batch, "list_materials", materialsArgs))
	}
	for _, wrong := range []string{
		strings.ReplaceAll(pointData, `"itemStatus":"active"`, `"itemStatus":"inactive"`),
		strings.ReplaceAll(pointData, "黄陵县", "西安市"),
		strings.ReplaceAll(pointData, "huangling-outcome-local", "unrelated-source"),
	} {
		batch := makeGuard([]types.AgentStep{step("search_handleable", pointArgs, wrong)})
		require.False(t, allowed(t, batch, "get_handling_entry", entryArgs))
	}
}

func TestRecoverExactOfficeHintAndRejectMissingEdition(t *testing.T) {
	guard := policy(t, "改西安办\n我选择在西安办理。")(nil)
	denied, err := guard.Check(context.Background(), testService, "search_handleable", json.RawMessage(`{"query":"报销","regionHint":"西安市"}`))
	require.NoError(t, err)
	require.NotNil(t, denied)
	require.Contains(t, denied.Error, "regionHint")
	require.Contains(t, denied.Error, "原文")
	require.True(t, allowed(t, guard, "search_handleable", `{"query":"报销","regionHint":"西安"}`))
	check := policy(t, "请核对窗口\n我选择在黄陵县办理。")
	for _, field := range []string{`,"snapshotId":"snap"`, `,"mappingRevisionId":"map"`} {
		noEdition := step("search_handleable", pointArgs, strings.Replace(pointData, field, "", 1))
		require.False(t, allowed(t, check([]types.AgentStep{noEdition}), "get_handling_entry", entryArgs))
	}
}
