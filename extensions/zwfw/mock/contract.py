"""Model-facing schema from the six published-fact queries. The service owns sourceId."""
CHANNELS = ["online", "offline", "pc", "mobile", "wechat", "alipay"]


def string(label, size=512):
    return {"type": "string", "description": label, "minLength": 1, "maxLength": size}


fields = {
    "query": string("事项名称或意图", 120),
    "regionHint": string("办理区划代码或名称", 60),
    "region": string("办理区划代码或名称", 60),
    "limit": {"type": "integer", "description": "最大候选数", "minimum": 1, "maximum": 20, "default": 5},
    "handlingPointId": string("区划实施对象 ID，以查询返回为准"),
    "itemId": string("标准事项或区划实施事项 ID"),
    "sceneId": string("标准一件事 ID"),
    "objectId": string("已发布中心对象 ID"),
    "channel": dict(string("办理渠道", 12), enum=CHANNELS),
    "depth": {"type": "integer", "description": "关系跳数", "minimum": 1, "maximum": 2, "default": 1},
    "relationTypes": {"type": "array", "description": "筛选有向关系类型", "maxItems": 20,
                      "items": {"type": "string", "minLength": 1}},
}
TARGETS = ("handlingPointId", "sceneId", "itemId")


def tool(name, description, required, optional=()):
    schema = {"type": "object", "additionalProperties": False, "required": list(required),
              "properties": {k: fields[k] for k in (*required, *optional)}}
    if name == "list_materials":
        schema["oneOf"] = [{"required": [k]} for k in TARGETS]
    return {"name": name, "description": description, "inputSchema": schema,
            "annotations": {"readOnlyHint": True, "destructiveHint": False, "idempotentHint": True}}


TOOLS = [
    tool("search_handleable", "按事项名称和办理区划查询已发布候选、区划与状态。", ("query",), ("regionHint", "limit")),
    tool("get_scene", "按标准一件事 ID 查询实施点及联办事项。", ("sceneId",), ("region",)),
    tool("get_item", "按事项 ID 查询已发布详情、状态和区划实施信息。", ("itemId",), ("region", "channel")),
    tool("get_handling_entry", "按实施点 ID 和渠道查询已发布办理入口与状态。", ("handlingPointId", "channel")),
    tool("list_materials", "按且仅按一个实施点、标准一件事或事项 ID 查询已发布材料、形式和份数。", (), (*TARGETS, "region")),
    tool("query_ontology_graph", "按对象 ID 查询已发布的一至两跳有向关系，可筛选关系类型。", ("objectId",), ("depth", "relationTypes")),
]
SCHEMAS = {t["name"]: t["inputSchema"] for t in TOOLS}


def validate_arguments(name, args):
    schema = SCHEMAS[name]
    if not isinstance(args, dict) or set(args) - schema["properties"].keys() or set(schema["required"]) - args.keys():
        raise ValueError("参数名称或必填项不符合工具目录")
    if name == "list_materials" and sum(k in args for k in TARGETS) != 1:
        raise ValueError("材料查询须给出一个目标 ID")
    for key, value in args.items():
        f = schema["properties"][key]
        if f["type"] == "string":
            valid = isinstance(value, str) and bool(value.strip()) and len(value) <= f["maxLength"]
            if valid and "enum" in f:
                valid = value in f["enum"]
        elif f["type"] == "integer":
            valid = type(value) is int and f["minimum"] <= value <= f["maximum"]
        else:
            valid = isinstance(value, list) and len(value) <= f["maxItems"] and all(isinstance(v, str) and v.strip() for v in value)
        if not valid:
            raise ValueError("参数不符合工具目录：" + key)
