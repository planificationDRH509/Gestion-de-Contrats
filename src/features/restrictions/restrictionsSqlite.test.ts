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

function request(role: string, rows?: unknown[]) {
  return new Promise<{ status: number; data: unknown }>((resolve, reject) => {
    const stream = new PassThrough();
    const req = stream as unknown as IncomingMessage;
    req.url = "/api/local/restrictions";
    req.method = rows ? "POST" : "GET";
    req.headers = { "x-operator-id": role, "x-operator-role": role };
    const response = {
      statusCode: 200, setHeader: () => {},
      end: (payload: string) => resolve({ status: response.statusCode, data: JSON.parse(payload) })
    };
    middleware(req, response as unknown as ServerResponse, reject);
    stream.end(rows ? JSON.stringify({ rows }) : undefined);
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
