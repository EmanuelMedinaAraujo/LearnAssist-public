import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

export interface FakeS3 {
  url: string;
  objects: Map<string, Buffer>;
  vectors: Map<string, { vector: number[]; doc: string }>;
  queries: string[][];
  fail: Set<string>;
  slow: Map<string, number>;
  gets: string[];
  stallBody: boolean;
  interruptPut?: () => Promise<unknown>;
  beforeQuery?: () => Promise<unknown>;
  close(): void;
}

const cosineDistance = (a: number[], b: number[]) => 1 - a.reduce((s, x, i) => s + x * b[i], 0) / (Math.hypot(...a) * Math.hypot(...b) || 1);
const xml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");

export async function fakeS3(): Promise<FakeS3> {
  const objects: FakeS3["objects"] = new Map();
  const vectors: FakeS3["vectors"] = new Map();
  const queries: string[][] = [];
  const fail = new Set<string>();
  const slow = new Map<string, number>();
  let fake: FakeS3;
  const server = createServer(async (req, res) => {
    const parts: Buffer[] = [];
    for await (const c of req) parts.push(c);
    const body = Buffer.concat(parts);
    const url = new URL(req.url!, "http://fake");
    const send = (status: number, payload: string | Buffer = "", type = "application/xml") => (res.writeHead(status, { "content-type": type }), res.end(payload));
    const json = (o: unknown) => send(200, JSON.stringify(o), "application/json");
    const op = url.pathname.slice(1);
    const failed = (name: string) => {
      if (!fail.has(name)) return false;
      if (name.endsWith("Vectors")) send(400, JSON.stringify({ message: `${name} down` }), "application/json");
      else send(400, `<Error><Code>InvalidRequest</Code><Message>${name} down</Message></Error>`);
      return true;
    };

    if (req.method === "POST" && /^(Put|Query|Delete)Vectors$/.test(op)) {
      if (failed(op)) return;
      const input = JSON.parse(body.toString());
      if ((input.vectors ?? input.keys)?.length > 500) return send(400, JSON.stringify({ message: "at most 500 vectors per call" }), "application/json");
      if (input.topK > 100) return send(400, JSON.stringify({ message: "at most 100 results per page" }), "application/json");
      if (op === "PutVectors") {
        const interrupt = fake.interruptPut;
        await interrupt?.();
        for (const v of input.vectors) vectors.set(v.key, { vector: v.data.float32, doc: v.metadata.doc_id });
        return interrupt ? send(400, JSON.stringify({ message: "PutVectors interrupted" }), "application/json") : json({});
      }
      if (op === "DeleteVectors") {
        for (const k of input.keys) vectors.delete(k);
        return json({});
      }
      const docs: string[] = input.filter.doc_id.$in;
      if (docs.length > 100) return send(400, JSON.stringify({ message: "Filter must have at most 100 constraints" }), "application/json");
      queries.push(docs);
      const before = fake.beforeQuery;
      fake.beforeQuery = undefined;
      await before?.();
      const found = [...vectors]
        .filter(([, v]) => docs.includes(v.doc))
        .map(([key, v]) => ({ key, distance: cosineDistance(input.queryVector.float32, v.vector) }))
        .sort((a, b) => a.distance - b.distance)
        .slice(0, input.topK);
      return json({ vectors: found, distanceMetric: "cosine" });
    }

    const [, , ...rest] = url.pathname.split("/");
    const key = decodeURIComponent(rest.join("/"));
    if (req.method === "PUT") {
      if (failed("PutObject")) return;
      objects.set(key, body);
      return send(200);
    }
    if (req.method === "POST" && url.searchParams.has("delete")) {
      for (const m of body.toString().matchAll(/<Key>([^<]*)<\/Key>/g)) objects.delete(m[1]);
      return send(200, "<DeleteResult/>");
    }
    if (url.searchParams.get("list-type") === "2") {
      const prefix = url.searchParams.get("prefix") ?? "";
      const keys = [...objects.keys()].filter((k) => k.startsWith(prefix));
      return send(200, `<ListBucketResult><KeyCount>${keys.length}</KeyCount>${keys.map((k) => `<Contents><Key>${xml(k)}</Key></Contents>`).join("")}</ListBucketResult>`);
    }
    fake.gets.push(key);
    if (failed("GetObject")) return;
    if (slow.has("GetObject")) await new Promise((r) => setTimeout(r, slow.get("GetObject")).unref());
    const found = objects.get(key);
    if (found && fake.stallBody) return void (res.writeHead(200, { "content-length": found.length }), res.write(found.subarray(0, 16)));
    return found ? send(200, found, "application/octet-stream") : send(404, "<Error><Code>NoSuchKey</Code><Message>missing</Message></Error>");
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  fake = { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, objects, vectors, queries, fail, slow, gets: [], stallBody: false, close: () => (server.close(), server.closeAllConnections()) };
  return fake;
}
