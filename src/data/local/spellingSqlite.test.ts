// @vitest-environment node
import { mkdtempSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import type { Connect, ViteDevServer } from "vite";
import { expect, it, vi } from "vitest";
import { localSqliteApiPlugin } from "../../../server/localSqliteApi";

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
vi.mock("node:sqlite", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(import.meta.url)("node:sqlite");
});

it("applies individual and grouped spelling proposals atomically to selected SQLite records only", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "contribution-spelling-")), "test.sqlite");
  vi.stubEnv("CONTRIBUTION_SQLITE_PATH", file);
  try {
    const configure = localSqliteApiPlugin().configureServer;
    if (typeof configure !== "function") throw new Error("Missing local API middleware");
    const use = vi.fn();
    configure.call({} as never, { middlewares: { use } } as unknown as ViteDevServer);
    const middleware = use.mock.calls[0][0] as Connect.NextHandleFunction;
    const request = (body?: unknown, role = "admin") => new Promise<{ status: number; data: unknown }>((resolve, reject) => {
      const stream = new PassThrough();
      const req = stream as unknown as IncomingMessage;
      req.url = body ? "/api/local/spelling" : "/api/local/health";
      req.method = body ? "POST" : "GET";
      req.headers = { "x-operator-id": "editor", "x-operator-role": role, "x-operator-name": "Test" };
      const response = {
        statusCode: 200, setHeader: () => undefined,
        end: (payload: string) => resolve({ status: response.statusCode, data: JSON.parse(payload) })
      };
      middleware(req, response as unknown as ServerResponse, reject);
      stream.end(JSON.stringify(body));
    });
    expect((await request()).data).toMatchObject({ path: file });
    const db = new DatabaseSync(file);
    try {
      const workspaceId = "workspace_default";
      const updatedAt = "2026-01-01";
      const original = "Hopital de Léon";
      const proposed = "Hôpital de Léon";
      db.exec(`INSERT INTO identification(nif,nom,prenom,sexe,adresse,workspace_id,created_at,updated_at)
        VALUES('123-456-789-0','TEST','Jean','Homme','Delmas','workspace_default','2026-01-01','2026-01-01')`);
      const insert = db.prepare(`INSERT INTO contrat(id_contrat,nif,duree_contrat,annee_fiscale,salaire_en_chiffre,titre,
        lieu_affectation,historique_saisie,workspace_id,status,created_at,updated_at,ministre_id,draft_id)
        VALUES(?, '123-456-789-0', 6, ?, 30000, 'Medecin', ?, '{"version":2,"entries":[]}', ?, ?, ?, ?, 'bertrand-sinal','contract-reference-v1')`);
      insert.run("printed", "2025-2026", original.normalize("NFD"), workspaceId, "imprime", updatedAt, updatedAt);
      insert.run("open", "2024-2025", original, workspaceId, "saisie", updatedAt, updatedAt);
      insert.run("sealed", "2023-2024", original, workspaceId, "saisie", updatedAt, updatedAt);
      db.exec(`INSERT INTO contract_lists(id,workspace_id,duration_months,created_at) VALUES('lot','workspace_default',6,'2026-01-01');
        INSERT INTO contract_list_members(contract_id,list_id) VALUES('sealed','lot');
        UPDATE contract_lists SET sealed_at='2026-01-02' WHERE id='lot';
        INSERT INTO autocompletion(id,type,label,workspace_id,created_at,updated_at)
          VALUES('site','institution','Hopital de Léon','workspace_default','2026-01-01','2026-01-01'),
                ('other','institution','Centre de santé Test','workspace_default','2026-01-01','2026-01-01');`);
      const row = (id: string) => db.prepare("SELECT * FROM contrat WHERE id_contrat = ?").get(id)!;
      const previous = row("printed");
      const sealed = row("sealed");
      const printed = { id: "printed", updatedAt };
      const body = { workspaceId, field: "assignment", original, proposed, contracts: [printed], referenceIds: ["site"] };
      expect((await request(body, "agent")).status).toBe(403);
      expect((await request({ ...body, referenceIds: [] }, "reader")).status).toBe(403);
      expect((await request({ ...body, proposed: "centre de sante TEST" })).status).toBe(409);
      expect((await request({ ...body, original: "hopital de Léon" })).status).toBe(409);
      expect((await request({ ...body, workspaceId: "workspace_mouvement" })).status).toBe(409);
      expect((await request({ ...body, contracts: [printed, { id: "open", updatedAt: "old" }] })).status).toBe(409);
      expect((await request({ ...body, contracts: [printed, { id: "sealed", updatedAt: sealed.updated_at }] })).status).toBe(409);
      expect(row("printed")).toEqual(previous);
      expect(await request(body)).toEqual({ status: 200, data: { contracts: 1, references: 1 } });
      expect(row("printed")).toMatchObject({ status: "correction", lieu_affectation: proposed, salaire_en_chiffre: 30000, titre: "Medecin" });
      expect(JSON.parse(String(row("printed").historique_saisie)).entries).toMatchObject([{
        actor: { id: "editor" }, action: "modification",
        changes: [{ field: "assignment", previousValue: previous.lieu_affectation, newValue: proposed }, { field: "status", newValue: "correction" }]
      }]);
      expect(db.prepare("SELECT label, version FROM autocompletion WHERE id='site'").get()).toEqual({ label: proposed, version: 2 });
      expect(row("sealed")).toEqual(sealed);
      expect(await request({ workspaceId, field: "position", original: "Medecin", proposed: "Médecin",
        contracts: [{ id: "open", updatedAt }], referenceIds: [] }, "controller"))
        .toEqual({ status: 200, data: { contracts: 1, references: 0 } });
      expect(row("open")).toMatchObject({ titre: "Médecin", lieu_affectation: original, status: "saisie", salaire_en_chiffre: 30000 });

      insert.run("both", "2022-2023", "Centre de sante Quartz", workspaceId, "imprime", updatedAt, updatedAt);
      insert.run("job", "2021-2022", "Service local", workspaceId, "saisie", updatedAt, updatedAt);
      insert.run("deleted", "2020-2021", "Service local", workspaceId, "saisie", updatedAt, updatedAt);
      db.exec(`UPDATE contrat SET deleted_at='2026-01-10' WHERE id_contrat='deleted';
        INSERT INTO autocompletion(id,type,label,workspace_id,created_at,updated_at,salaries)
          VALUES('centre','institution','Centre de sante Quartz','workspace_default','2026-01-01','2026-01-01',NULL),
                ('title','position','Medecin de garde','workspace_default','2026-01-01','2026-01-01','[30000]');`);
      const both = { id: "both", updatedAt };
      const job = { id: "job", updatedAt };
      const position = { field: "position", original: "Medecin", proposed: "Médecin", contracts: [both, job], referenceIds: [] };
      const location = { field: "assignment", original: "Centre de sante Quartz", proposed: "Centre de santé Quartz",
        contracts: [both], referenceIds: ["centre"] };
      const title = { field: "position", original: "Medecin de garde", proposed: "Médecin de garde",
        contracts: [], referenceIds: ["title"] };
      const batch = (...corrections: unknown[]) => request({ workspaceId, corrections });
      const before = row("both");
      const otherJob = row("job");
      expect((await batch()).status).toBe(400);
      expect((await batch(position, position)).status).toBe(400);
      expect((await batch(title, title)).status).toBe(400);
      expect((await batch(position, { ...location, contracts: [{ ...both, updatedAt: "old" }] })).status).toBe(409);
      expect((await batch(position, { ...location, original: "Centre de sante" })).status).toBe(409);
      expect((await batch(location, { ...position, contracts: [{ id: "deleted", updatedAt }] })).status).toBe(409);
      expect((await batch(location, { ...position, contracts: [{ id: "sealed", updatedAt: sealed.updated_at }] })).status).toBe(409);
      expect((await batch(position, location, { ...title, proposed: "Médecin" })).status).toBe(409);
      expect((await batch(location, { ...location, contracts: [], original: "Centre de santé Test",
        referenceIds: ["other"], proposed: "CENTRE DE SANTE QUARTZ" })).status).toBe(409);
      expect(row("both")).toEqual(before);
      expect(row("job")).toEqual(otherJob);
      expect(await batch(position, location, title)).toEqual({ status: 200, data: { contracts: 2, references: 2 } });
      expect(row("both")).toMatchObject({ titre: "Médecin", lieu_affectation: location.proposed, status: "imprime", salaire_en_chiffre: 30000 });
      expect(JSON.parse(String(row("both").historique_saisie)).entries).toMatchObject([{
        action: "modification", changes: [
          { field: "position", newValue: "Médecin" },
          { field: "assignment", newValue: location.proposed }
        ]
      }]);
      expect(row("job")).toMatchObject({ titre: "Médecin", lieu_affectation: "Service local", status: "saisie" });
      insert.run("checked", "2019-2020", "Service local", workspaceId, "imprime", updatedAt, updatedAt);
      expect((await request({ workspaceId, bulk: true, corrections: [
        { ...position, contracts: [{ id: "checked", updatedAt }] }
      ] })).status).toBe(200);
      expect(row("checked")).toMatchObject({ titre: "Médecin", status: "imprime" });
      expect(db.prepare("SELECT label, version, salaries FROM autocompletion WHERE id='title'").get())
        .toEqual({ label: title.proposed, version: 2, salaries: "[30000]" });
      expect(db.prepare("SELECT label, version FROM autocompletion WHERE id='centre'").get())
        .toEqual({ label: location.proposed, version: 2 });
    } finally { db.close(); }
  } finally { vi.unstubAllEnvs(); }
});
