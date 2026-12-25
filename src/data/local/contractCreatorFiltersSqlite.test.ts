// @vitest-environment node
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { createRequire } from "node:module";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Connect, ViteDevServer } from "vite";
import { expect, it, vi } from "vitest";
import { localSqliteApiPlugin } from "../../../server/localSqliteApi";
import type { ContractListResult } from "../types";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
vi.mock("node:sqlite", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(import.meta.url)("node:sqlite");
});

it("filters SQLite contracts by creators and dossiers before counting and paginating", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "contribution-creators-")), "test.sqlite");
  vi.stubEnv("CONTRIBUTION_SQLITE_PATH", file);
  try {
    const configure = localSqliteApiPlugin().configureServer;
    if (typeof configure !== "function") throw new Error("Missing local API middleware");
    const use = vi.fn();
    configure.call({} as never, { middlewares: { use } } as unknown as ViteDevServer);
    const middleware = use.mock.calls[0][0] as Connect.NextHandleFunction;
    const request = (path: string, body?: unknown, method = body === undefined ? "GET" : "POST") => new Promise<ContractListResult>((resolve, reject) => {
      const stream = new PassThrough();
      const req = stream as unknown as IncomingMessage;
      req.url = `/api/local${path}`;
      req.method = method;
      req.headers = { "x-operator-role": "admin" };
      const response = {
        statusCode: 200, headersSent: false, setHeader: () => undefined,
        end: (payload: string) => resolve(JSON.parse(payload))
      };
      middleware(req, response as unknown as ServerResponse, reject);
      stream.end(body === undefined ? undefined : JSON.stringify(body));
    });
    await request("/workspaces");
    const db = new DatabaseSync(file);
    try {
      const person = db.prepare(`INSERT INTO identification(nif,nom,prenom,sexe,adresse,workspace_id,created_at,updated_at)
        VALUES(?, 'LOUIS', 'Jean', 'Homme', 'Delmas', 'workspace_default', '2026-01-01', '2026-01-01')`);
      const contract = db.prepare(`INSERT INTO contrat(id_contrat,nif,duree_contrat,annee_fiscale,salaire_en_chiffre,titre,
        lieu_affectation,historique_saisie,workspace_id,status,created_at,updated_at,created_by,ministre_id,draft_id)
        VALUES(?, ?, 6, '2025-2026', 30000, 'Analyste', 'Direction', '{}', 'workspace_default', ?, '2026-01-01', '2026-01-01', ?, 'bertrand-sinal','contract-reference-v1')`);
      ["me", "alice", "bob", "bob", null].forEach((creator, index) => {
        person.run(`person-${index}`);
        contract.run(`contract-${index}`, `person-${index}`, index === 3 ? "signe" : "saisie", creator);
      });
      const params = { workspaceId: "workspace_default", createdByIds: ["alice", "bob"], status: "saisie", durations: [6], fiscalYear: "2025-2026", query: "Jean", pageSize: 1, page: 2 };
      const result = await request("/contracts/list", params);
      expect(result.total).toBe(2);
      expect(result.items.map(item => item.id)).toEqual(["contract-2"]);
      const steps = await request("/contracts/list", { ...params, status: ["saisie", "signe"], page: 3 });
      expect(steps.total).toBe(3);
      expect(steps.items.map(item => item.id)).toEqual(["contract-3"]);
      expect((await request("/contracts/list", { ...params, status: ["signe", "imprime"] })).total).toBe(1);
      expect((await request("/contracts/list", { ...params, createdByIds: ["missing"] })).total).toBe(0);
      expect((await request("/contracts/list", { ...params, createdByIds: [] })).total).toBe(4);
      db.exec(`INSERT INTO tags(id, workspace_id, name, created_at, updated_at)
        VALUES ('urgent', 'workspace_default', 'Urgent', '2026-01-01', '2026-01-01')`);
      const change = { workspaceId: params.workspaceId, contractIds: ["contract-2", "contract-3", "contract-2", "missing"], tagId: "urgent" };
      const tagged = () => request("/contracts/list", { workspaceId: params.workspaceId, tagId: "urgent" });
      await request("/tags/assignments", { ...change, action: "add" });
      expect((await tagged()).total).toBe(2);
      await request("/tags/assignments", { ...change, workspaceId: "workspace_mouvement", action: "remove" });
      expect((await tagged()).total).toBe(2);
      await request("/tags/assignments", { ...change, action: "remove" });
      expect((await tagged()).total).toBe(0);
      db.exec(`INSERT INTO dossiers (id, workspace_id, name, created_at, updated_at)
        VALUES ('a', 'workspace_default', 'A', '2026-01-01', '2026-01-01'),
               ('b', 'workspace_default', 'B', '2026-01-01', '2026-01-01');
        UPDATE contrat SET dossier_id = 'a' WHERE id_contrat = 'contract-1';
        UPDATE contrat SET dossier_id = 'b' WHERE id_contrat = 'contract-2';`);
      const list = (dossierIds: "any" | string[]) =>
        request("/contracts/list", { ...params, createdByIds: [], dossierIds });
      expect((await list("any")).total).toBe(2);
      expect((await list(["a", "b"])).items.map(item => item.id)).toEqual(["contract-2"]);
      expect((await list(["a"])).total).toBe(1);
      expect((await list([])).total).toBe(0);
      expect((await request("/contracts/list", { workspaceId: params.workspaceId, dossierId: null })).total).toBe(3);

      // A status change must neither promote the record nor lose its previous minute.
      const recent = { workspaceId: params.workspaceId, sort: "modifiedAt_desc", pageSize: 1 };
      db.exec(`UPDATE contrat SET updated_at = '2026-01-02T12:02:00Z' WHERE id_contrat = 'contract-3';
        UPDATE contrat SET updated_at = '2026-01-02T12:01:00Z' WHERE id_contrat = 'contract-2';
        UPDATE contrat SET updated_at = '2026-01-02T12:00:00Z' WHERE id_contrat = 'contract-1';`);
      const contractIds = ["contract-2"];
      const firstThree = async () => Promise.all([1, 2, 3].map(async page =>
        (await request("/contracts/list", { ...recent, page })).items[0].id));
      const expected = ["contract-3", "contract-2", "contract-1"];
      await request("/contracts/contract-2", { commentaire: "À vérifier" }, "PATCH");
      expect((await request("/contracts/list", { ...recent, page: 2 })).items[0].commentaire).toBe("À vérifier");
      expect(await firstThree()).toEqual(expected);
      await request("/contracts/assign-dossier", { workspaceId: params.workspaceId, contractIds: ["contract-3"], dossierId: "b" });
      expect(await firstThree()).toEqual(expected);
      await request("/dossiers/delete", { workspaceId: params.workspaceId, id: "b" });
      expect(await firstThree()).toEqual(expected);
      await request("/contracts/update-status", { workspaceId: params.workspaceId, contractIds, status: "imprime" });
      expect(await firstThree()).toEqual(expected);
      await request("/lists", { workspaceId: params.workspaceId, contractIds: ["contract-1"], action: "create", durationMonths: 6 });
      expect((await request("/contracts/list", { ...recent, status: "liste" })).items[0].id).toBe("contract-1");
      expect(await firstThree()).toEqual(expected);
      await request("/lists", { workspaceId: params.workspaceId, contractIds: ["contract-1"], action: "assign", listId: null });
      expect(await firstThree()).toEqual(expected);
    } finally { db.close(); }
  } finally { vi.unstubAllEnvs(); }
});
