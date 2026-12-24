import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { CardLabel } from "./CardLabel";

afterEach(cleanup);

it.each([
  ["Medecin de securite", "Médecin de sécurité", ["Medecin", "securite"]],
  ["Centre de santé Centre de santé de Jacmel", "Centre de santé de Jacmel", ["Centre", "de", "santé"]],
  ["Hôpital Hôpital des Cayes", "Hôpital des Cayes", ["Hôpital"]],
  ["Hôpital de Santé nationale", "Hôpital de Santé nationale", []],
  ["Hôpital  de Jacmel", "Hôpital de Jacmel", ["  "]],
  ["Hôpital de Jacmel(HCR)", "Hôpital de Jacmel (HCR)", ["Jacmel"]],
  ["Centre de satné de la Vallée", "Centre de santé de la Vallée", ["satné"]]
] as const)("préserve le texte et cible les différences dans %s", (value, correction, errors) => {
  const { container } = render(<CardLabel value={value} correction={correction} />);
  expect(container.textContent).toBe(value);
  expect(container.querySelector("button")).toBeNull();
  expect(Array.from(container.querySelectorAll('[aria-invalid="spelling"]'), el => el.textContent)).toEqual(errors);
});
