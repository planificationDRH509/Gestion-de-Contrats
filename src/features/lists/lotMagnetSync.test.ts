import { afterEach, expect, it, vi } from "vitest";
import { syncLotMagnets } from "./lotMagnetSync";

const scope = { userId: "u", workspaceId: "w" };
const year = "2026-2027";
const key = JSON.stringify([scope.workspaceId, scope.userId, year]);
const storage = "lot-magnets:" + key;
const magnet = { id: "one", name: "Ouest", color: "#087e73" as const, ids: ["a", "c"] };
const layout = { ids: ["a", "c", "b"], magnets: [magnet] };
const record = { fiscal_year: year, revision: "v1", document: layout };

afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

it("imports local magnets only for the current account, including old fiscal years", async () => {
  localStorage.setItem(storage, JSON.stringify(layout.magnets));
  localStorage.setItem("lot-order:" + key, JSON.stringify(layout.ids));
  localStorage.setItem('lot-magnets:["w","other","2026-2027"]', JSON.stringify([magnet]));
  localStorage.setItem('lot-magnets:["other","u","2026-2027"]', JSON.stringify([magnet]));
  const put = vi.fn().mockResolvedValue(true);
  await syncLotMagnets(scope, { list: async () => [], put });
  expect(put).toHaveBeenCalledTimes(1);
  expect(put).toHaveBeenCalledWith(expect.objectContaining({ fiscal_year: year, document: layout }), undefined);
});

it("keeps an offline rename through a concurrent detach, a failed upload and a retry", async () => {
  const put = vi.fn().mockResolvedValueOnce(false).mockResolvedValue(true);
  await syncLotMagnets(scope, { list: async () => [record], put });
  expect(put).not.toHaveBeenCalled();
  localStorage.setItem(storage, JSON.stringify([{ ...magnet, name: "Nord" }]));
  const updated = { ids: ["a","b","c"], magnets: [{ ...magnet, ids: ["a"] }] };
  const store = { list: async () => [{ ...record, revision: "v2", document: updated }], put };
  await expect(syncLotMagnets(scope, store)).rejects.toThrow("autre appareil");
  expect(JSON.parse(localStorage.getItem(storage)!)[0].name).toBe("Nord");
  await syncLotMagnets(scope, store);
  expect(put).toHaveBeenLastCalledWith(expect.objectContaining({
    document: { ...updated, magnets: [{ ...magnet, name: "Nord", ids: ["a"] }] }
  }), "v2");
  expect(JSON.parse(localStorage.getItem("lot-order:" + key)!)).toEqual(updated.ids);
});

it("propagates removal of the last magnet and never uploads a stale copy", async () => {
  const put = vi.fn().mockResolvedValue(true);
  await syncLotMagnets(scope, { list: async () => [record], put });
  const empty = { ...record, revision: "v2", document: { ...layout, magnets: [] } };
  await syncLotMagnets(scope, { list: async () => [empty], put });
  expect(localStorage.getItem(storage)).toBe("[]");
  expect(put).not.toHaveBeenCalled();
  localStorage.setItem(storage, JSON.stringify([magnet]));
  await syncLotMagnets(scope, { list: async () => [empty], put });
  localStorage.setItem(storage, "[]");
  await syncLotMagnets(scope, { list: async () => [record], put });
  expect(put).toHaveBeenLastCalledWith(expect.objectContaining({ document: empty.document }), "v1");
});

it("retains edits made while the server is acknowledging an earlier change", async () => {
  localStorage.setItem(storage, JSON.stringify([magnet]));
  const renamed = [{ ...magnet, name: "Sud" }];
  await syncLotMagnets(scope, { list: async () => [], put: async () => {
    localStorage.setItem(storage, JSON.stringify(renamed));
    return true;
  }});
  expect(JSON.parse(localStorage.getItem(storage)!)).toEqual(renamed);
  const put = vi.fn().mockResolvedValue(true);
  await syncLotMagnets(scope, { list: async () => [record], put });
  expect(put).toHaveBeenCalledWith(expect.objectContaining({document: {ids:layout.ids, magnets: renamed}}), "v1");
});
