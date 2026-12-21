// Package guide limits the local anonymous guide to verified published facts.
package guide

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/Tencent/WeKnora/internal/agent/tools"
	"github.com/Tencent/WeKnora/internal/types"
)

const (
	channelID = "d998eb4f-1f27-4462-a826-3200a1115bf7"
	agentID   = "d2eec70b-e9a6-460f-857b-0cb805f4b528"
	serviceID = "9b908b62-7b2e-4d86-a3de-ad030f865ee1"
	sourceID  = "huangling-outcome-local"
)

// selection reads only the two existing explicit public guide message formats.
// A raw place mention, an old turn or an address in a tool result is not a selection.
type selection struct { name, code, point string; directEntry bool }

func selectedOffice(message string) selection {
	if split := strings.LastIndexByte(message, '\n'); split >= 0 {
		line := message[split+1:]
		if name, ok := strings.CutPrefix(line, "我选择在"); ok {
			if name, ok = strings.CutSuffix(name, "办理。"); ok && name != "" {
				return selection{name: name}
			}
		}
	}

	if rest, ok := strings.CutPrefix(message, "我选择在"); ok {
		name, original, ok := strings.Cut(rest, "办理。\n请接着回答我的原问题，沿用我已说明的办理用途：\n")
		if ok && name != "" && original != "" {
			return selection{name: name}
		}
	}
	rest, ok := strings.CutPrefix(message, "办理区划：")
	if !ok {
		return selection{}
	}
	name, rest, ok := strings.Cut(rest, "（")
	if !ok {
		return selection{}
	}
	code, rest, ok := strings.Cut(rest, "）。事项：")
	if !ok {
		return selection{}
	}
	_, rest, ok = strings.Cut(rest, "（办理点 ")
	if !ok {
		return selection{}
	}
	point, action, ok := strings.Cut(rest, "）。")
	if !ok || name == "" || code == "" || point == "" {
		return selection{}
	}
	return selection{name: name, code: code, point: point, directEntry: action == "查看办理入口"}
}

func NewRoundGuard(ctx context.Context, tenant uint64, agent, session string, services []string, query string) tools.MCPRoundGuard {
	principal, ok := types.PrincipalFromContext(ctx)
	if !ok || tenant != 10000 || session == "" || principal != types.EmbedSessionPrincipal(tenant, channelID, session) || agent != agentID || len(services) != 1 || services[0] != serviceID {
		return nil
	}
	chosen := selectedOffice(query)
	return func(previous []types.AgentStep) tools.MCPBatch {
		facts := proof{office: chosen}
		for _, s := range previous {
			facts.observe(s.ToolCalls)
		}
		check := func(_ context.Context, service, name string, raw json.RawMessage) (*types.ToolResult, error) {
			if service != serviceID {
				return nil, nil
			}
			var a map[string]any
			if json.Unmarshal(raw, &a) == nil && facts.allows(name, a) {
				return nil, nil
			}
			reason := "参数与该办理点当前已发布的对象类型、区划或版本不匹配，请复核已有回执。"
			switch {
			case chosen.name == "":
				reason = "本轮未确认实际办理地。只有用途明确时才能搜索候选，不能把就医地或唯一候选当办理地。"
			case name == "search_handleable" && arg(a, "regionHint") != "" && arg(a, "regionHint") != chosen.name && arg(a, "regionHint") != chosen.code:
				reason = "请把本条消息中群众选择的办理地原文作为 regionHint 重新搜索，不要改写地名或追加行政区划后缀。"
			case facts.point.HandlingPointID == "":
				reason = "群众已在本条消息选择办理地，不必再问地点。请先在本轮单独调用 search_handleable 核实该地的当前发布办理点。"
			case name == "query_ontology_graph":
				reason = "这个中心不属于本轮已核实的对象。先从本轮刚返回的办理点查图，再沿已返回的实际关系继续。"
			case name == "list_materials":
				reason = facts.materialStep()
			}
			return &types.ToolResult{Error: "本次查询未执行。" + reason}, nil
		}
        return tools.MCPBatch{Check:check, ModelView:facts.modelForBatch}
	}
}

type receipt struct {
	Status, ReleaseID string
	Scope             struct{ SourceID, Region, Channel string }
	SourceRefs        []struct{ SourceID, SnapshotID, MappingRevisionID string }
	Data              struct {
		HandlingPoint struct {
			candidate
			Entries struct {
				HandlingPlaces []json.RawMessage
				OnlineUrls     map[string]json.RawMessage
			}
		}
		Candidates []candidate
		Target struct {ObjectID string}
        Materials []struct {ScopeLevel, OwnerObjectID string}
        CenterID   string
		Nodes      []struct{ ObjectID, ObjectType, Status string }
		Edges      []struct{ From, To, Type string }
	}
}
type candidate struct {
	Name, HandlingPointID, StandardObjectID, ObjectType, ItemStatus, Availability string
	Region                                                                        struct{ Name, Code string }
}
type proof struct {
	office                      selection
	point                       candidate
	release, snapshot, revision string
	linked                      map[string]string
    verifiedOutcome string
}

func arg(a map[string]any, key string) string { s, _ := a[key].(string); return strings.TrimSpace(s) }

// After a premature request, point the agent to the missing link evidenced by
// this turn. A point graph alone does not establish that an outcome is absent.
func (p proof) materialStep() string {
	hasQuestion := false
	for _, kind := range p.linked {
		if kind == "guide_outcome" {
			return "本轮已核实发布情形。请从返回的实际情形中核对当前用途，匹配时把其 selectedOutcomeId 与当前办理点、区划、expectedReleaseId 一起传入材料查询。"
		}
		hasQuestion = hasQuestion || kind == "guide_question"
	}
	if hasQuestion {
		return "当前办理点图已返回发布问题。请用与当前用途相关的 guide_question 的 objectId 作为图谱中心查两跳，按 has_option 和 from_option 核实情形后续查材料。仅查过办理点图尚不足以判断有无适用情形。"
	}
	return "请先以本轮发布办理点为中心查图，依据已返回的问题和选项核实当前用途的情形。"
}

func (p proof) allows(name string, a map[string]any) bool {
	if name == "search_handleable" {
		hint := arg(a, "regionHint")
		return arg(a, "query") != "" && (hint == "" || hint == p.office.name || hint == p.office.code || (p.point.HandlingPointID != "" && hint == p.point.Region.Code))
	}
	id := p.point.HandlingPointID
	if id == "" {
		return false
	}
	if v := arg(a, "region"); v != "" && v != p.point.Region.Name && v != p.point.Region.Code {
		return false
	}
	if v := arg(a, "expectedReleaseId"); v != "" && v != p.release {
		return false
	}
	switch name {
	case "get_scene":
		return p.point.ObjectType == "scene_implementation" && p.point.StandardObjectID != "" && arg(a, "sceneId") == p.point.StandardObjectID
	case "get_item":
		t := p.linked[arg(a, "itemId")]
		return t == "item" || t == "item_implementation"
	case "query_ontology_graph":
		return p.linked[arg(a, "objectId")] != ""
	case "get_handling_entry":
		return arg(a, "handlingPointId") == id && arg(a, "channel") != ""
	case "list_materials":
		return arg(a, "handlingPointId") == id && arg(a, "region") == p.point.Region.Code && arg(a, "expectedReleaseId") == p.release && p.linked[arg(a, "selectedOutcomeId")] == "guide_outcome"
	}
	return false
}
func published(result *types.ToolResult) (receipt, bool) {
	var f receipt
	if result == nil || !result.Success {
		return f, false
	}
	raw, err := json.Marshal(result.Data["structured_content"])
	if result.Data["structured_content"] == nil {
		// Higress may carry the same released JSON as an MCP text item.
		// Read the actual data envelope, never the model-visible output string.
		var items []struct{ Type, Text string }
		b, e := json.Marshal(result.Data["content_items"])
		if e != nil || json.Unmarshal(b, &items) != nil {
			return f, false
		}
		raw = nil
		for _, item := range items {
			if item.Type == "text" {
				raw = []byte(item.Text)
				break
			}
		}
	}
	if err != nil || json.Unmarshal(raw, &f) != nil || f.Scope.SourceID != sourceID || f.ReleaseID == "" || len(f.SourceRefs) == 0 {
		return f, false
	}
	ref := f.SourceRefs[0]
	if ref.SnapshotID == "" || ref.MappingRevisionID == "" {
		return f, false
	}
	for _, r := range f.SourceRefs {
		if r.SourceID != sourceID || r.SnapshotID != ref.SnapshotID || r.MappingRevisionID != ref.MappingRevisionID {
			return f, false
		}
	}
	return f, true
}
func (p proof) verifiedPoint(r receipt, hint string) proof {
	next := proof{office: p.office}
	if p.office.name == "" || r.Status != "ok" || hint != r.Scope.Region {
		return next
	}
	var c candidate
	for _, option := range r.Data.Candidates {
		if option.ItemStatus != "active" || option.Availability != "ok" || option.HandlingPointID == "" ||
			option.Region.Name != p.office.name || option.Region.Code == "" {
			continue
		}
		if (p.office.code != "" && p.office.code != option.Region.Code) ||
			(p.office.point != "" && p.office.point != option.HandlingPointID) ||
			(hint != "" && hint != option.Region.Name && hint != option.Region.Code) {
			continue
		}
		if c.HandlingPointID != "" && c != option {
			return next
		}
		c = option
	}
	if c.HandlingPointID == "" {
		return next
	}
	ref := r.SourceRefs[0]
	next.point, next.release, next.snapshot, next.revision = c, r.ReleaseID, ref.SnapshotID, ref.MappingRevisionID
	next.linked = map[string]string{c.HandlingPointID: c.ObjectType}
	if c.StandardObjectID != "" {
		switch c.ObjectType {
		case "scene_implementation":
			next.linked[c.StandardObjectID] = "scene"
		case "item_implementation":
			next.linked[c.StandardObjectID] = "item"
		}
	}
	return next
}
func (p proof) samePoint(q proof) bool {
	return p.point == q.point && p.release == q.release && p.snapshot == q.snapshot && p.revision == q.revision
}
func (p *proof) observe(calls []types.ToolCall) {
	// Evaluate every member against the preceding batch. Only after that can
	// the returned point or graph become evidence for the next model iteration.
	var next *proof
	var graphs []receipt
    outcome := ""
	for _, call := range calls {
		t := call.Target
		if t == nil || (t.ToolName != "search_handleable" && t.ToolName != "query_ontology_graph" && t.ToolName != "list_materials") || !p.allows(t.ToolName, t.Args) {
			continue
		}
		f, ok := published(call.Result)
		if !ok {
			if t.ToolName == "search_handleable" && call.Result != nil && call.Result.Success {
				next = &proof{office: p.office}
			}
			continue
		}
		if t.ToolName == "search_handleable" {
			found := p.verifiedPoint(f, arg(t.Args, "regionHint"))
			if next != nil && !next.samePoint(found) {
				found = proof{office: p.office}
			}
			next = &found
		} else if f.Status == "ok" && f.ReleaseID == p.release && f.SourceRefs[0].SnapshotID == p.snapshot && f.SourceRefs[0].MappingRevisionID == p.revision && (f.Scope.Region == "" || f.Scope.Region == p.point.Region.Code || f.Scope.Region == p.point.Region.Name) {
            if t.ToolName == "query_ontology_graph" && f.Data.CenterID == arg(t.Args,"objectId") {
                graphs=append(graphs,f)
                if p.linked[f.Data.CenterID]=="guide_outcome" {
                    for _,node:=range f.Data.Nodes {
                        if node.ObjectID==f.Data.CenterID && node.ObjectType=="guide_outcome" && (node.Status=="" || node.Status=="active"){outcome=node.ObjectID; break}
                    }
                }
            }
            if t.ToolName=="list_materials" && f.Data.Target.ObjectID==p.point.HandlingPointID && f.Scope.Region==p.point.Region.Code {
                id:=arg(t.Args,"selectedOutcomeId")
                for _,m:=range f.Data.Materials {
                    if m.ScopeLevel!="outcome" {continue}
                    if m.OwnerObjectID!=id {outcome="";break}
                    outcome=id
                }
            }
        }
	}
	if next != nil && !p.samePoint(*next) {
		*p = *next
		return
	}
	if outcome!="" { p.verifiedOutcome=outcome }
	for _, f := range graphs {
		p.linkGraph(f)
	}
}

// Follow the published edge direction and object types. Unrelated nodes in
// the same response cannot authorize materials.
func (p *proof) linkGraph(r receipt) {
	kinds := make(map[string]string, len(r.Data.Nodes))
	for _, n := range r.Data.Nodes {
		if n.ObjectID != "" && (n.Status == "" || n.Status == "active") {
			kinds[n.ObjectID] = n.ObjectType
		}
	}
	for _, kind := range []string{"uses_tree", "question_of_tree", "has_option", "from_option", "joint_item_impl", "implements"} {
		for _, e := range r.Data.Edges {
			if e.Type != kind {
				continue
			}
			from, to := p.linked[e.From], p.linked[e.To]
			switch {
			case kind == "uses_tree" && e.From == p.point.HandlingPointID && kinds[e.To] == "guide_tree":
				p.linked[e.To] = "guide_tree"
			case kind == "question_of_tree" && to == "guide_tree" && kinds[e.From] == "guide_question":
				p.linked[e.From] = "guide_question"
			case kind == "has_option" && from == "guide_question" && kinds[e.To] == "guide_option":
				p.linked[e.To] = "guide_option"
			case kind == "from_option" && to == "guide_option" && kinds[e.From] == "guide_outcome":
				p.linked[e.From] = "guide_outcome"
			case kind == "joint_item_impl" && e.From == p.point.HandlingPointID && kinds[e.To] == "item_implementation":
				p.linked[e.To] = "item_implementation"
			case kind == "implements" && from == "item_implementation" && kinds[e.To] == "item":
				p.linked[e.To] = "item"
			}
		}
	}
}
