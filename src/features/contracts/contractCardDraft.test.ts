import { expect, it } from "vitest";
import { readCardSalary } from "./contractCardDraft";

it.each([
  ["35 000,50", 35000.5], ["35\u202f000,50", 35000.5], ["35,000.50", 35000.5],
  ["35,000", 35000], ["35000,5", 35000.5], ["32000.01", 32000.01]
] as const)("reads the entire amount %s without losing cents", (text, amount) => {
  expect(readCardSalary(text)).toBe(amount);
});

it.each(["0", "0,00", "-25", "1 23,45", "35,00,50", "35,000abc", "12.345", ""])("rejects %s", text => {
  expect(readCardSalary(text)).toBeNaN();
});
