// @vitest-environment node
import { mkdtempSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import type { Connect, ViteDevServer } from "vite";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { localSqliteApiPlugin } from "../../../server/localSqliteApi";

vi.mock("node:sqlite", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(import.meta.url)("node:sqlite");
});

let middleware: Connect.NextHandleFunction;
beforeAll(() => {
  vi.stubEnv("CONTRIBUTION_SQLITE_PATH", join(mkdtempSync(join(tmpdir(), "restriction-test-")), "local.sqlite"));
  const configure = localSqliteApiPlugin().configureServer;
  if (typeof configure !== "function") throw new Error("API SQLite introuvable.");
  const use = vi.fn();
  configure.call({} as never, { middlewares: { use } } as unknown as ViteDevServer);
  middleware = use.mock.calls[0][0];
});
afterAll(() => vi.unstubAllEnvs());

function request(role: string, body?: unknown) {
  return new Promise<{ status: number; data: unknown }>((resolve, reject) => {
    const stream = new PassThrough();
    const req = stream as unknown as IncomingMessage;
    req.url = "/api/local/restrictions";
    req.method = body ? "POST" : "GET";
    req.headers = { "x-operator-id": role, "x-operator-role": role };
    const response = {
      statusCode: 200, setHeader: () => {},
      end: (payload: string) => resolve({ status: response.statusCode, data: JSON.parse(payload) })
    };
    middleware(req, response as unknown as ServerResponse, reject);
    stream.end(body ? JSON.stringify(Array.isArray(body) ? { rows: body } : body) : undefined);
  });
}

it("shares distinct NIF/category pairs, rolls back invalid batches and preserves the first entry on replay", async () => {
  const entry = { nif: "012-345-678-9", firstName: "Lise", lastName: "Jean", category: "Nomination en cours" };
  const second = { ...entry, category: "Bannissement" };
  expect((await request("agent", [entry, { ...second, nif: "123" }])).status).toBe(400);
  expect((await request("reader")).data).toEqual([]);
  expect((await request("agent", [entry, second])).data).toBe(2);
  expect((await request("admin", [{ ...second, category: "bannissement", lastName: "Autre" }])).data).toBe(0);
  expect((await request("reader", [entry])).status).toBe(403);
  expect((await request("reader")).data).toEqual([second, entry]);
});

it("reserves edits for administrators, rolls back conflicting batches and replays a deletion safely", async () => {
  const a = { nif: "987-654-321-0", lastName: "Jean", firstName: "Lise", category: "A" };
  const b = { ...a, category: "B" };
  const change = (id: string, items: unknown[]) => ({ id, kind: "change", items });
  const remove = change("delete-a", [{ before: a, after: null }]);
  expect((await request("agent", { id: "new-import", kind: "import", items: [a, b] })).data).toBe("ok");
  for (const role of ["agent", "reader", "controller"]) expect((await request(role, remove)).data).toBe("denied");
  expect((await request("admin", change("duplicate", [{ before: a, after: b }]))).data).toBe("conflict");
  expect((await request("admin", change("stale", [{ before: a, after: null }, { before: { ...b, lastName: "Autre" }, after: null }]))).data).toBe("conflict");
  expect((await request("reader")).data).toEqual(expect.arrayContaining([a, b]));
  expect((await request("admin", remove)).data).toBe("ok");
  await request("agent", [a]);
  expect((await request("admin", remove)).data).toBe("ok");
  expect((await request("reader")).data).toEqual(expect.arrayContaining([a, b]));
});
