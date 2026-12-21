// Shared helper for identifying the one MCP tool that requires human approval
// (submit_demo_application) across the live-SSE and history-replay derivation
// paths (design.md D6).
//
// ⚠️ Real-backend finding (not caught by earlier unit tests, which used
// invented fixture data): WeKnora registers MCP tools under a DERIVED name,
// not the raw name declared on the MCP server. `internal/agent/tools/mcp_tool.go`
// `MCPTool.Name()` builds `mcp_{sanitized_service_name}_{sanitized_tool_name}`
// — e.g. a service literally named "公积金 MCP" sanitizes (Chinese stripped,
// space -> underscore) to "_mcp", producing the real wire value
// "mcp__mcp_submit_demo_application", confirmed against a live Embed Channel
// response (test-report.md §5, 2026-08-20 run). This registered/prefixed name
// is what appears in `tool_result.data.tool_name` (live SSE) and
// `agent_steps[].tool_calls[].name` (history) — NOT the bare
// "submit_demo_application" declared in server.py.
//
// The one place that DOES carry the bare, undecorated name is
// `tool_approval_required.data.mcp_tool_name` (`internal/event/event_data.go`
// `MCPToolName string \`json:"mcp_tool_name"\`` — literally "name on MCP
// server"), so that check stays an exact match. Everywhere else, since the
// exact prefix depends on how the admin happened to name the MCP service in
// this tenant (not something the frontend's static runtime config tracks),
// match by suffix instead of hardcoding the full derived name.

export const GATED_MCP_TOOL_RAW_NAME = 'submit_demo_application'

/** True for the bare name (used by tool_approval_required.mcp_tool_name) or
 * WeKnora's derived `mcp_{service}_{tool}` registered name (used everywhere
 * tool_result/tool_calls report a tool_name). */
export function isGatedMcpTool(name: string | undefined | null): boolean {
  if (!name) return false
  return name === GATED_MCP_TOOL_RAW_NAME || name.endsWith(`_${GATED_MCP_TOOL_RAW_NAME}`)
}
