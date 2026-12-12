import type { IdentifierAlert } from "../../lib/contractDocumentAlerts";

export const alertDocuments: { name: string; identifiers?: IdentifierAlert[] }[] = [
  { name: "Matricule fiscal", identifiers: ["nif_invalid", "nif_name_mismatch"] },
  { name: "Carte d’identification nationale", identifiers: ["ninu_invalid", "ninu_name_mismatch"] },
  { name: "CV" },
  { name: "Déclaration définitive d’impôt" },
  { name: "Termes de référence" },
  { name: "Permis de conduite" },
  { name: "Diplôme" },
  { name: "Licence" }
];
