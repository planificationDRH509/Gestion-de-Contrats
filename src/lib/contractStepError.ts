// Existing SQLite databases and deployed servers can still send the original wording.
const legacyLotMessages: Record<string, string> = {
  "Accès aux listes non autorisé.": "Accès aux lots non autorisé.",
  "Cette personne appartient à une liste scellée. Faites rouvrir la liste avant de modifier son identité.": "Cette personne appartient à un lot scellé. Faites rouvrir le lot avant de modifier son identité.",
  "Conflit de liste : le lot a été modifié sur un autre appareil. Vos modifications locales sont conservées.": "Conflit de lot : le lot a été modifié sur un autre appareil. Vos modifications locales sont conservées.",
  "Conflit de liste : un contrat a changé de lot sur un autre appareil. Vos modifications locales sont conservées.": "Conflit de lot : un contrat a changé de lot sur un autre appareil. Vos modifications locales sont conservées.",
  "Contrat incompatible ou liste scellée.": "Contrat incompatible ou lot scellé.",
  "Faites rouvrir la liste scellée avant de déplacer ses contrats.": "Faites rouvrir le lot scellé avant de déplacer ses contrats.",
  "Faites rouvrir la liste scellée avant de la modifier.": "Faites rouvrir le lot scellé avant de le modifier.",
  "Faites rouvrir la liste scellée avant de modifier ce contrat.": "Faites rouvrir le lot scellé avant de modifier ce contrat.",
  "Faites rouvrir la liste scellée avant de retirer ce contrat.": "Faites rouvrir le lot scellé avant de retirer ce contrat.",
  "Identifiant de liste requis.": "Identifiant de lot requis.",
  "La liste a changé. Actualisez-la avant de continuer.": "Le lot a changé. Actualisez-le avant de continuer.",
  "Liste introuvable.": "Lot introuvable.",
  "Retirez le contrat de sa liste avant de le supprimer.": "Retirez le contrat de son lot avant de le supprimer.",
  "Retirez le contrat de sa liste avant de modifier sa durée.": "Retirez le contrat de son lot avant de modifier sa durée.",
  "Retirez le contrat de sa liste ou faites rouvrir la liste scellée avant cette modification.": "Retirez le contrat de son lot ou faites rouvrir le lot scellé avant cette modification.",
  "Retirez les contrats avant de supprimer la liste.": "Retirez les contrats avant de supprimer le lot.",
  "Seul un administrateur peut rouvrir une liste.": "Seul un administrateur peut rouvrir un lot.",
  "Tous les contrats d’une liste doivent avoir la même durée.": "Tous les contrats d’un lot doivent avoir la même durée.",
  "Une liste vide ne peut pas être scellée.": "Un lot vide ne peut pas être scellé.",
  "Vous n’avez pas le droit de modifier les listes.": "Vous n’avez pas le droit de modifier les lots.",
};

export function formatContractStepError(message: string) {
  const translated = legacyLotMessages[message];
  return (typeof translated === "string" ? translated : message)
    .replace(/Conflit d[’']état(?= : le contrat | pour le contrat )/g, "Conflit d’étape")
    .replace(/Impossible de synchroniser l[’']état du contrat\./g, "Impossible de synchroniser l’étape du contrat.")
    .replace(/Impossible de modifier l[’']état des contrats/g, "Impossible de modifier l’étape des contrats")
    .replace(/Retirez le contrat de sa liste avant de changer son état\./g, "Retirez le contrat de son lot avant de changer son étape.")
    .replace(/Ajoutez le contrat à une liste pour utiliser l[’']état Listé\./g, "Ajoutez le contrat à un lot pour utiliser l’étape « En lot ».");
}
