import json
import subprocess
import sys

VERSION = "2026-07-28"
PREFIX = "io.modelcontextprotocol/"
TOOL = {
    "name": "lookup_order",
    "description": "Return the status of a demo bookstore order.",
    "inputSchema": {
        "type": "object",
        "properties": {"order_id": {"type": "string"}},
        "required": ["order_id"],
        "additionalProperties": False,
    },
}
CACHE = {"ttlMs": 0, "cacheScope": "private"}
ORDERS = {"B-17": "ready for pickup", "B-18": "paid"}


def tool_result(message, is_error=False):
    return {"content": [{"type": "text", "text": message}], "isError": is_error}


def handle(request):
    params = request.get("params", {})
    meta = params.get("_meta", {})
    version = meta.get(PREFIX + "protocolVersion")
    if not isinstance(version, str) or not isinstance(meta.get(PREFIX + "clientCapabilities"), dict):
        return {"error": {"code": -32602, "message": "Missing or invalid request metadata"}}
    if version != VERSION:
        return {"error": {"code": -32022, "message": "Unsupported protocol version",
                          "data": {"supported": [VERSION], "requested": version}}}

    method = request["method"]
    if method == "server/discover":
        data = {"supportedVersions": [VERSION], "capabilities": {"tools": {}}, **CACHE}
    elif method == "tools/list":
        data = {"tools": [TOOL], **CACHE}
    elif method == "tools/call":
        if params.get("name") != TOOL["name"]:
            return {"error": {"code": -32602, "message": "Unknown tool"}}
        args = params.get("arguments", {})
        if not isinstance(args, dict):
            return {"error": {"code": -32602, "message": "Arguments must be an object"}}
        if args.keys() != {"order_id"} or not isinstance(args["order_id"], str):
            data = tool_result("Expected exactly one string argument: order_id", is_error=True)
        elif args["order_id"] not in ORDERS:
            data = tool_result("Order not found", is_error=True)
        else:
            order_id = args["order_id"]
            data = tool_result(f"{order_id}: {ORDERS[order_id]}")
    else:
        return {"error": {"code": -32601, "message": "Unknown method"}}

    return {"result": {"resultType": "complete", **data, "_meta": {
        PREFIX + "serverInfo": {"name": "orders-lab", "version": "1.0.0"},
    }}}


def serve():
    for line in sys.stdin:
        request = json.loads(line)
        if "id" in request:
            envelope = {"jsonrpc": "2.0", "id": request["id"], **handle(request)}
            print(json.dumps(envelope), flush=True)


def run():
    def request(number, method, version=VERSION, **params):
        meta = {
            PREFIX + "protocolVersion": version,
            PREFIX + "clientCapabilities": {},
            PREFIX + "clientInfo": {"name": "lab-client", "version": "1.0.0"},
        }
        return {"jsonrpc": "2.0", "id": number, "method": method,
                "params": {"_meta": meta, **params}}

    def call(number, order_id):
        return request(number, "tools/call", name=TOOL["name"],
                       arguments={"order_id": order_id})

    requests = [
        request(1, "server/discover"),
        request(2, "tools/list"),
        call(3, "B-17"),
        call(4, 42),
        call(5, "B-99"),
        request(6, "tools/list", version="1900-01-01"),
        request(7, "tools/call", name="unknown", arguments={}),
    ]
    trace = subprocess.run(
        [sys.executable, __file__, "--server"],
        input="".join(json.dumps(message) + "\n" for message in requests),
        text=True, capture_output=True, check=True, timeout=5,
    )
    replies = [json.loads(line) for line in trace.stdout.splitlines()]
    assert [item["id"] for item in replies] == list(range(1, 8))
    assert replies[0]["result"]["supportedVersions"] == [VERSION]
    assert replies[1]["result"]["tools"] == [TOOL]
    assert replies[2]["result"]["content"][0]["text"] == "B-17: ready for pickup"
    assert replies[2]["result"]["isError"] is False
    assert all(replies[index]["result"]["isError"] for index in (3, 4))
    assert replies[5]["error"]["code"] == -32022
    assert replies[6]["error"]["code"] == -32602

    for sent, received in zip(requests, replies):
        print(f"> {json.dumps(sent)}")
        print(f"< {json.dumps(received)}")
    print("7 checks passed")


if __name__ == "__main__":
    serve() if sys.argv[1:] == ["--server"] else run()
