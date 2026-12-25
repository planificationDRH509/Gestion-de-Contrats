import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ContractActionsMenu } from "./ContractActionsMenu";

afterEach(cleanup);

function setup(selectionCount = 0, can = () => true) {
  const props = {
    label: "Marie Jean", selectionCount, can, expanded: false, alertsLabel: "Alertes",
    onClose: vi.fn(), onView: vi.fn(), onDetails: vi.fn(), onDelete: vi.fn()
  };
  return props;
}

const labels = () => screen.getAllByRole("menuitem").map(item => item.textContent);

describe("Actions complémentaires des cartes", () => {
  it("ne répète aucune commande de la barre de la carte au clic droit", async () => {
    const props = setup();
    const onLetter = vi.fn();
    render(<ContractActionsMenu {...props} onLetter={onLetter} onAlerts={vi.fn()} />);
    expect(labels()).toEqual(["Voir le contrat", "Afficher les informations", "Lettre d’affectation", "Alertes", "Supprimer le contrat…"]);
    await userEvent.click(screen.getByRole("menuitem", { name: "Lettre d’affectation" }));
    expect(onLetter).toHaveBeenCalledOnce();
  });

  it("garde la consultation et les changements accessibles sans double-clic", async () => {
    const props = setup();
    render(<ContractActionsMenu {...props} onPhone={vi.fn()} onChangeLot={vi.fn()} onChangeDossier={vi.fn()} />);
    expect(labels()).toEqual(["Voir le contrat", "Afficher les informations", "Téléphone", "Changer de dossier", "Changer de lot", "Supprimer le contrat…"]);
    await userEvent.click(screen.getByRole("menuitem", { name: "Supprimer le contrat…" }));
    expect(props.onDelete).toHaveBeenCalledOnce();
  });

  it("ne répète pas les commandes de sélection même si une seule carte est cochée", () => {
    render(<ContractActionsMenu {...setup(1)} onChangeLot={vi.fn()} onChangeDossier={vi.fn()} onPhone={vi.fn()} />);
    expect(labels()).toEqual(["Voir le contrat", "Afficher les informations", "Téléphone"]);
  });

  it("ouvre uniquement la carte visée quand plusieurs contrats sont cochés", async () => {
    const props = setup(3);
    render(<ContractActionsMenu {...props} onPhone={vi.fn()} onAlerts={vi.fn()} onLetter={vi.fn()} />);
    expect(labels()).toEqual(["Voir le contrat"]);
    await userEvent.click(screen.getByRole("menuitem"));
    expect(props.onView).toHaveBeenCalledOnce();
    expect(props.onDelete).not.toHaveBeenCalled();
  });

  it("préserve la lecture seule", () => {
    render(<ContractActionsMenu {...setup(0, () => false)} onPhone={vi.fn()} onChangeLot={vi.fn()} onChangeDossier={vi.fn()} />);
    expect(labels()).toEqual(["Voir le contrat", "Afficher les informations"]);
  });
});
