import { describe, expect, it } from 'vitest';
import seed from './salaryGridSeed.json';
import { CONTRACT_DRAFT_IDS_2026 } from '../../lib/contractDrafts2026';
import { approvedSalaries, contractGridTitle, contractTitleWithoutGrade, draftIdForPosition, genderedTitle, gridPositions, matchingEntries, salaryEntryGrade, salaryOutsideGrid, salaryTitleGrade, validateGridEntry } from './salaryGrid';

describe('salary reference', () => {
  it('assigns support titles outside the grid and follows the saved model for a matching title', () => {
    for (const title of ['Messagère', 'Gardien', 'Agente d’entretien II', 'Brancardière', 'Manutentionnaire', 'Agent de sécurité']) {
      expect(draftIdForPosition([], title, 30000)).toBe(CONTRACT_DRAFT_IDS_2026.support);
    }
    expect(draftIdForPosition(seed, 'Chauffeuse', 0)).toBe(CONTRACT_DRAFT_IDS_2026.support);
    expect(draftIdForPosition(seed, 'Membre de cabinet', 0)).toBe(CONTRACT_DRAFT_IDS_2026.cabinet);
    expect(draftIdForPosition(seed, 'Conseiller', 0)).toBe(CONTRACT_DRAFT_IDS_2026.other);
    const chauffeur = seed.find(entry => entry.masculine === 'Chauffeur 1')!;
    const revised = seed.map(entry => entry.id === chauffeur.id ? {...entry, draftId: CONTRACT_DRAFT_IDS_2026.cabinet} : entry);
    expect(draftIdForPosition(revised, 'Chauffeur', chauffeur.salaries[0])).toBe(CONTRACT_DRAFT_IDS_2026.cabinet);
    expect(draftIdForPosition(revised, 'Chauffeur 2', chauffeur.salaries[0])).toBe(CONTRACT_DRAFT_IDS_2026.support);
    expect(draftIdForPosition(revised, 'Chauffeur', 0)).toBe(CONTRACT_DRAFT_IDS_2026.support);
  });
  it('uses April 2022 salaries and excludes teachers and police', () => {
    expect(seed).toHaveLength(141);
    expect(seed.filter(e => e.active)).toHaveLength(136);
    expect(seed.every(e => e.jobType === 'Universitaire' || e.jobType === 'Technique')).toBe(true);
    expect(seed.find(e => e.masculine === 'Médecin Généraliste')?.jobType).toBe('Universitaire');
    expect(seed.find(e => e.masculine === 'Technicien en Maintenance Informatique 1')?.jobType).toBe('Technique');
    expect(seed.some(e => /policier|enseignant/i.test(e.category))).toBe(false);
    expect(approvedSalaries(seed, 'Infirmière de ligne')).toEqual([37200]);
    expect(salaryOutsideGrid(seed, 'Infirmier de ligne', 27500)).toBe(true);
  });
  it('matches feminine, accents, aliases and prefixes without confusing grades', () => {
    expect(approvedSalaries(seed, "d’infirmière spécialiste")).toEqual([41700]);
    expect(approvedSalaries(seed, 'OPERATEUR INFORMATIQUE 3')).toEqual([28700]);
    expect(approvedSalaries(seed, 'Opér. Inf. 3')).toEqual([28700]);
    expect(approvedSalaries(seed, 'Auxiliaire-Infirmière')).toEqual([31900]);
    expect(salaryOutsideGrid(seed, 'Opérateur informatique 2', 28700)).toBe(true);
  });
  it('accepts multiple explicitly listed salaries and flags unknown titles', () => {
    expect(approvedSalaries(seed, 'Ingénieur')).toEqual([75000,86400]);
    expect(salaryOutsideGrid(seed, 'Ingénieure', 75000)).toBe(false);
    expect(salaryOutsideGrid(seed, 'Ingénieur', 75500)).toBe(true);
    expect(salaryOutsideGrid(seed, 'Titre libre', 50000)).toBe(true);
    expect(salaryOutsideGrid(seed, '', 0)).toBe(false);
  });
  it('recognizes legacy Senior and Junior grade spellings without mixing salaries', () => {
    expect(salaryOutsideGrid(seed, 'Comptable Contrôleur Senior 1', 45700)).toBe(false);
    expect(salaryOutsideGrid(seed, 'Comptable Contrôleuse Senior (2)', 40000)).toBe(false);
    expect(approvedSalaries(seed, 'Comptable Contrôleur S1')).toEqual([45700]);
    expect(approvedSalaries(seed, 'Comptable Contrôleur Junior3')).toEqual([28700]);
    expect(salaryOutsideGrid(seed, 'Comptable Contrôleur Senior 2', 45700)).toBe(true);
    expect(salaryOutsideGrid(seed, 'Comptable Contrôleur Junior 1', 45700)).toBe(true);
    expect(approvedSalaries(seed, 'Opérateur informatique (3)')).toEqual([28700]);
    expect(salaryOutsideGrid(seed, 'Technicien Senior 1', 45700)).toBe(false);
  });
  it('validates an unspecified grade against its family and unknown jobs against their level', () => {
    expect(approvedSalaries(seed, 'Professionnel Senior')).toEqual([51300,62000,71000]);
    expect(salaryOutsideGrid(seed, 'Professionnel Senior', 51300)).toBe(false);
    expect(salaryOutsideGrid(seed, 'Professionnel Senior', 62000)).toBe(false);
    expect(salaryOutsideGrid(seed, 'Professionnel Junior', 51300)).toBe(true);
    expect(salaryOutsideGrid(seed, 'Professionnel Junior III', 35100)).toBe(false);
    expect(approvedSalaries(seed, 'Agent Administratif')).toEqual([27400,28700,36500]);
    expect(salaryOutsideGrid(seed, 'Agent Administratif', 36500)).toBe(false);
    expect(salaryOutsideGrid(seed, 'Agente Administrative II', 28700)).toBe(false);
    expect(salaryOutsideGrid(seed, 'Agent Administratif II', 36500)).toBe(true);
    expect(salaryOutsideGrid(seed, 'Agent Administratif', 35000)).toBe(true);
    expect(salaryOutsideGrid(seed, 'Technicien Senior', 45700)).toBe(false);
    expect(salaryOutsideGrid(seed, 'Technicien Senior 2', 45700)).toBe(true);
    expect(salaryOutsideGrid(seed, 'Technicien Senior', 45000)).toBe(true);
    expect(salaryOutsideGrid(seed.filter(e => e.jobType !== 'Technique'), 'Technicien Senior 1', 45700)).toBe(true);
  });
  it('switches in both directions and preserves unknown titles', () => {
    expect(genderedTitle(seed, 'Pharmacien','Femme')).toBe('Pharmacienne');
    expect(genderedTitle(seed, 'Pharmacienne','Homme')).toBe('Pharmacien');
    expect(genderedTitle(seed, 'Infirmière de ligne','Homme')).toBe('Infirmier de ligne');
    expect(gridPositions(seed).some(e => e.label === 'Opérateur informatique 3')).toBe(true);
    expect(genderedTitle(seed, 'Titre libre','Femme')).toBe('Titre libre');
    expect(gridPositions(seed,'Femme').some(e => e.label==='Pharmacienne')).toBe(true);
  });
  it('does not approve undated handwritten amounts', () => {
    expect(matchingEntries(seed, 'Magasinière')).toEqual([]);
    expect(salaryOutsideGrid(seed, 'Magasinier',26850)).toBe(true);
  });
  it('omits grade numbers only from document titles', () => {
    expect(contractTitleWithoutGrade('Secrétaire de Direction 1')).toBe('Secrétaire de Direction');
    expect(contractTitleWithoutGrade('Économiste S.3')).toBe('Économiste Senior');
    expect(contractTitleWithoutGrade('Comptable J.2')).toBe('Comptable Junior');
    expect(contractTitleWithoutGrade('Médecin Généraliste')).toBe('Médecin Généraliste');
  });
  it('reads the levels in both title forms and keeps ungraded salary amounts together', () => {
    expect(salaryTitleGrade('Inspectrice S.2')).toEqual({ base: 'Inspectrice Senior', level: 'II' });
    expect(salaryTitleGrade('Inspectrice Junior (III)')).toEqual({ base: 'Inspectrice Junior', level: 'III' });
    expect(salaryTitleGrade('Opérateur informatique 4')).toEqual({ base: 'Opérateur informatique', level: 'IV' });
    expect(salaryTitleGrade('Responsable SI')).toBeUndefined();
    expect(salaryEntryGrade({ masculine: 'Inspecteur 1', feminine: 'Inspectrice 2' })).toBeUndefined();
    expect(salaryEntryGrade(seed.find(entry => entry.masculine === 'Ingénieur')!)).toBeUndefined();
  });
  it('keeps the individual suggestion IDs, spellings and salaries with document levels enabled', () => {
    const updated = seed.map(entry => ({ ...entry, showLevelInContract: true }));
    for (const gender of ['Femme', 'Homme']) {
      expect(gridPositions(updated, gender)).toEqual(gridPositions(seed, gender));
    }
    expect(gridPositions(updated, 'Femme').filter(position => position.label.startsWith('Opératrice informatique ')).map(position => [position.label, ...position.salaries])).toEqual([
      ['Opératrice informatique 1', 36500], ['Opératrice informatique 2', 35100],
      ['Opératrice informatique 3', 28700], ['Opératrice informatique 4', 27400]
    ]);
  });
  it('prints a specific level from aliases and unambiguous historical salaries only when enabled', () => {
    const updated = seed.map(entry => ({ ...entry, showLevelInContract: entry.masculine === 'Opérateur informatique 3' }));
    expect(contractGridTitle(updated, 'Opér. Inf. 3', 'Femme', 0)).toEqual({ label: 'Opératrice informatique III', level: 'III' });
    expect(contractGridTitle(updated, 'Opérateur informatique II', 'Homme', 28700)).toEqual({ label: 'Opérateur informatique' });
    expect(contractGridTitle(updated, 'Opérateur informatique', 'Femme', 28700)).toEqual({ label: 'Opératrice informatique III', level: 'III' });
    expect(contractGridTitle(updated, 'Opérateur informatique', 'Femme', 1)).toBeUndefined();
    const ambiguous = updated.map(entry => entry.masculine === 'Opérateur informatique 2' ? { ...entry, salaries: [28700] } : entry);
    expect(contractGridTitle(ambiguous, 'Opérateur informatique', 'Femme', 28700)).toBeUndefined();
    const inactive = ambiguous.map(entry => entry.masculine === 'Opérateur informatique 2' ? { ...entry, active: false } : entry);
    expect(contractGridTitle(inactive, 'Opérateur informatique', 'Femme', 28700)).toBeUndefined();
    expect(contractGridTitle(inactive, 'Opératrice informatique II', 'Femme', 28700)).toEqual({ label: 'Opératrice informatique' });
  });
  it('reflects edits, deactivation and additional approved salaries immediately', () => {
    const entry=seed.find(e => e.masculine==='Pharmacien')!;
    const updated=[{...entry,salaries:[41000,42000]}];
    expect(salaryOutsideGrid(updated,'Pharmacienne',40000)).toBe(true);
    expect(salaryOutsideGrid(updated,'Pharmacien',42000)).toBe(false);
    expect(approvedSalaries([{...entry,active:false}],'Pharmacien')).toEqual([]);
    expect(() => validateGridEntry({...entry,salaries:[0]})).toThrow();
    expect(validateGridEntry({...entry,active:true})).toMatchObject({active:true});
    expect(() => validateGridEntry({...entry,jobType:'Autre'})).toThrow();
  });
});
