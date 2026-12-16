// @vitest-environment node
import { mkdtempSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import type { Connect, ViteDevServer } from "vite";
import { expect, it, vi } from "vitest";
import { localSqliteApiPlugin } from "../../../server/localSqliteApi";

vi.mock("node:sqlite", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(import.meta.url)("node:sqlite");
});

it("syncs personal magnets with SQLite and rejects writes based on stale revisions", async () => {
  vi.stubEnv("CONTRIBUTION_SQLITE_PATH", join(mkdtempSync(join(tmpdir(), "lot-magnets-")), "test.sqlite"));
  try {
    const configure = localSqliteApiPlugin().configureServer;
    if (typeof configure !== "function") throw new Error("Missing local API middleware");
    const use = vi.fn();
    configure.call({} as never, { middlewares: { use } } as unknown as ViteDevServer);
    const middleware = use.mock.calls[0][0] as Connect.NextHandleFunction;
    const request = (user: string, body?: unknown) => new Promise((resolve, reject) => {
      const stream = new PassThrough();
      const req = stream as unknown as IncomingMessage;
      req.url = "/api/local/lot-magnets?workspaceId=workspace_default&userId=" + user;
      req.method = body ? "POST" : "GET";
      req.headers = { "x-operator-id": user };
      const res = { setHeader: () => undefined, end: (payload: string) => resolve(JSON.parse(payload)) };
      middleware(req, res as unknown as ServerResponse, reject);
      stream.end(JSON.stringify(body));
    });
    const row = { fiscal_year: "2026-2027", revision: "v1", document: {
      ids: ["a", "b"], magnets: [{ id: "one", name: "Ouest", color: "#087e73", ids: ["a", "b"] }]
    } };
    expect(await request("u", row)).toBe(true);
    expect(await request("u")).toEqual([row]);
    expect(await request("other")).toEqual([]);
    expect(await request("u", row)).toBe(false);
    const cleared = { ...row, previous: "v1", revision: "v2", document: { ...row.document, magnets: [] } };
    expect(await request("u", cleared)).toBe(true);
    expect(await request("u", { ...row, previous: "v1" })).toBe(false);
    expect(await request("u")).toEqual([{ ...row, revision: "v2", document: cleared.document }]);
  } finally { vi.unstubAllEnvs(); }
});
