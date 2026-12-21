"""Small, deterministic synthetic publications shared by all six tools."""
from datetime import datetime, timezone
from uuid import uuid4

from contract import TARGETS

SOURCE = "w1-synthetic-source"
STATES = ("A", "B", "suspended", "unavailable")
REGIONS = {"01": {"code": "990101", "name": "测试办理区划", "level": "county"},
           "02": {"code": "990102", "name": "第二测试区划", "level": "county"}}
SERVICES = {"med": ("就医费用报销一件事", "费用报销", ("报销", "就医", "看病")),
            "dis": ("残疾人服务一件事", "辅助服务", ("残疾", "残障", "助残"))}
MESSAGES = {"ok": "已查到发布事实", "no_match": "未找到匹配的已发布事实", "not_found": "未找到匹配的已发布对象",
            "needs_clarification": "找到多个办理地区，请确认办理地", "suspended": "该办理点已暂停",
            "entry_unavailable": "指定渠道未发布可用入口"}


def stamp():
    return datetime.now(timezone.utc).isoformat()


def trace():
    return uuid4().hex


class Publication:
    def __init__(self, state):
        self.release = {"A": "V11", "B": "V12", "suspended": "V13"}[state]
        self.nodes, self.edges, self.points, self.rows = {}, [], {}, {}
        for group, (scene_name, item_name, _) in SERVICES.items():
            scene, item = group + "-scene", group + "-item"
            self.node(scene, "scene", scene_name)
            self.node(item, "item", item_name)
            for district in (("01",) if group == "med" else ("01", "02")):
                region = REGIONS[district]
                point, child = scene + "-" + district, item + "-" + district
                self.node(point, "scene_implementation", scene_name)
                self.node(child, "item_implementation", item_name)
                for oid, standard in ((point, scene), (child, item)):
                    self.points[oid] = (standard, region, "suspended" if state == "suspended" and group == "med" else "active")
                self.edge(point, "scene_impl_of", scene)
                self.edge(child, "implements", item)
                self.edge(point, "joint_item_impl", child)
                name, copies = ("模拟材料乙", 2) if state == "B" else ("模拟材料甲", 1)
                if group == "dis":
                    name, copies = "模拟辅助服务说明", 1
                req, mat = child + "-requirement", child + "-material"
                self.node(req, "material_requirement", "测试材料要求")
                self.node(mat, "material", name)
                self.edge(req, "required_by_item_impl", child)
                self.edge(req, "requires_material", mat)
                self.rows[child] = {"requirementId": req, "ownerObjectId": child, "ownerObjectName": item_name,
                                    "scopeLevel": "item", "materialId": mat, "materialCode": mat, "materialName": name,
                                    "form": "原件", "necessity": True, "copies": {"originalCopies": copies}}
        self.refs = set()

    def node(self, oid, kind, name):
        self.nodes[oid] = {"objectId": oid, "objectType": kind, "name": name}

    def edge(self, origin, relation, dest):
        self.edges.append({"id": origin + "/" + relation + "/" + dest, "type": relation, "label": relation,
                           "from": origin, "to": dest, "group": self.group(dest)})

    def group(self, oid):
        kind = self.nodes[oid]["objectType"]
        if kind in ("scene", "item"):
            return "standard"
        return kind if kind in ("scene_implementation", "item_implementation", "material") else "support"

    def describe(self, oid):
        self.refs.add(oid)
        return dict(self.nodes[oid])

    def belongs(self, oid, region):
        return not region or region in (self.points[oid][1]["code"], self.points[oid][1]["name"])

    def point(self, oid, channel=None, detail=True):
        standard, region, status = self.points[oid]
        availability = "ok" if channel in (None, "online", "pc") else "entry_unavailable"
        if status != "active":
            availability = status
        row = dict(self.describe(oid), handlingPointId=oid, region=region, itemStatus=status, availability=availability)
        actions = []
        if status == "active" and not oid.endswith("-02"):
            actions = [{"actionId": "test-apply", "name": "申请办理（说明）", "mcpTool": "synthetic_apply",
                        "sideEffect": "write", "requiresConfirmation": True, "presetParams": {"matter": standard},
                        "requiredUserInputs": [{"name": "applicationNote", "label": "申报说明", "type": "text", "required": True}]}]
        if detail:
            row["actions"] = actions
            if availability == "ok":
                row["entries"] = {"onlineUrls": {"pc": "https://example.invalid/service/" + oid}}
        elif availability == "ok":
            row.update(standardObjectId=standard, hasActions=bool(actions))
        return row

    def search(self, args):
        query, region = args["query"].strip(), args.get("regionHint")
        candidates, blocked = [], []
        for oid, (standard, _, _) in self.points.items():
            kind = standard.split("-")[0]
            name, item, aliases = SERVICES[kind]
            wanted = (name in query or query in name or any(k in query for k in aliases)) if standard.endswith("scene") else query == item
            if not wanted or not self.belongs(oid, region):
                continue
            row = self.point(oid, detail=False)
            self.describe(standard)
            (candidates if row["availability"] == "ok" else blocked).append(row)
        if not candidates and not blocked:
            return "no_match", {}
        limit = args.get("limit", 5)
        data = {"candidates": candidates[:limit], "unavailableMatches": blocked[:limit], "candidateCount": len(candidates)}
        if not candidates:
            return "suspended", data
        regions = {p["region"]["code"] for p in candidates}
        return ("needs_clarification" if len(regions) > 1 else "ok"), data

    def detail(self, oid, kind, args):
        obj = self.nodes.get(oid, {})
        if obj.get("objectType") == "item_implementation" and kind == "item" and self.belongs(oid, args.get("region")):
            point = self.point(oid, args.get("channel"))
            return point["availability"], {"item": point}
        if obj.get("objectType") != kind:
            return "no_match", {}
        implementations = [self.point(p, args.get("channel")) for p, (standard, _, _) in self.points.items()
                           if standard == oid and self.belongs(p, args.get("region"))]
        data = {kind: self.describe(oid), "implementations": implementations}
        if kind == "scene":
            data["includedItems"] = [self.describe(oid.replace("-scene", "-item"))]
        if not implementations:
            return "no_match", data
        states = {p["availability"] for p in implementations}
        return (next(iter(states)) if len(states) == 1 else "ok"), data

    def materials(self, args):
        key = next(k for k in TARGETS if k in args)
        oid = args[key]
        allowed = {"handlingPointId": ("scene_implementation", "item_implementation"), "sceneId": ("scene",), "itemId": ("item",)}
        if self.nodes.get(oid, {}).get("objectType") not in allowed[key]:
            return "not_found", {}
        points = [p for p, (std, _, _) in self.points.items() if (oid == p or oid == std) and self.belongs(p, args.get("region"))]
        if not points:
            return "not_found", {}
        rows = [self.rows[p.replace("-scene-", "-item-")] for p in points]
        for row in rows:
            self.refs.update((row["requirementId"], row["ownerObjectId"], row["materialId"]))
        return "ok", {"target": self.describe(oid), "materials": rows}

    def graph(self, args):
        center, depth = args["objectId"], args.get("depth", 1)
        if center not in self.nodes:
            return "not_found", {}
        visited, frontier, edges = {center}, {center}, {}
        allowed = args.get("relationTypes", [])
        for _ in range(depth):
            layer = set()
            for edge in self.edges:
                endpoints = {edge["from"], edge["to"]}
                if frontier & endpoints and (not allowed or edge["type"] in allowed):
                    edges[edge["id"]] = edge
                    layer.update(endpoints)
            frontier = layer - visited
            visited.update(layer)
        nodes = []
        for oid in sorted(visited):
            node = dict(self.describe(oid), group=self.group(oid), properties={"name": self.nodes[oid]["name"]})
            if oid in self.points:
                point = self.point(oid)
                node.update(region=point["region"], status=point["itemStatus"], actions=point["actions"])
            nodes.append(node)
        self.refs.update(edges)
        return "ok", {"centerId": center, "depth": depth, "nodes": nodes, "edges": list(edges.values()), "truncated": False}

    def query(self, name, args, trace_id):
        if name == "search_handleable":
            status, data = self.search(args)
        elif name in ("get_scene", "get_item"):
            kind = name[4:]
            status, data = self.detail(args[kind + "Id"], kind, args)
        elif name == "get_handling_entry":
            oid = args["handlingPointId"]
            if oid in self.points:
                row = self.point(oid, args["channel"])
                row["standard"] = self.describe(self.points[oid][0])
                status, data = row["availability"], {"handlingPoint": row}
            else:
                status, data = "no_match", {}
        elif name == "list_materials":
            status, data = self.materials(args)
        else:
            status, data = self.graph(args)
        region = args.get("region", args.get("regionHint"))
        refs = [{"sourceId": SOURCE, "snapshotId": "snapshot-" + self.release, "mappingRevisionId": "test-mapping",
                 "sourceVersion": self.release, "objectId": ref if ref in self.nodes else None,
                 "relationId": None if ref in self.nodes else ref} for ref in sorted(self.refs)]
        return {"status": status, "message": MESSAGES[status], "releaseId": self.release, "data": data,
                "scope": {"sourceId": SOURCE, "region": region, "channel": args.get("channel")},
                "sourceRefs": refs, "observedAt": stamp(), "traceId": trace_id}
