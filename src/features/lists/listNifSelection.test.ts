import { describe, expect, it } from "vitest";
import { matchListNifs } from "./listNifSelection";

const available = [
  { id: "first", nif: "001-002-003-4", applicantId: null },
  { id: "legacy", nif: null, applicantId: "4445556667" },
  { id: "old", nif: "777-888-999-0", applicantId: null, createdAt: "2026-05-01T12:00:00Z" },
  { id: "new", nif: "7778889990", applicantId: null, createdAt: "2026-05-01T09:00:00-04:00" },
];

describe("matchListNifs", () => {
  it("matches an Excel column in pasted order and preserves leading zeroes", () => {
    const text = "\r\n  nif \r\n444 555 666 7\r\n\r\n001.002.003.4\r\n444-555-666-7\n0010020034\r";
    expect(matchListNifs(text, available)).toEqual({ ids: ["legacy", "first"], unmatched: [] });
  });

  it("reports each missing or invalid entry once and keeps other matches", () => {
    const text = "7778889990\n777-888-999-0\n 999 111 222 3 \n9991112223\n0010020034abc\n0010020034abc\n00100\t20034\n0010020034";
    expect(matchListNifs(text, available)).toEqual({
      ids: ["new", "first"],
      unmatched: ["999 111 222 3", "0010020034abc", "00100\t20034"],
    });
  });

  it("matches nine-digit stored NIFs exactly, separately from ten-digit NIFs", () => {
    const nine = { id: "nine", nif: "012-345-678", applicantId: null };
    const ten = { id: "ten", nif: "001-234-567-8", applicantId: null };
    expect(matchListNifs("012.345.678\n0012345678\n012 345 678", [ten, nine]).ids).toEqual(["nine", "ten"]);
    expect(matchListNifs("012345678", [ten]).unmatched).toEqual(["012345678"]);
    expect(matchListNifs("0012345678\n0123456780\n012345678A\n012\t345678", [nine]).unmatched)
      .toEqual(["0012345678", "0123456780", "012345678A", "012\t345678"]);
  });

  it("chooses the latest eligible contract, regardless of the order of results", () => {
    expect(matchListNifs("777-888-999-0", available).ids).toEqual(["new"]);
    expect(matchListNifs("777-888-999-0", [...available].reverse()).ids).toEqual(["new"]);
  });

  it("resolves identical timestamps by ID and prefers a known date to a missing date", () => {
    const tied = { ...available[3], id: "b", createdAt: "2026-05-01T13:00:00Z" };
    const undated = { ...tied, id: "a", createdAt: undefined };
    const candidates = [...available, tied, undated];
    expect(matchListNifs("7778889990", candidates).ids).toEqual(["b"]);
    expect(matchListNifs("7778889990", candidates.reverse()).ids).toEqual(["b"]);
  });

  it("ignores empty columns and optional first NIF heading", () => {
    expect(matchListNifs(" \nNIF\r\n \n", available)).toEqual({ ids: [], unmatched: [] });
    expect(matchListNifs("0010020034\nNIF", available).unmatched).toEqual(["NIF"]);
  });
});
