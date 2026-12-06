export function formatContractStepError(message: string) {
  return message
    .replace(/Conflit d[’']état(?= : le contrat | pour le contrat )/g, "Conflit d’étape")
    .replace(/Impossible de synchroniser l[’']état du contrat\./g, "Impossible de synchroniser l’étape du contrat.")
    .replace(/Impossible de modifier l[’']état des contrats/g, "Impossible de modifier l’étape des contrats")
    .replace(/Retirez le contrat de sa liste avant de changer son état\./g, "Retirez le contrat de sa liste avant de changer son étape.")
    .replace(/Ajoutez le contrat à une liste pour utiliser l[’']état Listé\./g, "Ajoutez le contrat à une liste pour utiliser l’étape « Listé ».");
}
