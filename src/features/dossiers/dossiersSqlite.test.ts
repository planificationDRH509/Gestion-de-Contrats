// @vitest-environment node
import { mkdtempSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import type { Connect, ViteDevServer } from "vite";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { localSqliteApiPlugin } from "../../../server/localSqliteApi";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
vi.mock("node:sqlite", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(import.meta.url)("node:sqlite");
});

const workspaceId = "workspace_default";
const file = join(mkdtempSync(join(tmpdir(), "contribution-dossiers-")), "fixture.sqlite");
const db = new DatabaseSync(file);
let middleware: Connect.NextHandleFunction;
let originalFolder: unknown;
let originalContract: unknown;

function request(path: string, body?: object, method = body ? "POST" : "GET", role = "agent") {
  return new Promise<{ status: number; data: unknown }>((resolve, reject) => {
    const stream = new PassThrough();
    const req = stream as unknown as IncomingMessage;
    req.url = (path.startsWith("/contracts/") ? "/api/local" : "/api/local/dossiers") + path;
    req.method = method;
    req.headers = { "x-operator-id": "test", "x-operator-role": role };
    const res = {
      statusCode: 200, setHeader: () => {},
      end: (payload: string) => resolve({ status: res.statusCode, data: JSON.parse(payload) })
    };
    middleware(req, res as unknown as ServerResponse, reject);
    stream.end(body ? JSON.stringify({ workspaceId, ...body }) : undefined);
  });
}

beforeAll(async () => {
  vi.stubEnv("CONTRIBUTION_SQLITE_PATH", file);
  // A pre-hierarchy database, including a linked contract. Never open the user's SQLite file.
  db.exec(`
    CREATE TABLE dossiers (
      id TEXT PRIMARY KEY, workspace_id TEXT, id_contrat TEXT, name TEXT, status TEXT,
      is_ephemeral INTEGER, priority TEXT, contract_target_count INTEGER, comment TEXT,
      deadline_date TEXT, focal_point TEXT, roadmap_sheet_number TEXT, default_duration_months INTEGER,
      created_at TEXT, updated_at TEXT, deleted_at TEXT, created_by TEXT
    );
    INSERT INTO dossiers VALUES ('root','workspace_default',NULL,'Ancien','active',0,'urgence',125,'Existant',
      '2026-12-31','Marie','FR-123',6,'2025-01-01','2025-02-02',NULL,'admin');
    CREATE TABLE contrat (
      id_contrat TEXT PRIMARY KEY, workspace_id TEXT, nif TEXT, dossier_id TEXT REFERENCES dossiers(id),
      titre TEXT, lieu_affectation TEXT, duree_contrat INTEGER, annee_fiscale TEXT, salaire_en_chiffre REAL,
      status TEXT, historique_saisie TEXT, created_at TEXT, updated_at TEXT, deleted_at TEXT, created_by TEXT,
      ministre_id TEXT, draft_id TEXT, commentaire TEXT, identifier_alerts TEXT, document_alerts TEXT
    );
    INSERT INTO contrat VALUES ('record','workspace_default','123-456-789-0','root','Agent','Nord',6,
      '2025-2026',36000,'signe','{}','2025-10-01','2025-10-02',NULL,'admin','bertrand-sinal',
      'contract-reference-v1','Initial','[]','[]');
  `);
  originalFolder = db.prepare("SELECT * FROM dossiers WHERE id = 'root'").get();
  originalContract = db.prepare("SELECT * FROM contrat WHERE id_contrat = 'record'").get();
  const configure = localSqliteApiPlugin().configureServer;
  if (typeof configure !== "function") throw new Error("API SQLite introuvable.");
  const use = vi.fn();
  configure.call({} as never, { middlewares: { use } } as unknown as ViteDevServer);
  middleware = use.mock.calls[0][0];
  await request("/root");
});
afterAll(() => { db.close(); vi.unstubAllEnvs(); });

function expectOriginalsPreserved() {
  expect(db.prepare("SELECT * FROM dossiers WHERE id = 'root'").get())
    .toEqual({ ...(originalFolder as object), parent_id: null, color: null });
  expect(db.prepare("SELECT * FROM contrat WHERE id_contrat = 'record'").get()).toEqual(originalContract);
}

it("adds nullable fields without rewriting existing folders or contracts", async () => {
  expect((await request("/root")).data).toMatchObject({ id: "root", parentId: null, color: null });
  expectOriginalsPreserved();
});

it("appends roadmap pages atomically, keeping dossier and contract rows untouched", async () => {
  const list = "/roadmaps/pages?workspaceId=" + workspaceId;
  const path = list + "&dossierId=root";
  const first = { id: "1", image: "/9j/4P/Z" };
  const second = { id: "2", image: "/9j/4f/Z" };
  expect((await request(path, { pages: [first] }, "POST", "reader")).status).toBe(403);
  expect((await request(path.replace(workspaceId, "other"), { pages: [first] })).status).toBe(404);
  expect((await request(path, { pages: [first, { id: "bad", image: "text" }] })).status).toBe(400);
  expect((await request(list)).data).toEqual([]);
  expect((await request(path, { pages: [first, second] })).status).toBe(200);
  expect((await request(path, { pages: [second] })).status).toBe(200);
  expect((await request(list)).data).toEqual([{ dossier_id: "root", id: "1" }, { dossier_id: "root", id: "2" }]);
  expect((await request(path + "&id=2", undefined, "GET", "reader")).data).toBe(second.image);
  expect((await request(path.replace(workspaceId, "other") + "&id=1")).status).toBe(404);
  expectOriginalsPreserved();
});

it("retains the hierarchy and color on reads and unrelated edits, and protects parents before detaching contracts", async () => {
  const child = { id: "child", name: "Nord", parentId: "root", color: "#4059ce" };
  expect((await request("", child)).data).toMatchObject(child);
  expect((await request("", { id: "leaf", name: "Cap", parentId: "child" })).status).toBe(200);
  expect((await request("/child", { status: "classified" }, "PATCH")).data).toMatchObject(child);
  expect((await request("/child", { color: "#087b71" }, "PATCH")).data)
    .toMatchObject({ color: "#087b71", status: "classified", parentId: "root" });
  expect((await request("?workspaceId=" + workspaceId)).data).toEqual(expect.arrayContaining([
    expect.objectContaining({ id: "child", parentId: "root", color: "#087b71" }),
    expect.objectContaining({ id: "leaf", parentId: "child" })
  ]));
  expect((await request("/delete", { id: "root" })).status).toBe(409);
  expect((await request("/delete", { id: "child" })).status).toBe(409);
  expect((await request("/root", { parentId: "leaf" }, "PATCH")).status).toBe(400);
  expect((await request("/child", { parentId: null }, "PATCH")).status).toBe(400);
  expect(() => db.exec("UPDATE dossiers SET deleted_at = '2026-01-01' WHERE id = 'root'")).toThrow(/sous-dossiers/);
  expect(() => db.exec("UPDATE dossiers SET parent_id = 'leaf' WHERE id = 'root'")).toThrow(/parent/);
  expectOriginalsPreserved();
});

it("rejects missing, deleted, cross-workspace and same-name different-parent links", async () => {
  expect((await request("", { name: "Autre", parentId: "missing" })).status).toBe(400);
  expect((await request("", { name: "Autre", parentId: "root", workspaceId: "workspace_mouvement" })).status).toBe(400);
  expect((await request("", { name: "Autre", color: "red" })).status).toBe(400);
  expect((await request("", { name: "Autre", id: "other" })).status).toBe(200);
  expect((await request("", { name: "ancien", parentId: "other" })).status).toBe(409);
  expect((await request("/delete", { id: "other" })).status).toBe(200);
  expect((await request("", { name: "Fantôme", parentId: "other" })).status).toBe(400);
  expectOriginalsPreserved();
});

it("stores each contract roadmap image once and validates the whole selection", async () => {
  db.exec("INSERT INTO contrat(id_contrat,workspace_id,draft_id,ministre_id) VALUES ('one','workspace_default','contract-reference-v1','bertrand-sinal'), ('two','workspace_default','contract-reference-v1','bertrand-sinal')");
  const url = "/contracts/roadmaps/pages?workspaceId=" + workspaceId;
  const pages = [{id:"p1",image:"/9j/4P/Z"}];
  const contractIds = ["one","two"];
  expect((await request(url,{pages,contractIds:["one","missing"]})).status).toBe(400);
  expect((await request(url,{pages,contractIds},"POST","reader")).status).toBe(403);
  expect((await request(url,{pages,contractIds})).status).toBe(200);
  expect((await request(url)).data).toEqual([{id:"p1",contract_ids:contractIds}]);
  expect((await request(url+"&id=p1")).data).toBe(pages[0].image);
  expect(db.prepare("SELECT count(*) AS n FROM contrat WHERE id_contrat IN ('one','two') AND dossier_id IS NULL").get()?.n).toBe(2);
  expectOriginalsPreserved();
});
