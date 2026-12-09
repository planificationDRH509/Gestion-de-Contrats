// HTML issu des modèles féminins et masculins de l’exercice 2026–2027.
import type { ContractDraft } from './drafts';

export const CONTRACT_DRAFT_IDS_2026 = {
  support: 'contract-personnel-soutien-2026-v1',
  cabinet: 'contract-membre-cabinet-2026-v1',
  other: 'contract-autres-categories-2026-v1'
} as const;

export type ContractDraftId2026 = typeof CONTRACT_DRAFT_IDS_2026[keyof typeof CONTRACT_DRAFT_IDS_2026];

const contractDraftCss = `.draft-doc[data-contract-layout="service-2026"] {
  display: grid;
  justify-items: center;
  gap: 24px;
}

.draft-doc[data-contract-layout="service-2026"] .contract-sheet {
  position: relative;
  box-sizing: border-box;
  width: 8.5in;
  height: 10.99in;
  padding: 31.15pt 72pt 33pt;
  background: white;
  color: black;
  font: 11pt/var(--contract-leading, 14pt) "Times New Roman", Times, serif;
  text-align: justify;
  overflow-wrap: anywhere;
  outline: 1px solid #d7d7d7;
}

.draft-doc[data-contract-layout="service-2026"] p {
  margin: 0 0 6pt;
  font: inherit;
  color: inherit;
}

.draft-doc[data-contract-layout="service-2026"] .contract-header {
  display: flex;
  justify-content: space-between;
  margin: 0 0 13pt;
  white-space: nowrap;
}

.draft-doc[data-contract-layout="service-2026"] .contract-title {
  margin-bottom: 11pt;
  text-align: center;
}

.draft-doc[data-contract-layout="service-2026"] .contract-article {
  margin: 8pt 0 4pt;
  text-align: left;
}

.draft-doc[data-contract-layout="service-2026"] ul {
  margin: 0 0 6pt;
  padding-left: 30pt;
  list-style: disc outside;
}

.draft-doc[data-contract-layout="service-2026"] li {
  margin: 0;
  padding-left: 4pt;
  font: inherit;
  color: inherit;
}

.draft-doc[data-contract-layout="service-2026"] .contract-made-at {
  margin-top: 15pt;
}

.draft-doc[data-contract-layout="service-2026"] .contract-signatures {
  display: grid;
  grid-template-columns: minmax(0, 170pt) minmax(0, 170pt);
  justify-content: space-between;
  gap: 20pt;
  margin-top: 78pt;
  text-align: left;
}

.draft-doc[data-contract-layout="service-2026"] .contract-signatures > div {
  min-width: 0;
}

.draft-doc[data-contract-layout="service-2026"] .contract-signatures > div::before {
  content: "";
  display: block;
  width: 112pt;
  border-top: 0.5pt solid currentColor;
  margin-bottom: 4pt;
}

.draft-doc[data-contract-layout="service-2026"] .contract-signatures p {
  margin-bottom: 2pt;
}

.draft-doc[data-contract-layout="service-2026"] .contract-page-number {
  position: absolute;
  right: 72pt;
  bottom: 19pt;
}

@media print {
  .draft-doc[data-contract-layout="service-2026"] {
    display: block;
  }

  .draft-doc[data-contract-layout="service-2026"] .contract-sheet {
    outline: none;
    break-inside: avoid;
  }

  .draft-doc[data-contract-layout="service-2026"] .contract-sheet + .contract-sheet {
    break-before: page;
  }
}`;

export const CONTRACT_DRAFTS_2026: readonly (ContractDraft & { id: ContractDraftId2026 })[] = [
  {
    id: CONTRACT_DRAFT_IDS_2026.support,
    name: 'Personnels de soutien',
    html: `<!-- contract-variant:female -->
<div class="draft-doc" data-contract-layout="service-2026">
  <section class="contract-sheet" data-page="1" style="--contract-leading: 15.75pt">
    <div class="contract-header"><span>No………………………………..</span><span>Port-au-Prince, le…………………………</span></div>
    <p class="contract-title"><strong><u>CONTRAT DE SERVICE</u></strong></p>
    <p><strong>Entre les soussignés :</strong></p>
    <p>L’État Haïtien, représenté par <strong>{{minister_name}}</strong>, {{minister_identified}} par son numéro d’identification nationale unique (NINU) : <strong>{{minister_ninu}}</strong> et {{minister_immatriculated}} fiscalement au numéro : <strong>{{minister_nif}}</strong>, demeurant et {{minister_domiciled}} au <strong>{{minister_address}}</strong>, agissant en sa qualité de Ministre de la Santé Publique et de la Population, ci-après dénommé « l’Employeur » ;</p>
    <p><strong>Et</strong></p>
    <p><strong>Madame {{first_name}} {{last_name}}</strong>, identifiée par son numéro d’identification nationale unique (NINU) : <strong>{{ninu}}</strong> et immatriculée fiscalement au numéro <strong>{{nif}}</strong>, demeurant et domiciliée {{address_prefixed}}, ci-après dénommée « la Contractante » ;</p>
    <p>Considérant que <strong>{{assignment_subject}}</strong> a besoin d’une agente publique contractuelle ;</p>
    <p>Considérant que le décret du 17 mai 2005 portant révision du statut général de la fonction publique détermine les principes de recrutement des agents publics contractuels ;</p>
    <p>Considérant que suivant l’article 5.10 de la loi du 12 mars 2014 portant prévention et répression de la corruption, tout recrutement effectué au mépris de la loi est considéré comme un acte de corruption qualifié de favoritisme entraînant une peine de prison d’un an à trois ans et l’interdiction d’exercer une fonction dans l'Administration Publique Nationale pour une durée de cinq ans ;</p>
    <p>Considérant que le Ministre a fait choix de <strong>Madame {{first_name}} {{last_name}}</strong> ;</p>
    <p>Considérant qu’il convient de préciser dans un contrat les conditions de l’emploi de la Contractante ;</p>
    <p>Vu le code du visa préalable……….. …………. du contrôleur financier.</p>
    <p>Vu l’avis numéro : …………………... de la Cour Supérieure des Comptes et du Contentieux Administratif (CSCCA) en date du ……………………………………</p>
    <p><strong>Il A ETE CONVENU ET ARRETE CE QUI SUIT</strong></p>
    <p class="contract-article"><strong>Article 1.- Objet du contrat</strong></p>
    <p>L’Employeur engage la Contractante, qui l’accepte, à titre <strong>{{position_prefixed}}</strong> au sein <strong>{{assignment_of}}</strong>.</p>
    <p class="contract-article"><strong>Article 2.- Documents contractuels</strong></p>
    <p>Les documents contractuels sont les suivants :</p>
    <ul>
      <li>Copie de la carte d’identification nationale (CIN) de la Contractante ;</li>
      <li>Copie du matricule fiscal valide de la Contractante ;</li>
      <li>Contrat dûment signé par les deux parties ;</li>
      <li>Curriculum vitae de la Contractante ;</li>
      <li>Copie du certificat de la déclaration définitive d'impôt sur le revenu de la Contractante.</li>
    </ul>
    <span class="contract-page-number" aria-hidden="true">1</span>
  </section>
  <section class="contract-sheet" data-page="2" style="--contract-leading: 15pt">
    <p class="contract-article"><strong>Article 3.- Obligations de l’Employeur</strong></p>
    <p>L’Employeur s'engage à :</p>
    <ul>
      <li>Respecter les droits de la Contractante ;</li>
      <li>Verser à la Contractante la rémunération prévue à l'article 22 du présent contrat ;</li>
      <li>Fournir à la Contractante les moyens nécessaires pour accomplir ses tâches ;</li>
      <li>Garantir à la Contractante les conditions de travail appropriées.</li>
    </ul>
    <p class="contract-article"><strong>Article 4.- Obligations de la Contractante</strong></p>
    <p>La Contractante s’engage à :</p>
    <ul>
      <li>Accomplir ses tâches avec compétence, loyauté et dévouement ;</li>
      <li>Fournir ses services tels que définis dans les termes de référence ;</li>
      <li>Respecter la Constitution et les lois de la République.</li>
    </ul>
    <p class="contract-article"><strong>Article 5.- Statut de la Contractante</strong></p>
    <p>La Contractante a le statut d’agente publique contractuelle. Elle ne peut être considérée, à quelque fin que ce soit, comme fonctionnaire de l’Etat dans le cadre du présent contrat et ne peut en conséquence prétendre à des droits autres que ceux contenus dans le présent contrat.</p>
    <p class="contract-article"><strong>Article 6.- Respect de la légalité</strong></p>
    <p>La Contractante reconnaît qu’elle est astreinte au respect de la loi dans tous ses agissements sous peine d’engager sa responsabilité propre aux plans disciplinaire, pénal et civil.</p>
    <p class="contract-article"><strong>Article 7.- Déontologie et éthique</strong></p>
    <p>La Contractante est tenue à l'observance stricte de l’arrêté du 2 avril 2013 définissant la règle déontologique applicable aux agents de la Fonction Publique.</p>
    <p>Les prescriptions imposables aux fonctionnaires publics valent également pour la Contractante.</p>
    <p class="contract-article"><strong>Article 8.- Incompatibilité et conflits d'intérêt</strong></p>
    <p>Toutes les dispositions relatives aux incompatibilités et aux conflits d'intérêt prescrites par la loi et la réglementation s’appliquent à la Contractante.</p>
    <p class="contract-article"><strong>Article 9.- Horaire de travail</strong></p>
    <p>La Contractante s’engage à travailler <strong>QUARANTE HEURES (40 HEURES)</strong> par semaine selon l’horaire de travail fixé dans les TDR. Toutefois, elle peut être appelée, au besoin, à travailler au-delà des jours et heures établis dans l’horaire.</p>
    <p class="contract-article"><strong>Article 10.- Responsabilité relative aux matériels et aux documents de service</strong></p>
    <p>La Contractante reconnaît que les matériels et les documents mis à sa disposition pour les besoins du service restent et demeurent la propriété de l’Etat Haïtien et qu’elle doit les gérer en bonne mère de famille.</p>
    <p>Elle engage sa responsabilité en cas de vol, perte, détérioration ou dégradation, ou toute autre cause pouvant affecter le bon fonctionnement ou la valeur des matériels et documents pour lesquels elle ne peut pas se dégager de sa responsabilité directe.</p>
    <p>Les matériels et documents de service doivent être restitués à la demande de l’Employeur, à la fin ou à la résiliation du contrat.</p>
    <span class="contract-page-number" aria-hidden="true">2</span>
  </section>
  <section class="contract-sheet" data-page="3" style="--contract-leading: 14.75pt">
    <p class="contract-article"><strong>Article 11.- Obligation de confidentialité</strong></p>
    <p>La Contractante s’abstient de communiquer à toute personne, toute entité ou à tout organisme généralement quelconque, les documents et informations dont elle aurait eu connaissance dans le cadre de l’exécution de ses tâches, conformément au présent contrat.</p>
    <p class="contract-article"><strong>Article 12- Obligations de réserve et de discrétion professionnelle</strong></p>
    <p>La Contractante est tenue à une obligation de réserve et doit notamment s’abstenir, même en dehors du service, de tout acte incompatible avec la dignité du service public.</p>
    <p>Elle est liée par l’obligation de discrétion professionnelle pour tout ce qui concerne les faits, les informations et les documents dont elle a connaissance dans le cadre de son travail.</p>
    <p class="contract-article"><strong>Article 13.- Normes de conduite</strong></p>
    <p>La Contractante ne doit se livrer à aucune activité incompatible avec la mission <strong>{{assignment_of}}</strong> ou à l’accomplissement des tâches définies dans les TDR. Elle doit s’abstenir de tous comportements ou actions susceptibles de nuire aux intérêts de l’État.</p>
    <p class="contract-article"><strong>Article 14.- Discipline</strong></p>
    <p>La Contractante reconnaît que le manquement à ses obligations contractuelles constitue une faute disciplinaire qui l’expose à un avertissement sans préjudice des sanctions civiles et pénales.</p>
    <p>Trois (3) avertissements entraînent la résiliation du contrat.</p>
    <p class="contract-article"><strong>Article 15.- Congé</strong></p>
    <p>La Contractante bénéficie d’un congé dont la durée est calculée sur la base d’un (1) jour de congé par mois de travail. Le congé est accordé sur demande et en fonction des nécessités de service suite aux recommandations du Superviseur.</p>
    <p class="contract-article"><strong>Article 16.- Résiliation</strong></p>
    <p>Le présent contrat sera résilié de plein droit et sans indemnité :</p>
    <ul>
      <li>Suite à une évaluation défavorable ;</li>
      <li>En cas d’irrégularité et d’insatisfaction manifeste dans les prestations ;</li>
      <li>En cas d’absence non justifiée durant trois (3) jours ouvrables consécutifs ;</li>
      <li>Pour non-respect de l’une des clauses du contrat ;</li>
      <li>En cas de conflits d’intérêt et d’incompatibilité ;</li>
      <li>Pour faute grave de la Contractante ;</li>
      <li>En cas de détention suite à une poursuite pénale ;</li>
      <li>Après trois (3) avertissements ;</li>
      <li>En cas de cumul d’emploi non autorisé dans l’Administration Publique.</li>
    </ul>
    <p class="contract-article"><strong>Article 17- Règlement des différends</strong></p>
    <p>Tout différend relatif à l’interprétation et à l’exécution du présent contrat, qui ne peut être résolu à l’amiable, est tranché par la Cour Supérieure des Comptes et du Contentieux Administratif.</p>
    <p class="contract-article"><strong>Article 18.- Fin du contrat</strong></p>
    <p>Le présent contrat prend fin de plein droit le <strong>{{date_fin}}</strong>.</p>
    <p>De même ce contrat prend automatiquement fin et sans aucune responsabilité pour aucune des parties :</p>
    <span class="contract-page-number" aria-hidden="true">3</span>
  </section>
  <section class="contract-sheet" data-page="4" style="--contract-leading: 19pt">
    <ul>
      <li>Par le décès de la Contractante ;</li>
      <li>Par le consentement mutuel des parties ;</li>
      <li>En cas d’incapacité dûment constatée de la Contractante ;</li>
      <li>Dans les autres cas prévus par la loi.</li>
    </ul>
    <p class="contract-article"><strong>Article 19.- Loi applicable</strong></p>
    <p>Pour tout ce qui n’est pas stipulé dans le présent contrat, les parties se réfèrent aux lois régissant la matière.</p>
    <p class="contract-article"><strong>Article 20.- Déclaration sur l’honneur</strong></p>
    <p>La Contractante déclare sur l’honneur que :</p>
    <ul>
      <li>Elle ne détient, à la date de la prise d’effet du contrat, aucun autre emploi non autorisé au sein de l’Administration Publique Nationale ;</li>
      <li>Elle reconnaît qu’elle ne peut pas détenir aucun autre emploi au sein de l’Administration Publique Nationale pendant la durée du contrat, à l'exception d’autres emplois dans le domaine de l’enseignement, conformément aux dispositions légales et réglementaires applicables ;</li>
      <li>Tous documents et informations communiqués sont authentiques, complets et exacts.</li>
    </ul>
    <p class="contract-article"><strong>Article 21.- Durée du contrat</strong></p>
    <p>Le contrat est conclu pour une période de <strong>{{duration_months_text}}</strong> (<strong>{{duration_months_padded}}</strong>) mois allant du <strong>{{date_debut}}</strong> au <strong>{{date_fin}}</strong>. Ledit contrat est fait pour une durée comprise dans les limites de l’exercice en cours et n’est en aucun cas renouvelé par tacite reconduction.</p>
    <p class="contract-article"><strong>Article 22.- Rémunération</strong></p>
    <p>L’État haïtien verse mensuellement à la Contractante le montant de <strong>{{salary_text}}</strong> Gourdes (Gdes <strong>{{salary_number}}</strong>) gourdes en prélevant les retenues exigées par la loi.</p>
    <p class="contract-made-at">Fait à Port-au-Prince, en quadruple original et de bonne foi, le <strong>{{date_debut}}</strong>.</p>
    <div class="contract-signatures" aria-label="Signatures">
      <div><p><strong>{{minister_signature}}</strong></p><p><strong>Ministre</strong></p></div>
      <div><p><strong>{{first_name}} {{last_name}}</strong></p><p><strong>Contractante</strong></p></div>
    </div>
    <span class="contract-page-number" aria-hidden="true">4</span>
  </section>
</div>
<!-- contract-variant:male -->
<div class="draft-doc" data-contract-layout="service-2026">
  <section class="contract-sheet" data-page="1" style="--contract-leading: 15.75pt">
    <div class="contract-header"><span>No………………………………..</span><span>Port-au-Prince, le…………………………</span></div>
    <p class="contract-title"><strong><u>CONTRAT DE SERVICE</u></strong></p>
    <p><strong>Entre les soussignés :</strong></p>
    <p>L’État Haïtien, représenté par <strong>{{minister_name}}</strong>, {{minister_identified}} par son numéro d’identification nationale unique (NINU) : <strong>{{minister_ninu}}</strong> et {{minister_immatriculated}} fiscalement au numéro : <strong>{{minister_nif}}</strong>, demeurant et {{minister_domiciled}} au <strong>{{minister_address}}</strong>, agissant en sa qualité de Ministre de la Santé Publique et de la Population, ci-après dénommé « l’Employeur » ;</p>
    <p><strong>Et</strong></p>
    <p><strong>Monsieur {{first_name}} {{last_name}}</strong>, identifié par son numéro d’identification nationale unique (NINU) : <strong>{{ninu}}</strong> et immatriculé fiscalement au numéro <strong>{{nif}}</strong>, demeurant et domicilié {{address_prefixed}}, ci-après dénommé « le Contractant » ;</p>
    <p>Considérant que <strong>{{assignment_subject}}</strong> a besoin d’un agent public contractuel ;</p>
    <p>Considérant que le décret du 17 mai 2005 portant révision du statut général de la fonction publique détermine les principes de recrutement des agents publics contractuels ;</p>
    <p>Considérant que suivant l’article 5.10 de la loi du 12 mars 2014 portant prévention et répression de la corruption, tout recrutement effectué au mépris de la loi est considéré comme un acte de corruption qualifié de favoritisme entraînant une peine de prison d’un an à trois ans et l’interdiction d’exercer une fonction dans l'Administration Publique Nationale pour une durée de cinq ans ;</p>
    <p>Considérant que le Ministre a fait choix de <strong>Monsieur {{first_name}} {{last_name}}</strong> ;</p>
    <p>Considérant qu’il convient de préciser dans un contrat les conditions de l’emploi du Contractant ;</p>
    <p>Vu le code du visa préalable……….. …………. du contrôleur financier.</p>
    <p>Vu l’avis numéro : …………………... de la Cour Supérieure des Comptes et du Contentieux Administratif (CSCCA) en date du ……………………………………</p>
    <p><strong>Il A ETE CONVENU ET ARRETE CE QUI SUIT</strong></p>
    <p class="contract-article"><strong>Article 1.- Objet du contrat</strong></p>
    <p>L’Employeur engage le Contractant, qui l’accepte, à titre <strong>{{position_prefixed}}</strong>, au sein <strong>{{assignment_of}}</strong>.</p>
    <p class="contract-article"><strong>Article 2.- Documents contractuels</strong></p>
    <p>Les documents contractuels sont les suivants :</p>
    <ul>
      <li>Copie de la carte d’identification nationale (CIN) du Contractant ;</li>
      <li>Copie du matricule fiscal valide du Contractant ;</li>
      <li>Contrat dûment signé par les deux parties ;</li>
      <li>Curriculum vitae du Contractant ;</li>
      <li>Copie du certificat de la déclaration définitive d'impôt sur le revenu du Contractant.</li>
    </ul>
    <span class="contract-page-number" aria-hidden="true">1</span>
  </section>
  <section class="contract-sheet" data-page="2" style="--contract-leading: 15pt">
    <p class="contract-article"><strong>Article 3.- Obligations de l’Employeur</strong></p>
    <p>L’Employeur s'engage à :</p>
    <ul>
      <li>Respecter les droits du Contractant ;</li>
      <li>Verser au Contractant la rémunération prévue à l'article 22 du présent contrat ;</li>
      <li>Fournir au Contractant les moyens nécessaires pour accomplir ses tâches ;</li>
      <li>Garantir au Contractant les conditions de travail appropriées.</li>
    </ul>
    <p class="contract-article"><strong>Article 4.- Obligations du Contractant</strong></p>
    <p>Le Contractant s’engage à :</p>
    <ul>
      <li>Accomplir ses tâches avec compétence, loyauté et dévouement ;</li>
      <li>Fournir ses services tels que définis dans les termes de référence ;</li>
      <li>Respecter la Constitution et les lois de la République.</li>
    </ul>
    <p class="contract-article"><strong>Article 5.- Statut du Contractant</strong></p>
    <p>Le Contractant a le statut d’agent public contractuel. Il ne peut être considéré, à quelque fin que ce soit, comme fonctionnaire de l’Etat dans le cadre du présent contrat et ne peut en conséquence prétendre à des droits autres que ceux contenus dans le présent contrat.</p>
    <p class="contract-article"><strong>Article 6.- Respect de la légalité</strong></p>
    <p>Le Contractant reconnaît qu’il est astreint au respect de la loi dans tous ses agissements sous peine d’engager sa responsabilité propre aux plans disciplinaire, pénal et civil.</p>
    <p class="contract-article"><strong>Article 7.- Déontologie et éthique</strong></p>
    <p>Le Contractant est tenu à l'observance stricte de l’arrêté du 2 avril 2013 définissant la règle déontologique applicable aux agents de la Fonction Publique.</p>
    <p>Les prescriptions imposables aux fonctionnaires publics valent également pour le Contractant.</p>
    <p class="contract-article"><strong>Article 8.- Incompatibilité et conflits d'intérêt</strong></p>
    <p>Toutes les dispositions relatives aux incompatibilités et aux conflits d'intérêt prescrites par la loi et la réglementation s’appliquent au Contractant.</p>
    <p class="contract-article"><strong>Article 9.- Horaire de travail</strong></p>
    <p>Le Contractant s’engage à travailler <strong>QUARANTE HEURES (40 HEURES)</strong> par semaine selon l’horaire de travail fixé dans les TDR. Toutefois, il peut être appelé, au besoin, à travailler au-delà des jours et heures établis dans l’horaire.</p>
    <p class="contract-article"><strong>Article 10.- Responsabilité relative aux matériels et aux documents de service</strong></p>
    <p>Le Contractant reconnaît que les matériels et les documents mis à sa disposition pour les besoins du service restent et demeurent la propriété de l’Etat Haïtien et qu’il doit les gérer en bon père de famille.</p>
    <p>Il engage sa responsabilité en cas de vol, perte, détérioration ou dégradation, ou toute autre cause pouvant affecter le bon fonctionnement ou la valeur des matériels et documents pour lesquels il ne peut pas se dégager de sa responsabilité directe.</p>
    <p>Les matériels et documents de service doivent être restitués à la demande de l’Employeur, à la fin ou à la résiliation du contrat.</p>
    <span class="contract-page-number" aria-hidden="true">2</span>
  </section>
  <section class="contract-sheet" data-page="3" style="--contract-leading: 14.75pt">
    <p class="contract-article"><strong>Article 11.-Obligation de confidentialité</strong></p>
    <p>Le Contractant s’abstient de communiquer à toute personne, toute entité ou à tout organisme généralement quelconque, les documents et informations dont il aurait eu connaissance dans le cadre de l’exécution de ses tâches, conformément au présent contrat.</p>
    <p class="contract-article"><strong>Article 12- Obligations de réserve et de discrétion professionnelle</strong></p>
    <p>Le Contractant est tenu à une obligation de réserve et doit notamment s’abstenir, même en dehors du service, de tout acte incompatible avec la dignité du service public.</p>
    <p>Il est lié par l’obligation de discrétion professionnelle pour tout ce qui concerne les faits, les informations et les documents dont il a connaissance dans le cadre de son travail.</p>
    <p class="contract-article"><strong>Article 13.- Normes de conduite</strong></p>
    <p>Le Contractant ne doit se livrer à aucune activité incompatible avec la mission <strong>{{assignment_of}}</strong> ou à l’accomplissement des tâches définies dans les TDR. Il doit s’abstenir de tous comportements ou actions susceptibles de nuire aux intérêts de l’État.</p>
    <p class="contract-article"><strong>Article 14.- Discipline</strong></p>
    <p>Le Contractant reconnaît que le manquement à ses obligations contractuelles constitue une faute disciplinaire qui l’expose à un avertissement sans préjudice des sanctions civiles et pénales.</p>
    <p>Trois (3) avertissements entraînent la résiliation du contrat.</p>
    <p class="contract-article"><strong>Article 15.- Congé</strong></p>
    <p>Le Contractant bénéficie d’un congé dont la durée est calculée sur la base d’un (1) jour de congé par mois de travail. Le congé est accordé sur demande et en fonction des nécessités de service suite aux recommandations du Superviseur.</p>
    <p class="contract-article"><strong>Article 16.- Résiliation</strong></p>
    <p>Le présent contrat sera résilié de plein droit et sans indemnité :</p>
    <ul>
      <li>Suite à une évaluation défavorable ;</li>
      <li>En cas d’irrégularité et d’insatisfaction manifeste dans les prestations ;</li>
      <li>En cas d’absence non justifiée durant trois (3) jours ouvrables consécutifs ;</li>
      <li>Pour non-respect de l’une des clauses du contrat ;</li>
      <li>En cas de conflits d’intérêt et d’incompatibilité ;</li>
      <li>Pour faute grave du Contractant ;</li>
      <li>En cas de détention suite à une poursuite pénale ;</li>
      <li>Après trois (3) avertissements ;</li>
      <li>En cas de cumul d’emploi non autorisé dans l’Administration Publique.</li>
    </ul>
    <p class="contract-article"><strong>Article 17- Règlement des différends</strong></p>
    <p>Tout différend relatif à l’interprétation et à l’exécution du présent contrat, qui ne peut être résolu à l’amiable, est tranché par la Cour Supérieure des Comptes et du Contentieux Administratif.</p>
    <p class="contract-article"><strong>Article 18.- Fin du contrat</strong></p>
    <p>Le présent contrat prend fin de plein droit le <strong>{{date_fin}}</strong>.</p>
    <p>De même ce contrat prend automatiquement fin et sans aucune responsabilité pour aucune des parties :</p>
    <span class="contract-page-number" aria-hidden="true">3</span>
  </section>
  <section class="contract-sheet" data-page="4" style="--contract-leading: 19pt">
    <ul>
      <li>Par le décès du Contractant ;</li>
      <li>Par le consentement mutuel des parties ;</li>
      <li>En cas d’incapacité dûment constatée du Contractant ;</li>
      <li>Dans les autres cas prévus par la loi.</li>
    </ul>
    <p class="contract-article"><strong>Article 19.- Loi applicable</strong></p>
    <p>Pour tout ce qui n’est pas stipulé dans le présent contrat, les parties se réfèrent aux lois régissant la matière.</p>
    <p class="contract-article"><strong>Article 20.- Déclaration sur l’honneur</strong></p>
    <p>Le Contractant déclare sur l’honneur que :</p>
    <ul>
      <li>Il ne détient, à la date de la prise d’effet du contrat, aucun autre emploi non autorisé au sein de l’Administration Publique Nationale ;</li>
      <li>Il reconnaît qu’il ne peut pas détenir aucun autre emploi au sein de l’Administration Publique Nationale pendant la durée du contrat, à l'exception d’autres emplois dans le domaine de l’enseignement, conformément aux dispositions légales et réglementaires applicables ;</li>
      <li>Tous documents et informations communiqués sont authentiques, complets et exacts.</li>
    </ul>
    <p class="contract-article"><strong>Article 21.- Durée du contrat</strong></p>
    <p>Le contrat est conclu pour une période de <strong>{{duration_months_text}}</strong> (<strong>{{duration_months_padded}}</strong>) mois allant du <strong>{{date_debut}}</strong> au <strong>{{date_fin}}</strong>. Ledit contrat est fait pour une durée comprise dans les limites de l’exercice en cours et n’est en aucun cas renouvelé par tacite reconduction.</p>
    <p class="contract-article"><strong>Article 22.- Rémunération</strong></p>
    <p>L’État haïtien verse mensuellement au Contractant le montant de <strong>{{salary_text}}</strong> Gourdes (Gdes <strong>{{salary_number}}</strong>) gourdes en prélevant les retenues exigées par la loi.</p>
    <p class="contract-made-at">Fait à Port-au-Prince, en quadruple original et de bonne foi, le <strong>{{date_debut}}</strong>.</p>
    <div class="contract-signatures" aria-label="Signatures">
      <div><p><strong>{{minister_signature}}</strong></p><p><strong>Ministre</strong></p></div>
      <div><p><strong>{{first_name}} {{last_name}}</strong></p><p><strong>Contractant</strong></p></div>
    </div>
    <span class="contract-page-number" aria-hidden="true">4</span>
  </section>
</div>`,
    css: contractDraftCss
  },
  {
    id: CONTRACT_DRAFT_IDS_2026.cabinet,
    name: 'Membre de cabinet',
    html: `<!-- contract-variant:female -->
<div class="draft-doc" data-contract-layout="service-2026">
  <section class="contract-sheet" data-page="1" style="--contract-leading: 14.5pt">
    <div class="contract-header"><span>No………………………………..</span><span>Port-au-Prince, le…………………………</span></div>
    <p class="contract-title"><strong><u>CONTRAT DE SERVICE</u></strong></p>
    <p><strong>Entre les soussignés :</strong></p>
    <p>L’État Haïtien, représenté par <strong>{{minister_name}}</strong>, {{minister_identified}} par son numéro d’identification nationale unique (NINU) : <strong>{{minister_ninu}}</strong> et {{minister_immatriculated}} fiscalement au numéro : <strong>{{minister_nif}}</strong>, demeurant et {{minister_domiciled}} au <strong>{{minister_address}}</strong>, agissant en sa qualité de Ministre de la Santé Publique et de la Population, ci-après dénommé « l’Employeur » ;</p>
    <p><strong>Et</strong></p>
    <p><strong>{{honorific}} {{first_name}} {{last_name}}</strong>, identifiée par son numéro d’identification nationale unique (NINU) : <strong>{{ninu}}</strong> et immatriculée fiscalement au numéro <strong>{{nif}}</strong>, demeurant et domiciliée {{address_prefixed}}, ci-après dénommée « la Contractante » ;</p>
    <p>Considérant que le Ministère de la Santé Publique et de la Population a besoin d’un membre de cabinet ;</p>
    <p>Considérant que le Décret du 17 mai 2005 portant révision du statut général de la fonction publique détermine les principes de recrutement des agents publics contractuels ;</p>
    <p>Considérant que suivant l’article 55 du Décret du 17 mai 2005 portant organisation de l’administration centrale</p>
    <p>de l’État dispose que les membres de cabinet sont liés à l’État par un contrat de droit public ;</p>
    <p>Considérant que l’article 54 de l’Arrêté du 29 mars 2017 relatif au train de vie de l’État exige que les membres de cabinet doivent soumettre leur curriculum vitae, les documents académiques justificatifs et autres documents pertinents tels que la déclaration définitive d’impôts, le certificat de bonne vie et mœurs, et tous autres documents nécessaires ;</p>
    <p>Considérant que la Circulaire 003 du Premier ministre du 11 décembre 2024 rappelle le nombre de membres</p>
    <p>de cabinet des Ministres et des Secrétaires d’État et des exigences légales y afférentes ;</p>
    <p>Considérant que suivant l’article 5.10 de la loi du 12 mars 2014 portant prévention et répression de la corruption, tout recrutement effectué au mépris de la loi est considéré comme un acte de corruption qualifié de favoritisme entraînant une peine de prison d’un an à trois ans et l’interdiction d’exercer une fonction dans l'Administration Publique Nationale pour une durée de cinq ans ;</p>
    <p>Considérant que le Ministre a fait choix de <strong>{{honorific}} {{first_name}} {{last_name}}</strong> comme membre de son cabinet ;</p>
    <p>Considérant qu’il convient de préciser dans un contrat les conditions de l’emploi de la Contractante ;</p>
    <p>Vu le code du visa préalable……….. …………. du contrôleur financier.</p>
    <p>Vu l’avis numéro : …………………... de la Cour Supérieure des Comptes et du Contentieux Administratif (CSCCA) en date du ……………………………………</p>
    <p><strong>Il A ETE CONVENU ET ARRETE CE QUI SUIT</strong></p>
    <p class="contract-article"><strong>Article 1.- Objet du contrat</strong></p>
    <p>L’Employeur engage la Contractante, qui l’accepte, à titre <strong>{{position_prefixed}}</strong>, au sein du Ministère de la Santé Publique et de la Population.</p>
    <span class="contract-page-number" aria-hidden="true">1</span>
  </section>
  <section class="contract-sheet" data-page="2" style="--contract-leading: 14pt">
    <p class="contract-article"><strong>Article 2.- Documents contractuels</strong></p>
    <p>Les documents contractuels sont les suivants :</p>
    <ul>
      <li>Copie de la carte d’identification nationale (CIN) de la Contractante ;</li>
      <li>Termes de référence (TDR) ;</li>
      <li>Copie du matricule fiscal valide de la Contractante ;</li>
      <li>Contrat dûment signé par les deux parties ;</li>
      <li>Curriculum vitae de la Contractante ;</li>
      <li>Copies des documents professionnels et académiques requis ;</li>
      <li>Copie du certificat de la déclaration définitive d'impôt sur le revenu de la Contractante.</li>
    </ul>
    <p class="contract-article"><strong>Article 3.- Obligations de l’Employeur</strong></p>
    <p>L’Employeur s'engage à :</p>
    <ul>
      <li>Respecter les droits de la Contractante ;</li>
      <li>Verser à la Contractante la rémunération prévue à l'article 23 du présent contrat ;</li>
      <li>Fournir à la Contractante les moyens nécessaires pour accomplir ses tâches ;</li>
      <li>Garantir à la Contractante les conditions de travail appropriées.</li>
    </ul>
    <p class="contract-article"><strong>Article 4.- Obligations de la Contractante</strong></p>
    <p>La Contractante s’engage à :</p>
    <ul>
      <li>Accomplir ses tâches avec compétence, loyauté et dévouement ;</li>
      <li>Fournir ses services tels que définis dans les termes de référence ;</li>
      <li>Respecter la Constitution et les lois de la République.</li>
    </ul>
    <p class="contract-article"><strong>Article 5.- Statut de la Contractante</strong></p>
    <p>La Contractante a le statut d’agente publique contractuelle. Elle ne peut être considérée, à quelque fin que ce soit, comme fonctionnaire de l’Etat dans le cadre du présent contrat et ne peut en conséquence prétendre à des droits autres que ceux contenus dans le présent contrat.</p>
    <p class="contract-article"><strong>Article 6.- Respect de la légalité</strong></p>
    <p>La Contractante reconnaît qu’elle est astreinte au respect de la loi dans tous ses agissements sous peine d’engager sa responsabilité propre aux plans disciplinaire, pénal et civil.</p>
    <p class="contract-article"><strong>Article 7.- Déontologie et éthique</strong></p>
    <p>La Contractante est tenue à l'observance stricte de l’arrêté du 2 avril 2013 définissant la règle déontologique applicable aux agents de la Fonction Publique.</p>
    <p>Les prescriptions imposables aux fonctionnaires publics valent également pour la Contractante.</p>
    <p class="contract-article"><strong>Article 8.- Incompatibilité et conflits d'intérêt</strong></p>
    <p>Toutes les dispositions relatives aux incompatibilités et aux conflits d'intérêt prescrites par la loi et la réglementation s’appliquent à la Contractante.</p>
    <p class="contract-article"><strong>Article 9.- Horaire de travail</strong></p>
    <p>La Contractante s’engage à travailler <strong>QUARANTE HEURES (40 HEURES)</strong> par semaine selon l’horaire de travail fixé dans les TDR. Toutefois, elle peut être appelée, au besoin, à travailler au-delà des jours et heures établis dans l’horaire.</p>
    <p class="contract-article"><strong>Article 10.- Droits de propriété</strong></p>
    <p>La Contractante reconnaît que toute étude ou toute œuvre qu’elle produit dans le cadre de l'exécution du présent contrat est la propriété exclusive de l'Employeur.</p>
    <span class="contract-page-number" aria-hidden="true">2</span>
  </section>
  <section class="contract-sheet" data-page="3" style="--contract-leading: 14.5pt">
    <p>Il est interdit à la Contractante de détruire et de détourner des dossiers, pièces ou documents de service produits.</p>
    <p class="contract-article"><strong>Article 11.- Responsabilité relative aux matériels et aux documents de service</strong></p>
    <p>La Contractante reconnaît que les matériels et les documents mis à sa disposition pour les besoins du service restent et demeurent la propriété de l’Etat Haïtien et qu’elle doit les gérer avec diligence et prudence.</p>
    <p>Elle engage sa responsabilité en cas de vol, perte, détérioration ou dégradation, ou toute autre cause pouvant affecter le bon fonctionnement ou la valeur des matériels et documents pour lesquels elle ne peut pas se dégager de sa responsabilité directe.</p>
    <p>Les matériels et documents de service doivent être restitués à la demande de l’Employeur, à la fin ou à la résiliation du contrat.</p>
    <p class="contract-article"><strong>Article 12.- Obligation de confidentialité</strong></p>
    <p>La Contractante s’abstient de communiquer à toute personne, toute entité ou à tout organisme généralement quelconque, les documents et informations dont elle aurait eu connaissance dans le cadre de l’exécution de ses tâches, conformément au présent contrat.</p>
    <p class="contract-article"><strong>Article 13- Obligations de réserve et de discrétion professionnelle</strong></p>
    <p>La Contractante est tenue à une obligation de réserve et doit notamment s’abstenir, même en dehors du service, de tout acte incompatible avec la dignité du service public.</p>
    <p>Elle est liée par l’obligation de discrétion professionnelle pour tout ce qui concerne les faits, les informations et les documents dont elle a connaissance dans le cadre de son travail.</p>
    <p class="contract-article"><strong>Article 14.- Normes de conduite</strong></p>
    <p>La Contractante ne doit se livrer à aucune activité incompatible avec la mission du Ministère de la Santé Publique et de la Population ou à l’accomplissement des tâches définies dans les TDR. Elle doit s’abstenir de tous comportements ou actions susceptibles de nuire aux intérêts de l’État.</p>
    <p class="contract-article"><strong>Article 15.- Discipline</strong></p>
    <p>La Contractante reconnaît que le manquement à ses obligations contractuelles constitue une faute disciplinaire qui l’expose à un avertissement sans préjudice des sanctions civiles et pénales.</p>
    <p>Trois (3) avertissements entraînent la résiliation du contrat.</p>
    <p class="contract-article"><strong>Article 16.- Congé</strong></p>
    <p>La Contractante bénéficie d’un congé dont la durée est calculée sur la base d’un (1) jour de congé par mois de travail. Le congé est accordé sur demande et en fonction des nécessités de service suite aux recommandations du Superviseur.</p>
    <p class="contract-article"><strong>Article 17.- Résiliation</strong></p>
    <p>Le présent contrat sera résilié de plein droit et sans indemnité :</p>
    <ul>
      <li>Suite à une évaluation défavorable ;</li>
      <li>En cas d’irrégularité et d’insatisfaction manifeste dans les prestations ;</li>
      <li>En cas d’absence non justifiée durant trois (3) jours ouvrables consécutifs ;</li>
      <li>Pour non-respect de l’une des clauses du contrat ;</li>
      <li>En cas de conflits d’intérêt et d’incompatibilité ;</li>
      <li>Pour faute grave de la Contractante ;</li>
      <li>En cas de détention suite à une poursuite pénale ;</li>
    </ul>
    <span class="contract-page-number" aria-hidden="true">3</span>
  </section>
  <section class="contract-sheet" data-page="4" style="--contract-leading: 14.25pt">
    <ul>
      <li>Après trois (3) avertissements ;</li>
      <li>En cas de cumul d’emploi non autorisé dans l’Administration Publique.</li>
    </ul>
    <p class="contract-article"><strong>Article 18- Règlement des différends</strong></p>
    <p>Tout différend relatif à l’interprétation et à l’exécution du présent contrat, qui ne peut être résolu à l’amiable, est tranché par la Cour Supérieure des Comptes et du Contentieux Administratif.</p>
    <p class="contract-article"><strong>Article 19.- Fin du contrat</strong></p>
    <p>Le présent contrat prend fin de plein droit le <strong>{{date_fin}}</strong>.</p>
    <p>De même ce contrat prend automatiquement fin et sans aucune responsabilité pour aucune des parties :</p>
    <ul>
      <li>Par le décès de la Contractante ;</li>
      <li>Par le consentement mutuel des parties ;</li>
      <li>En cas d’incapacité dûment constatée de la Contractante ;</li>
      <li>Avec le départ du Premier Ministre ou Ministre ou Secrétaire d’État ;</li>
      <li>Dans les autres cas prévus par la loi.</li>
    </ul>
    <p class="contract-article"><strong>Article 20.- Loi applicable</strong></p>
    <p>Pour tout ce qui n’est pas stipulé dans le présent contrat, les parties se réfèrent aux lois régissant la matière.</p>
    <p class="contract-article"><strong>Article 21.- Déclaration sur l’honneur</strong></p>
    <p>La Contractante déclare sur l’honneur que :</p>
    <ul>
      <li>Elle ne détient, à la date de la prise d’effet du contrat, aucun autre emploi non autorisé au sein de l’Administration Publique Nationale ;</li>
      <li>Elle reconnaît qu’elle ne peut pas détenir aucun autre emploi au sein de l’Administration Publique Nationale pendant la durée du contrat, à l'exception d’autres emplois dans le domaine de l’enseignement, conformément aux dispositions légales et réglementaires applicables ;</li>
      <li>Tous documents et informations communiqués sont authentiques, complets et exacts.</li>
    </ul>
    <p class="contract-article"><strong>Article 22.- Durée du contrat</strong></p>
    <p>Le contrat est conclu pour une période de <strong>{{duration_months_text}}</strong> (<strong>{{duration_months_padded}}</strong>) mois allant du <strong>{{date_debut}}</strong> au <strong>{{date_fin}}</strong>. Ledit contrat est fait pour une durée comprise dans les limites de l’exercice en cours et n’est en aucun cas renouvelé par tacite reconduction.</p>
    <p class="contract-article"><strong>Article 23.- Rémunération</strong></p>
    <p>L’État haïtien verse mensuellement à la Contractante le montant de <strong>{{salary_text}}</strong> Gourdes (Gdes <strong>{{salary_number}}</strong>) gourdes en prélevant les retenues exigées par la loi.</p>
    <p class="contract-made-at">Fait à Port-au-Prince, en quadruple original et de bonne foi, le <strong>{{date_debut}}</strong>.</p>
    <div class="contract-signatures" aria-label="Signatures">
      <div><p><strong>{{minister_signature}}</strong></p><p><strong>Ministre</strong></p></div>
      <div><p><strong>{{first_name}} {{last_name}}</strong></p><p><strong>Contractante</strong></p></div>
    </div>
    <span class="contract-page-number" aria-hidden="true">4</span>
  </section>
</div>
<!-- contract-variant:male -->
<div class="draft-doc" data-contract-layout="service-2026">
  <section class="contract-sheet" data-page="1" style="--contract-leading: 14pt">
    <div class="contract-header"><span>No………………………………..</span><span>Port-au-Prince, le…………………………</span></div>
    <p class="contract-title"><strong><u>CONTRAT DE SERVICE</u></strong></p>
    <p><strong>Entre les soussignés :</strong></p>
    <p>L’État Haïtien, représenté par <strong>{{minister_name}}</strong>, {{minister_identified}} par son numéro d’identification nationale unique (NINU) : <strong>{{minister_ninu}}</strong> et {{minister_immatriculated}} fiscalement au numéro : <strong>{{minister_nif}}</strong>, demeurant et {{minister_domiciled}} au <strong>{{minister_address}}</strong>, agissant en sa qualité de Ministre de la Santé Publique et de la Population, ci-après dénommé « l’Employeur » ;</p>
    <p><strong>Et</strong></p>
    <p><strong>Monsieur {{first_name}} {{last_name}}</strong>, identifié par son numéro d’identification nationale unique (NINU) : <strong>{{ninu}}</strong> et immatriculé fiscalement au numéro <strong>{{nif}}</strong>, demeurant et domicilié {{address_prefixed}}, ci-après dénommé « le Contractant » ;</p>
    <p>Considérant que le Ministère de la Santé Publique et de la Population a besoin d’un membre de cabinet ;</p>
    <p>Considérant que le Décret du 17 mai 2005 portant révision du statut général de la fonction publique détermine les principes de recrutement des agents publics contractuels ;</p>
    <p>Considérant que suivant l’article 55 du Décret du 17 mai 2005 portant organisation de l’administration centrale de l’État dispose que les membres de cabinet sont liés à l’État par un contrat de droit public ;</p>
    <p>Considérant que l’article 54 de l’Arrêté du 29 mars 2017 relatif au train de vie de l’État exige que les membres de cabinet doivent soumettre leur curriculum vitae, les documents académiques justificatifs et autres documents pertinents tels que la déclaration définitive d’impôts, le certificat de bonne vie et mœurs, et tous autres documents nécessaires ;</p>
    <p>Considérant que la Circulaire 003 du Premier ministre du 11 décembre 2024 rappelle le nombre de membres de cabinet des Ministres et des Secrétaires d’État et des exigences légales y afférentes ;</p>
    <p>Considérant que suivant l’article 5.10 de la loi du 12 mars 2014 portant prévention et répression de la corruption, tout recrutement effectué au mépris de la loi est considéré comme un acte de corruption qualifié de favoritisme entraînant une peine de prison d’un an à trois ans et l’interdiction d’exercer une fonction dans l'Administration Publique Nationale pour une durée de cinq ans ;</p>
    <p>Considérant que le Ministre a fait choix de <strong>Monsieur {{first_name}} {{last_name}}</strong> comme membre de son cabinet ;</p>
    <p>Considérant qu’il convient de préciser dans un contrat les conditions de l’emploi du Contractant ;</p>
    <p>Vu le code du visa préalable……….. …………. du contrôleur financier.</p>
    <p>Vu l’avis numéro : …………………... de la Cour Supérieure des Comptes et du Contentieux Administratif (CSCCA) en date du ……………………………………</p>
    <p><strong>Il A ETE CONVENU ET ARRETE CE QUI SUIT</strong></p>
    <p class="contract-article"><strong>Article 1.- Objet du contrat</strong></p>
    <p>L’Employeur engage le Contractant, qui l’accepte, à titre de Membre de Cabinet au sein du Ministère de la Santé Publique et de la Population.</p>
    <p class="contract-article"><strong>Article 2.- Documents contractuels</strong></p>
    <p>Les documents contractuels sont les suivants :</p>
    <ul>
      <li>Copie de la carte d’identification nationale (CIN) du Contractant ;</li>
    </ul>
    <span class="contract-page-number" aria-hidden="true">1</span>
  </section>
  <section class="contract-sheet" data-page="2" style="--contract-leading: 14.5pt">
    <ul>
      <li>Termes de référence (TDR) ;</li>
      <li>Copie du matricule fiscal valide du Contractant ;</li>
      <li>Contrat dûment signé par les deux parties ;</li>
      <li>Curriculum vitae du Contractant ;</li>
      <li>Copies des documents professionnels et académiques requis ;</li>
      <li>Copie du certificat de la déclaration définitive d'impôt sur le revenu du Contractant.</li>
    </ul>
    <p class="contract-article"><strong>Article 3.- Obligations de l’Employeur</strong></p>
    <p>L’Employeur s'engage à :</p>
    <ul>
      <li>Respecter les droits du Contractant ;</li>
      <li>Verser au Contractant la rémunération prévue à l'article 23 du présent contrat ;</li>
      <li>Fournir au Contractant les moyens nécessaires pour accomplir ses tâches ;</li>
      <li>Garantir au Contractant les conditions de travail appropriées.</li>
    </ul>
    <p class="contract-article"><strong>Article 4.- Obligations du Contractant</strong></p>
    <p>Le Contractant s’engage à :</p>
    <ul>
      <li>Accomplir ses tâches avec compétence, loyauté et dévouement ;</li>
      <li>Fournir ses services tels que définis dans les termes de référence ;</li>
      <li>Respecter la Constitution et les lois de la République.</li>
    </ul>
    <p class="contract-article"><strong>Article 5.- Statut du Contractant</strong></p>
    <p>Le Contractant a le statut d’agent public contractuel. Il ne peut être considéré, à quelque fin que ce soit, comme fonctionnaire de l’Etat dans le cadre du présent contrat et ne peut en conséquence prétendre à des droits autres que ceux contenus dans le présent contrat.</p>
    <p class="contract-article"><strong>Article 6.- Respect de la légalité</strong></p>
    <p>Le contractant reconnaît qu’il est astreint au respect de la loi dans tous ses agissements sous peine d’engager sa responsabilité propre aux plans disciplinaire, pénal et civil.</p>
    <p class="contract-article"><strong>Article 7.- Déontologie et éthique</strong></p>
    <p>Le Contractant est tenu à l'observance stricte de l’arrêté du 2 avril 2013 définissant la règle déontologique applicable aux agents de la Fonction Publique.</p>
    <p>Les prescriptions imposables aux fonctionnaires publics valent également pour le Contractant.</p>
    <p class="contract-article"><strong>Article 8.- Incompatibilité et conflits d'intérêt</strong></p>
    <p>Toutes les dispositions relatives aux incompatibilités et aux conflits d'intérêt prescrites par la loi et la réglementation s’appliquent au Contractant.</p>
    <p class="contract-article"><strong>Article 9.- Horaire de travail</strong></p>
    <p>Le Contractant s’engage à travailler <strong>QUARANTE HEURES (40 HEURES)</strong> par semaine selon l’horaire de travail fixé dans les TDR. Toutefois, il peut être appelé, au besoin, à travailler au-delà des jours et heures établis dans l’horaire.</p>
    <p class="contract-article"><strong>Article 10.- Droits de propriété</strong></p>
    <p>Le Contractant reconnaît que toute étude ou toute œuvre qu’il produit dans le cadre de l'exécution du présent contrat est la propriété exclusive de l'Employeur.</p>
    <p>Il est interdit au contractant de détruire et de détourner des dossiers, pièces ou documents de service produits.</p>
    <span class="contract-page-number" aria-hidden="true">2</span>
  </section>
  <section class="contract-sheet" data-page="3" style="--contract-leading: 14.75pt">
    <p class="contract-article"><strong>Article 11.- Responsabilité relative aux matériels et aux documents de service</strong></p>
    <p>Le Contractant reconnaît que les matériels et les documents mis à sa disposition pour les besoins du service restent et demeurent la propriété de l’Etat Haïtien et qu’il doit les gérer en bon père de famille.</p>
    <p>Il engage sa responsabilité en cas de vol, perte, détérioration ou dégradation, ou toute autre cause pouvant affecter le bon fonctionnement ou la valeur des matériels et documents pour lesquels il ne peut pas se dégager de sa responsabilité directe.</p>
    <p>Les matériels et documents de service doivent être restitués à la demande de l’Employeur, à la fin ou à la résiliation du contrat.</p>
    <p class="contract-article"><strong>Article 12.- Obligation de confidentialité</strong></p>
    <p>Le Contractant s’abstient de communiquer à toute personne, toute entité ou à tout organisme généralement quelconque, les documents et informations dont il aurait eu connaissance dans le cadre de l’exécution de ses tâches, conformément au présent contrat.</p>
    <p class="contract-article"><strong>Article 13- Obligations de réserve et de discrétion professionnelle</strong></p>
    <p>Le contractant est tenu à une obligation de réserve et doit notamment s’abstenir, même en dehors du service, de tout acte incompatible avec la dignité du service public.</p>
    <p>Il est lié par l’obligation de discrétion professionnelle pour tout ce qui concerne les faits, les informations et les documents dont il a connaissance dans le cadre de son travail.</p>
    <p class="contract-article"><strong>Article 14.- Normes de conduite</strong></p>
    <p>Le Contractant ne doit se livrer à aucune activité incompatible avec la mission du Ministère de la Santé Publique et de la Population ou à l’accomplissement des tâches définies dans les TDR. Il doit s’abstenir de tous comportements ou actions susceptibles de nuire aux intérêts de l’État.</p>
    <p class="contract-article"><strong>Article 15.- Discipline</strong></p>
    <p>Le Contractant reconnaît que le manquement à ses obligations contractuelles constitue une faute disciplinaire qui l’expose à un avertissement sans préjudice des sanctions civiles et pénales.</p>
    <p>Trois (3) avertissements entraînent la résiliation du contrat.</p>
    <p class="contract-article"><strong>Article 16.- Congé</strong></p>
    <p>Le Contractant bénéficie d’un congé dont la durée est calculée sur la base d’un (1) jour de congé par mois de travail. Le congé est accordé sur demande et en fonction des nécessités de service suite aux recommandations du Superviseur.</p>
    <p class="contract-article"><strong>Article 17.- Résiliation</strong></p>
    <p>Le présent contrat sera résilié de plein droit et sans indemnité :</p>
    <ul>
      <li>Suite à une évaluation défavorable ;</li>
      <li>En cas d’irrégularité et d’insatisfaction manifeste dans les prestations ;</li>
      <li>En cas d’absence non justifiée durant trois (3) jours ouvrables consécutifs ;</li>
      <li>Pour non-respect de l’une des clauses du contrat ;</li>
      <li>En cas de conflits d’intérêt et d’incompatibilité ;</li>
      <li>Pour faute grave du Contractant ;</li>
      <li>En cas de détention suite à une poursuite pénale ;</li>
      <li>Après trois (3) avertissements ;</li>
      <li>En cas de cumul d’emploi non autorisé dans l’Administration Publique.</li>
    </ul>
    <span class="contract-page-number" aria-hidden="true">3</span>
  </section>
  <section class="contract-sheet" data-page="4" style="--contract-leading: 15pt">
    <p class="contract-article"><strong>Article 18- Règlement des différends</strong></p>
    <p>Tout différend relatif à l’interprétation et à l’exécution du présent contrat, qui ne peut être résolu à l’amiable, est tranché par la Cour Supérieure des Comptes et du Contentieux Administratif.</p>
    <p class="contract-article"><strong>Article 19.- Fin du contrat</strong></p>
    <p>Le présent contrat prend fin de plein droit le <strong>{{date_fin}}</strong>.</p>
    <p>De même ce contrat prend automatiquement fin et sans aucune responsabilité pour aucune des parties :</p>
    <ul>
      <li>Par le décès du Contractant ;</li>
      <li>Par le consentement mutuel des parties ;</li>
      <li>En cas d’incapacité dûment constatée du Contractant ;</li>
      <li>Avec le départ du Premier Ministre ou Ministre ou Secrétaire d’État ;</li>
      <li>Dans les autres cas prévus par la loi.</li>
    </ul>
    <p class="contract-article"><strong>Article 20.- Loi applicable</strong></p>
    <p>Pour tout ce qui n’est pas stipulé dans le présent contrat, les parties se réfèrent aux lois régissant la matière.</p>
    <p class="contract-article"><strong>Article 21.- Déclaration sur l’honneur</strong></p>
    <p>Le Contractant déclare sur l’honneur que :</p>
    <ul>
      <li>Il ne détient, à la date de la prise d’effet du contrat, aucun autre emploi non autorisé au sein de l’Administration Publique Nationale ;</li>
      <li>Il reconnaît qu’il ne peut pas détenir aucun autre emploi au sein de l’Administration Publique Nationale pendant la durée du contrat, à l'exception d’autres emplois dans le domaine de l’enseignement, conformément aux dispositions légales et réglementaires applicables ;</li>
      <li>Tous documents et informations communiqués sont authentiques, complets et exacts.</li>
    </ul>
    <p class="contract-article"><strong>Article 22.- Durée du contrat</strong></p>
    <p>Le contrat est conclu pour une période de <strong>{{duration_months_text}}</strong> (<strong>{{duration_months_padded}}</strong>) mois allant du <strong>{{date_debut}}</strong> au <strong>{{date_fin}}</strong>. Ledit contrat est fait pour une durée comprise dans les limites de l’exercice en cours et n’est en aucun cas renouvelé par tacite reconduction.</p>
    <p class="contract-article"><strong>Article 23.- Rémunération</strong></p>
    <p>L’État haïtien verse mensuellement au Contractant le montant de <strong>{{salary_text}}</strong> Gourdes (Gdes : <strong>{{salary_number}}</strong>) gourdes en prélevant les retenues exigées par la loi.</p>
    <p class="contract-made-at">Fait à Port-au-Prince, en quadruple original et de bonne foi, le <strong>{{date_debut}}</strong>.</p>
    <div class="contract-signatures" aria-label="Signatures">
      <div><p><strong>{{minister_signature}}</strong></p><p><strong>Ministre</strong></p></div>
      <div><p><strong>{{first_name}} {{last_name}}</strong></p><p><strong>Contractant</strong></p></div>
    </div>
    <span class="contract-page-number" aria-hidden="true">4</span>
  </section>
</div>`,
    css: contractDraftCss
  },
  {
    id: CONTRACT_DRAFT_IDS_2026.other,
    name: 'Autres catégories',
    html: `<!-- contract-variant:female -->
<div class="draft-doc" data-contract-layout="service-2026">
  <section class="contract-sheet" data-page="1" style="--contract-leading: 15.25pt">
    <div class="contract-header"><span>No………………………………..</span><span>Port-au-Prince, le…………………………</span></div>
    <p class="contract-title"><strong><u>CONTRAT DE SERVICE</u></strong></p>
    <p><strong>Entre les soussignés :</strong></p>
    <p>L’État Haïtien, représenté par <strong>{{minister_name}}</strong>, {{minister_identified}} par son numéro d’identification nationale unique (NINU) : <strong>{{minister_ninu}}</strong> et {{minister_immatriculated}} fiscalement au numéro : <strong>{{minister_nif}}</strong>, demeurant et {{minister_domiciled}} au <strong>{{minister_address}}</strong>, agissant en sa qualité de Ministre de la Santé Publique et de la Population, ci-après dénommé « l’Employeur » ;</p>
    <p><strong>Et</strong></p>
    <p><strong>Madame {{first_name}} {{last_name}}</strong>, identifiée par son numéro d’identification nationale unique (NINU) : <strong>{{ninu}}</strong> et immatriculée fiscalement au numéro <strong>{{nif}}</strong>, demeurant et domiciliée {{address_prefixed}}, ci-après dénommée « la Contractante » ;</p>
    <p>Considérant que <strong>{{assignment_subject}}</strong> a besoin d’une agente publique contractuelle ;</p>
    <p>Considérant que le décret du 17 mai 2005 portant révision du statut général de la fonction publique détermine les principes de recrutement des agents publics contractuels ;</p>
    <p>Considérant que suivant l’article 5.10 de la loi du 12 mars 2014 portant prévention et répression de la corruption, tout recrutement effectué au mépris de la loi est considéré comme un acte de corruption qualifié de favoritisme entraînant une peine de prison d’un an à trois ans et l’interdiction d’exercer une fonction dans l'Administration Publique Nationale pour une durée de cinq ans ;</p>
    <p>Considérant que le Ministre a fait choix de <strong>Madame {{first_name}} {{last_name}}</strong> ;</p>
    <p>Considérant qu’il convient de préciser dans un contrat les conditions de l’emploi de la Contractante ;</p>
    <p>Vu le code du visa préalable……….. …………. du contrôleur financier.</p>
    <p>Vu l’avis numéro : …………………... de la Cour Supérieure des Comptes et du Contentieux Administratif (CSCCA) en date du ……………………………………</p>
    <p><strong>Il A ETE CONVENU ET ARRETE CE QUI SUIT</strong></p>
    <p class="contract-article"><strong>Article 1.- Objet du contrat</strong></p>
    <p>L’Employeur engage la Contractante, qui l’accepte, à titre <strong>{{position_prefixed}}</strong>, au sein <strong>{{assignment_of}}</strong>.</p>
    <p class="contract-article"><strong>Article 2.- Documents contractuels</strong></p>
    <p>Les documents contractuels sont les suivants :</p>
    <ul>
      <li>Copie de la carte d’identification nationale (CIN) de la Contractante ;</li>
      <li>Copie du matricule fiscal valide de la Contractante ;</li>
      <li>Contrat dûment signé par les deux parties ;</li>
      <li>Curriculum vitae de la Contractante ;</li>
      <li>Copies des documents professionnels et académiques requis ;</li>
      <li>Copie du certificat de la déclaration définitive d'impôt sur le revenu de la Contractante.</li>
    </ul>
    <span class="contract-page-number" aria-hidden="true">1</span>
  </section>
  <section class="contract-sheet" data-page="2" style="--contract-leading: 14.75pt">
    <p class="contract-article"><strong>Article 3.- Obligations de l’Employeur</strong></p>
    <p>L’Employeur s'engage à :</p>
    <ul>
      <li>Respecter les droits de la Contractante ;</li>
      <li>Verser à la Contractante la rémunération prévue à l'article 23 du présent contrat ;</li>
      <li>Fournir à la Contractante les moyens nécessaires pour accomplir ses tâches ;</li>
      <li>Garantir à la Contractante les conditions de travail appropriées.</li>
    </ul>
    <p class="contract-article"><strong>Article 4.- Obligations de la Contractante</strong></p>
    <p>La Contractante s’engage à :</p>
    <ul>
      <li>Accomplir ses tâches avec compétence, loyauté et dévouement ;</li>
      <li>Fournir ses services tels que définis dans les termes de référence ;</li>
      <li>Respecter la Constitution et les lois de la République.</li>
    </ul>
    <p class="contract-article"><strong>Article 5.- Statut de la Contractante</strong></p>
    <p>La Contractante a le statut d’agente publique contractuelle. Elle ne peut être considérée, à quelque fin que ce soit, comme fonctionnaire de l’Etat dans le cadre du présent contrat et ne peut en conséquence prétendre à des droits autres que ceux contenus dans le présent contrat.</p>
    <p class="contract-article"><strong>Article 6.- Respect de la légalité</strong></p>
    <p>La Contractante reconnaît qu’elle est astreinte au respect de la loi dans tous ses agissements sous peine d’engager sa responsabilité propre aux plans disciplinaire, pénal et civil.</p>
    <p class="contract-article"><strong>Article 7.- Déontologie et éthique</strong></p>
    <p>La Contractante est tenue à l'observance stricte de l’arrêté du 2 avril 2013 définissant la règle déontologique applicable aux agents de la Fonction Publique.</p>
    <p>Les prescriptions imposables aux fonctionnaires publics valent également pour la Contractante.</p>
    <p class="contract-article"><strong>Article 8.- Incompatibilité et conflits d'intérêt</strong></p>
    <p>Toutes les dispositions relatives aux incompatibilités et aux conflits d'intérêt prescrites par la loi et la réglementation s’appliquent à la Contractante.</p>
    <p class="contract-article"><strong>Article 9.- Horaire de travail</strong></p>
    <p>La Contractante s’engage à travailler <strong>QUARANTE HEURES (40 HEURES)</strong> par semaine selon l’horaire de travail fixé dans les TDR. Toutefois, elle peut être appelée, au besoin, à travailler au-delà des jours et heures établis dans l’horaire.</p>
    <p class="contract-article"><strong>Article 10.- Droits de propriété</strong></p>
    <p>La Contractante reconnaît que toute étude ou toute œuvre qu’elle produit dans le cadre de l'exécution du présent contrat est la propriété exclusive de l'Employeur.</p>
    <p>Il est interdit à la Contractante de détruire et de détourner des dossiers, pièces ou documents de service produits.</p>
    <p class="contract-article"><strong>Article 11.- Responsabilité relative aux matériels et aux documents de service</strong></p>
    <p>La Contractante reconnaît que les matériels et les documents mis à sa disposition pour les besoins du service restent et demeurent la propriété de l’Etat Haïtien et qu’elle doit les gérer en bonne mère de famille.</p>
    <span class="contract-page-number" aria-hidden="true">2</span>
  </section>
  <section class="contract-sheet" data-page="3" style="--contract-leading: 16.25pt">
    <p>Elle engage sa responsabilité en cas de vol, perte, détérioration ou dégradation, ou toute autre cause pouvant affecter le bon fonctionnement ou la valeur des matériels et documents pour lesquels elle ne peut pas se dégager de sa responsabilité directe.</p>
    <p>Les matériels et documents de service doivent être restitués à la demande de l’Employeur, à la fin ou à la résiliation du contrat.</p>
    <p class="contract-article"><strong>Article 12.-Obligation de confidentialité</strong></p>
    <p>La Contractante s’abstient de communiquer à toute personne, toute entité ou à tout organisme généralement quelconque, les documents et informations dont elle aurait eu connaissance dans le cadre de l’exécution de ses tâches, conformément au présent contrat.</p>
    <p class="contract-article"><strong>Article 13- Obligations de réserve et de discrétion professionnelle</strong></p>
    <p>La Contractante est tenue à une obligation de réserve et doit notamment s’abstenir, même en dehors du service, de tout acte incompatible avec la dignité du service public.</p>
    <p>Elle est liée par l’obligation de discrétion professionnelle pour tout ce qui concerne les faits, les informations et les documents dont elle a connaissance dans le cadre de son travail.</p>
    <p class="contract-article"><strong>Article 14.- Normes de conduite</strong></p>
    <p>La Contractante ne doit se livrer à aucune activité incompatible avec la mission <strong>{{assignment_of}}</strong> ou à l’accomplissement des tâches définies dans les TDR. Elle doit s’abstenir de tous comportements ou actions susceptibles de nuire aux intérêts de l’État.</p>
    <p class="contract-article"><strong>Article 15.- Discipline</strong></p>
    <p>La Contractante reconnaît que le manquement à ses obligations contractuelles constitue une faute disciplinaire qui l’expose à un avertissement sans préjudice des sanctions civiles et pénales.</p>
    <p>Trois (3) avertissements entraînent la résiliation du contrat.</p>
    <p class="contract-article"><strong>Article 16.- Congé</strong></p>
    <p>La Contractante bénéficie d’un congé dont la durée est calculée sur la base d’un (1) jour de congé par mois de travail. Le congé est accordé sur demande et en fonction des nécessités de service suite aux recommandations du Superviseur.</p>
    <p class="contract-article"><strong>Article 17.- Résiliation</strong></p>
    <p>Le présent contrat sera résilié de plein droit et sans indemnité :</p>
    <ul>
      <li>Suite à une évaluation défavorable ;</li>
      <li>En cas d’irrégularité et d’insatisfaction manifeste dans les prestations ;</li>
      <li>En cas d’absence non justifiée durant trois (3) jours ouvrables consécutifs ;</li>
      <li>Pour non-respect de l’une des clauses du contrat ;</li>
      <li>En cas de conflits d’intérêt et d’incompatibilité ;</li>
      <li>Pour faute grave de la Contractante ;</li>
      <li>En cas de détention suite à une poursuite pénale ;</li>
      <li>Après trois (3) avertissements ;</li>
      <li>En cas de cumul d’emploi non autorisé dans l’Administration Publique.</li>
    </ul>
    <span class="contract-page-number" aria-hidden="true">3</span>
  </section>
  <section class="contract-sheet" data-page="4" style="--contract-leading: 15.5pt">
    <p class="contract-article"><strong>Article 18- Règlement des différends</strong></p>
    <p>Tout différend relatif à l’interprétation et à l’exécution du présent contrat, qui ne peut être résolu à l’amiable, est tranché par la Cour Supérieure des Comptes et du Contentieux Administratif.</p>
    <p class="contract-article"><strong>Article 19.- Fin du contrat</strong></p>
    <p>Le présent contrat prend fin de plein droit le <strong>{{date_fin}}</strong>.</p>
    <p>De même ce contrat prend automatiquement fin et sans aucune responsabilité pour aucune des parties :</p>
    <ul>
      <li>Par le décès de la Contractante ;</li>
      <li>Par le consentement mutuel des parties ;</li>
      <li>En cas d’incapacité dûment constatée de la Contractante ;</li>
      <li>Dans les autres cas prévus par la loi.</li>
    </ul>
    <p class="contract-article"><strong>Article 20.- Loi applicable</strong></p>
    <p>Pour tout ce qui n’est pas stipulé dans le présent contrat, les parties se réfèrent aux lois régissant la matière.</p>
    <p class="contract-article"><strong>Article 21.- Déclaration sur l’honneur</strong></p>
    <p>La Contractante déclare sur l’honneur que :</p>
    <ul>
      <li>Elle ne détient, à la date de la prise d’effet du contrat, aucun autre emploi non autorisé au sein de l’Administration Publique Nationale ;</li>
      <li>Elle reconnaît qu’elle ne peut pas détenir aucun autre emploi au sein de l’Administration Publique Nationale pendant la durée du contrat, à l'exception d’autres emplois dans le domaine de l’enseignement, conformément aux dispositions légales et réglementaires applicables ;</li>
      <li>Tous documents et informations communiqués sont authentiques, complets et exacts.</li>
    </ul>
    <p class="contract-article"><strong>Article 22.- Durée du contrat</strong></p>
    <p>Le contrat est conclu pour une période de <strong>{{duration_months_text}}</strong> (<strong>{{duration_months_padded}}</strong>) mois allant du <strong>{{date_debut}}</strong> au <strong>{{date_fin}}</strong>. Ledit contrat est fait pour une durée comprise dans les limites de l’exercice en cours et n’est en aucun cas renouvelé par tacite reconduction.</p>
    <p class="contract-article"><strong>Article 23.- Rémunération</strong></p>
    <p>L’État haïtien verse mensuellement à la Contractante le montant de <strong>{{salary_text}}</strong> Gourdes (Gdes <strong>{{salary_number}}</strong>) gourdes en prélevant les retenues exigées par la loi.</p>
    <p class="contract-made-at">Fait à Port-au-Prince, en quadruple original et de bonne foi, le <strong>{{date_debut}}</strong>.</p>
    <div class="contract-signatures" aria-label="Signatures">
      <div><p><strong>{{minister_signature}}</strong></p><p><strong>Ministre</strong></p></div>
      <div><p><strong>{{first_name}} {{last_name}}</strong></p><p><strong>Contractante</strong></p></div>
    </div>
    <span class="contract-page-number" aria-hidden="true">4</span>
  </section>
</div>
<!-- contract-variant:male -->
<div class="draft-doc" data-contract-layout="service-2026">
  <section class="contract-sheet" data-page="1" style="--contract-leading: 15.25pt">
    <div class="contract-header"><span>No………………………………..</span><span>Port-au-Prince, le…………………………</span></div>
    <p class="contract-title"><strong><u>CONTRAT DE SERVICE</u></strong></p>
    <p><strong>Entre les soussignés :</strong></p>
    <p>L’État Haïtien, représenté par <strong>{{minister_name}}</strong>, {{minister_identified}} par son numéro d’identification nationale unique (NINU) : <strong>{{minister_ninu}}</strong> et {{minister_immatriculated}} fiscalement au numéro : <strong>{{minister_nif}}</strong>, demeurant et {{minister_domiciled}} au <strong>{{minister_address}}</strong>, agissant en sa qualité de Ministre de la Santé Publique et de la Population, ci-après dénommé « l’Employeur » ;</p>
    <p><strong>Et</strong></p>
    <p><strong>Monsieur {{first_name}} {{last_name}}</strong>, identifié par son numéro d’identification nationale unique (NINU) : <strong>{{ninu}}</strong> et immatriculé fiscalement au numéro <strong>{{nif}}</strong>, demeurant et domicilié {{address_prefixed}}, ci-après dénommé « le Contractant » ;</p>
    <p>Considérant que <strong>{{assignment_subject}}</strong> a besoin d’un agent public contractuel ;</p>
    <p>Considérant que le décret du 17 mai 2005 portant révision du statut général de la fonction publique détermine les principes de recrutement des agents publics contractuels ;</p>
    <p>Considérant que suivant l’article 5.10 de la loi du 12 mars 2014 portant prévention et répression de la corruption, tout recrutement effectué au mépris de la loi est considéré comme un acte de corruption qualifié de favoritisme entraînant une peine de prison d’un an à trois ans et l’interdiction d’exercer une fonction dans l'Administration Publique Nationale pour une durée de cinq ans ;</p>
    <p>Considérant que le Ministre a fait choix de <strong>Monsieur {{first_name}} {{last_name}}</strong> ;</p>
    <p>Considérant qu’il convient de préciser dans un contrat les conditions de l’emploi du Contractant ;</p>
    <p>Vu le code du visa préalable……….. …………. du contrôleur financier.</p>
    <p>Vu l’avis numéro : …………………... de la Cour Supérieure des Comptes et du Contentieux Administratif (CSCCA) en date du ……………………………………</p>
    <p><strong>Il A ETE CONVENU ET ARRETE CE QUI SUIT</strong></p>
    <p class="contract-article"><strong>Article 1.- Objet du contrat</strong></p>
    <p>L’Employeur engage le Contractant, qui l’accepte, à titre <strong>{{position_prefixed}}</strong>, au sein <strong>{{assignment_of}}</strong>.</p>
    <p class="contract-article"><strong>Article 2.- Documents contractuels</strong></p>
    <p>Les documents contractuels sont les suivants :</p>
    <ul>
      <li>Copie de la carte d’identification nationale (CIN) du Contractant ;</li>
      <li>Copie du matricule fiscal valide du Contractant ;</li>
      <li>Contrat dûment signé par les deux parties ;</li>
      <li>Curriculum vitae du Contractant ;</li>
      <li>Copies des documents professionnels et académiques requis ;</li>
      <li>Copie du certificat de la déclaration définitive d'impôt sur le revenu du Contractant.</li>
    </ul>
    <span class="contract-page-number" aria-hidden="true">1</span>
  </section>
  <section class="contract-sheet" data-page="2" style="--contract-leading: 14.75pt">
    <p class="contract-article"><strong>Article 3.- Obligations de l’Employeur</strong></p>
    <p>L’Employeur s'engage à :</p>
    <ul>
      <li>Respecter les droits du Contractant ;</li>
      <li>Verser au Contractant la rémunération prévue à l'article 23 du présent contrat ;</li>
      <li>Fournir au Contractant les moyens nécessaires pour accomplir ses tâches ;</li>
      <li>Garantir au Contractant les conditions de travail appropriées.</li>
    </ul>
    <p class="contract-article"><strong>Article 4.- Obligations du Contractant</strong></p>
    <p>Le Contractant s’engage à :</p>
    <ul>
      <li>Accomplir ses tâches avec compétence, loyauté et dévouement ;</li>
      <li>Fournir ses services tels que définis dans les termes de référence ;</li>
      <li>Respecter la Constitution et les lois de la République.</li>
    </ul>
    <p class="contract-article"><strong>Article 5.- Statut du Contractant</strong></p>
    <p>Le Contractant a le statut d’agent public contractuel. Il ne peut être considéré, à quelque fin que ce soit, comme fonctionnaire de l’Etat dans le cadre du présent contrat et ne peut en conséquence prétendre à des droits autres que ceux contenus dans le présent contrat.</p>
    <p class="contract-article"><strong>Article 6.- Respect de la légalité</strong></p>
    <p>Le Contractant reconnaît qu’il est astreint au respect de la loi dans tous ses agissements sous peine d’engager sa responsabilité propre aux plans disciplinaire, pénal et civil.</p>
    <p class="contract-article"><strong>Article 7.- Déontologie et éthique</strong></p>
    <p>Le Contractant est tenu à l'observance stricte de l’arrêté du 2 avril 2013 définissant la règle déontologique applicable aux agents de la Fonction Publique.</p>
    <p>Les prescriptions imposables aux fonctionnaires publics valent également pour le Contractant.</p>
    <p class="contract-article"><strong>Article 8.- Incompatibilité et conflits d'intérêt</strong></p>
    <p>Toutes les dispositions relatives aux incompatibilités et aux conflits d'intérêt prescrites par la loi et la réglementation s’appliquent au Contractant.</p>
    <p class="contract-article"><strong>Article 9.- Horaire de travail</strong></p>
    <p>Le Contractant s’engage à travailler <strong>QUARANTE HEURES (40 HEURES)</strong> par semaine selon l’horaire de travail fixé dans les TDR. Toutefois, il peut être appelé, au besoin, à travailler au-delà des jours et heures établis dans l’horaire.</p>
    <p class="contract-article"><strong>Article 10.- Droits de propriété</strong></p>
    <p>Le Contractant reconnaît que toute étude ou toute œuvre qu’il produit dans le cadre de l'exécution du présent contrat est la propriété exclusive de l'Employeur.</p>
    <p>Il est interdit au Contractant de détruire et de détourner des dossiers, pièces ou documents de service produits.</p>
    <p class="contract-article"><strong>Article 11.- Responsabilité relative aux matériels et aux documents de service</strong></p>
    <p>Le Contractant reconnaît que les matériels et les documents mis à sa disposition pour les besoins du service restent et demeurent la propriété de l’Etat Haïtien et qu’il doit les gérer en bon père de famille.</p>
    <span class="contract-page-number" aria-hidden="true">2</span>
  </section>
  <section class="contract-sheet" data-page="3" style="--contract-leading: 16.25pt">
    <p>Il engage sa responsabilité en cas de vol, perte, détérioration ou dégradation, ou toute autre cause pouvant affecter le bon fonctionnement ou la valeur des matériels et documents pour lesquels il ne peut pas se dégager de sa responsabilité directe.</p>
    <p>Les matériels et documents de service doivent être restitués à la demande de l’Employeur, à la fin ou à la résiliation du contrat.</p>
    <p class="contract-article"><strong>Article 12.-Obligation de confidentialité</strong></p>
    <p>Le Contractant s’abstient de communiquer à toute personne, toute entité ou à tout organisme généralement quelconque, les documents et informations dont il aurait eu connaissance dans le cadre de l’exécution de ses tâches, conformément au présent contrat.</p>
    <p class="contract-article"><strong>Article 13- Obligations de réserve et de discrétion professionnelle</strong></p>
    <p>Le Contractant est tenu à une obligation de réserve et doit notamment s’abstenir, même en dehors du service, de tout acte incompatible avec la dignité du service public.</p>
    <p>Il est lié par l’obligation de discrétion professionnelle pour tout ce qui concerne les faits, les informations et les documents dont il a connaissance dans le cadre de son travail.</p>
    <p class="contract-article"><strong>Article 14.- Normes de conduite</strong></p>
    <p>Le Contractant ne doit se livrer à aucune activité incompatible avec la mission <strong>{{assignment_of}}</strong> ou à l’accomplissement des tâches définies dans les TDR. Il doit s’abstenir de tous comportements ou actions susceptibles de nuire aux intérêts de l’État.</p>
    <p class="contract-article"><strong>Article 15.- Discipline</strong></p>
    <p>Le Contractant reconnaît que le manquement à ses obligations contractuelles constitue une faute disciplinaire qui l’expose à un avertissement sans préjudice des sanctions civiles et pénales.</p>
    <p>Trois (3) avertissements entraînent la résiliation du contrat.</p>
    <p class="contract-article"><strong>Article 16.- Congé</strong></p>
    <p>Le Contractant bénéficie d’un congé dont la durée est calculée sur la base d’un (1) jour de congé par mois de travail. Le congé est accordé sur demande et en fonction des nécessités de service suite aux recommandations du Superviseur.</p>
    <p class="contract-article"><strong>Article 17.- Résiliation</strong></p>
    <p>Le présent contrat sera résilié de plein droit et sans indemnité :</p>
    <ul>
      <li>Suite à une évaluation défavorable ;</li>
      <li>En cas d’irrégularité et d’insatisfaction manifeste dans les prestations ;</li>
      <li>En cas d’absence non justifiée durant trois (3) jours ouvrables consécutifs ;</li>
      <li>Pour non-respect de l’une des clauses du contrat ;</li>
      <li>En cas de conflits d’intérêt et d’incompatibilité ;</li>
      <li>Pour faute grave du Contractant ;</li>
      <li>En cas de détention suite à une poursuite pénale ;</li>
      <li>Après trois (3) avertissements ;</li>
      <li>En cas de cumul d’emploi non autorisé dans l’Administration Publique.</li>
    </ul>
    <span class="contract-page-number" aria-hidden="true">3</span>
  </section>
  <section class="contract-sheet" data-page="4" style="--contract-leading: 15.5pt">
    <p class="contract-article"><strong>Article 18- Règlement des différends</strong></p>
    <p>Tout différend relatif à l’interprétation et à l’exécution du présent contrat, qui ne peut être résolu à l’amiable, est tranché par la Cour Supérieure des Comptes et du Contentieux Administratif.</p>
    <p class="contract-article"><strong>Article 19.- Fin du contrat</strong></p>
    <p>Le présent contrat prend fin de plein droit le <strong>{{date_fin}}</strong>.</p>
    <p>De même ce contrat prend automatiquement fin et sans aucune responsabilité pour aucune des parties :</p>
    <ul>
      <li>Par le décès du Contractant ;</li>
      <li>Par le consentement mutuel des parties ;</li>
      <li>En cas d’incapacité dûment constatée du Contractant ;</li>
      <li>Dans les autres cas prévus par la loi.</li>
    </ul>
    <p class="contract-article"><strong>Article 20.- Loi applicable</strong></p>
    <p>Pour tout ce qui n’est pas stipulé dans le présent contrat, les parties se réfèrent aux lois régissant la matière.</p>
    <p class="contract-article"><strong>Article 21.- Déclaration sur l’honneur</strong></p>
    <p>Le Contractant déclare sur l’honneur que :</p>
    <ul>
      <li>Il ne détient, à la date de la prise d’effet du contrat, aucun autre emploi non autorisé au sein de l’Administration Publique Nationale ;</li>
      <li>Il reconnaît qu’il ne peut pas détenir aucun autre emploi au sein de l’Administration Publique Nationale pendant la durée du contrat, à l'exception d’autres emplois dans le domaine de l’enseignement, conformément aux dispositions légales et réglementaires applicables ;</li>
      <li>Tous documents et informations communiqués sont authentiques, complets et exacts.</li>
    </ul>
    <p class="contract-article"><strong>Article 22.- Durée du contrat</strong></p>
    <p>Le contrat est conclu pour une période de <strong>{{duration_months_text}}</strong> (<strong>{{duration_months_padded}}</strong>) mois allant du <strong>{{date_debut}}</strong> au <strong>{{date_fin}}</strong>. Ledit contrat est fait pour une durée comprise dans les limites de l’exercice en cours et n’est en aucun cas renouvelé par tacite reconduction.</p>
    <p class="contract-article"><strong>Article 23.- Rémunération</strong></p>
    <p>L’État haïtien verse mensuellement au Contractant le montant de <strong>{{salary_text}}</strong> Gourdes (Gdes <strong>{{salary_number}}</strong>) gourdes en prélevant les retenues exigées par la loi.</p>
    <p class="contract-made-at">Fait à Port-au-Prince, en quadruple original et de bonne foi, le <strong>{{date_debut}}</strong>.</p>
    <div class="contract-signatures" aria-label="Signatures">
      <div><p><strong>{{minister_signature}}</strong></p><p><strong>Ministre</strong></p></div>
      <div><p><strong>{{first_name}} {{last_name}}</strong></p><p><strong>Contractant</strong></p></div>
    </div>
    <span class="contract-page-number" aria-hidden="true">4</span>
  </section>
</div>`,
    css: contractDraftCss
  }
];
