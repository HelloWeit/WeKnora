package guide

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"

	"github.com/Tencent/WeKnora/internal/types"
)

// ModelResult omits the general office attached to a published detail or graph.
// The dedicated handling-entry result remains available on its own query.
func ModelResult(call types.ToolCall) *types.ToolResult {
	result := call.Result
	if result == nil || !result.Success {
		return result
	}
	name := strings.TrimPrefix(call.Name, "mcp__")
	if call.Target != nil && call.Target.ToolName != "" {
		name = call.Target.ToolName
	}
	switch name {
	case "get_scene", "get_item", "query_ontology_graph", "call_mcp_tool":
	default:
		return result
	}
	prefix, body := "", result.Output
	if strings.HasPrefix(body, "[MCP tool result from ") {
		line, rest, ok := strings.Cut(body, "\n")
		if !ok {
			return result
		}
		prefix, body = line+"\n", rest
	}
	const label = "Structured content:\n"
	text, structured, split := strings.Cut(body, label)
	output := projectPublishedDetails(text)
	if split {
		output += label + projectPublishedDetails(structured)
	}
	if output == body {
		return result
	}
	model := *result
	model.Output = prefix + output
	return &model
}

func projectPublishedDetails(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if !strings.HasPrefix(trimmed, "{") || !json.Valid([]byte(trimmed)) {
		return raw
	}
	var fact map[string]any
	decoder := json.NewDecoder(strings.NewReader(trimmed))
	decoder.UseNumber()
	if decoder.Decode(&fact) != nil {
		return raw
	}
	scope, _ := fact["scope"].(map[string]any)
	if scope["sourceId"] != sourceID {
		return raw
	}
	data, _ := fact["data"].(map[string]any)
	changed := false
	remove := func(row any, field string) {
		object, _ := row.(map[string]any)
		fields, _ := object[field].(map[string]any)
		for _, key := range []string{"onlineUrls", "handlingPlaces"} {
			if _, ok := fields[key]; ok {
				delete(fields, key)
				changed = true
			}
		}
	}
	remove(data["item"], "entries")
	implementations, _ := data["implementations"].([]any)
	for _, row := range implementations {
		remove(row, "entries")
	}
	nodes, _ := data["nodes"].([]any)
	for _, row := range nodes {
		remove(row, "properties")
	}
	if !changed {
		return raw
	}
	body, err := json.Marshal(fact)
	if err != nil {
		return raw
	}
	return strings.Replace(raw, trimmed, string(body), 1)
}

// HistoryWindows renders completed entry-bearing turns for the bound model.
// The caller owns the message and step copies. Clone nested calls before edits.
func HistoryWindows(row *types.Message) {
	if row.Role != "assistant" || !row.IsCompleted {
		return
	}
	var notes []string
	for i := range row.AgentSteps {
		step := &row.AgentSteps[i]
		cloned := false
		for j, call := range step.ToolCalls {
			note := historicalEntry(call)
			if note == "" {
				continue
			}
			if !cloned {
				step.ToolCalls = slices.Clone(step.ToolCalls)
				cloned = true
			}
			model := *call.Result
			model.Output = note
			step.ToolCalls[j].Result = &model
			if !slices.Contains(notes, note) {
				notes = append(notes, note)
			}
		}
	}
	if len(notes) > 0 {
		row.Content = strings.Join(notes, "\n")
		// Public assistant prose can also precede a tool call. Provider
		// signatures, user injections and all other tool results are retained.
		for i := range row.AgentSteps {
			row.AgentSteps[i].Thought = ""
		}
	}
}

func historicalEntry(call types.ToolCall) string {
	target := call.Target
	if target == nil || target.ToolName != "get_handling_entry" {
		return ""
	}
	fact, ok := published(call.Result)
	if !ok || fact.Status != "ok" {
		return ""
	}
	point := fact.Data.HandlingPoint
	channel := arg(target.Args, "channel")
	if point.HandlingPointID == "" || point.HandlingPointID != arg(target.Args, "handlingPointId") ||
		point.Name == "" || point.Region.Code == "" || point.Region.Name == "" || point.ItemStatus != "active" ||
		point.Availability != "ok" || channel == "" || channel != fact.Scope.Channel ||
		(fact.Scope.Region != "" && fact.Scope.Region != point.Region.Code && fact.Scope.Region != point.Region.Name) {
		return ""
	}
	if channel == "offline" && len(point.Entries.HandlingPlaces) == 0 ||
		channel != "offline" && len(point.Entries.OnlineUrls) == 0 {
		return ""
	}
	return fmt.Sprintf("历史入口回执核实的办理对象为%q，办理点 %s，区划%q（%s），发布版本 %s。当前所问业务的适用情形和入口需要重新核实。", point.Name, point.HandlingPointID, point.Region.Name, point.Region.Code, fact.ReleaseID)
}

// Only the dedicated result's model copy is scoped. Public source evidence
// remains available with its original payload and trace.
func (p proof) modelForBatch(call types.ToolCall) *types.ToolResult {
    t:=call.Target
    if t==nil || t.ToolName!="get_handling_entry" || call.Result==nil || !call.Result.Success {
        return ModelResult(call)
    }
    fact,ok:=published(call.Result)
    if !ok || fact.Status!="ok" { return ModelResult(call) }
    point:=fact.Data.HandlingPoint
    current:=p.point.HandlingPointID!="" && point.HandlingPointID==p.point.HandlingPointID &&
        arg(t.Args,"handlingPointId")==point.HandlingPointID && point.Region.Code==p.point.Region.Code &&
        fact.ReleaseID==p.release && fact.SourceRefs[0].SnapshotID==p.snapshot && fact.SourceRefs[0].MappingRevisionID==p.revision
    if current && (p.point.ObjectType=="item_implementation" || (p.office.directEntry && p.office.point==point.HandlingPointID) || p.verifiedOutcome!=""){ return call.Result }
    result:=*call.Result
    result.Output=fmt.Sprintf("本轮入口回执只核实了%q的总事项入口，区划%q，发布版本 %s。所问具体业务的适用入口尚未核实。不得推荐该总事项窗口办理具体业务或据此判断可办。群众可展开政务数据依据，或点选该办理点的查看办理入口。",point.Name,point.Region.Name,fact.ReleaseID)
    return &result
}
