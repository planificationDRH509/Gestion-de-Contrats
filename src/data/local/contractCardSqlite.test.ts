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

const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as typeof import("node:sqlite");
vi.mock("node:sqlite", async () => {
  const { createRequire } = await import("node:module");
  return createRequire(import.meta.url)("node:sqlite");
});

it("commits the card and its shared identity together, including linked print corrections", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "contribution-card-")), "test.sqlite");
  vi.stubEnv("CONTRIBUTION_SQLITE_PATH", file);
  try {
    const configure = localSqliteApiPlugin().configureServer;
    if (typeof configure !== "function") throw new Error("Missing local API middleware");
    const use = vi.fn();
    configure.call({} as never, { middlewares: { use } } as unknown as ViteDevServer);
    const middleware = use.mock.calls[0][0] as Connect.NextHandleFunction;
    const request = (path: string, body?: unknown) => new Promise<Record<string, unknown>>((resolve, reject) => {
      const stream = new PassThrough();
      const req = stream as unknown as IncomingMessage;
      req.url = `/api/local${path}`;
      req.method = body === undefined ? "GET" : "PATCH";
      req.headers = {};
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
      const workspaceId = "workspace_default";
      const nif = "123-456-789-0";
      db.exec(`INSERT INTO identification(nif,nom,prenom,sexe,adresse,telephone,workspace_id,created_at,updated_at)
        VALUES('123-456-789-0','LOUIS','Jean','Homme','Delmas','37123456','workspace_default','2026-01-01','2026-01-01')`);
      const create = db.prepare(`INSERT INTO contrat(id_contrat,nif,duree_contrat,annee_fiscale,salaire_en_chiffre,titre,
        lieu_affectation,historique_saisie,workspace_id,status,created_at,updated_at,ministre_id,draft_id)
        VALUES(?, ?, 6, ?, 30000, 'Infirmier', 'Direction', '{"version":2,"createdAt":"2026-01-01","entries":[]}', 'workspace_default', 'imprime', '2026-01-01', '2026-01-01', 'bertrand-sinal','contract-reference-v1')`);
      create.run("current", nif, "2026-2027");
      create.run("older", nif, "2025-2026");
      const previous = await request("/contracts/current");
      const body = {
        workspaceId, nif: "987-654-321-0", position: "Directrice", salaryNumber: 65000, expectedUpdatedAt: previous.updatedAt,
        expectedIdentity: previous, cardIdentity: {
          id: nif, workspaceId, firstName: "Jeanne", lastName: "LOUIS", gender: "Femme", address: "Tabarre", nif: "987-654-321-0"
        }
      };
      expect(await request("/contracts/current", body)).toHaveProperty("error");
      expect(await request("/contracts/current")).toEqual(previous);
      expect(await request("/contracts/older")).toMatchObject({ nif, gender: "Homme", status: "imprime", salaryNumber: 30000 });
      const updated = await request("/contracts/current", { ...body,
        linkedTitles: [{ id: "older", previous: "Infirmier", position: "Infirmière" }] });
      expect(updated).toMatchObject({ nif: body.nif, firstName: "Jeanne", status: "correction", position: "Directrice",
        salaryNumber: 65000, auditHistory: { entries: [expect.objectContaining({ action: "modification" })] } });
      expect(await request("/contracts/older")).toMatchObject({ nif: body.nif, gender: "Femme", status: "correction",
        position: "Infirmière", salaryNumber: 30000 });
      expect(db.prepare("SELECT telephone FROM identification").get()?.telephone).toBe("37123456");
    } finally { db.close(); }
  } finally { vi.unstubAllEnvs(); }
});
