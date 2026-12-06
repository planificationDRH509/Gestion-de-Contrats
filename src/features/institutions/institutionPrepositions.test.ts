import { beforeEach, describe, expect, it } from 'vitest';
import { cacheInstitutionPrepositions, contractInstitutionForms, defaultInstitutionPrepositions, formatInstitutionAssignment, institutionPrepositionFamily, readInstitutionPrepositions } from './institutionPrepositions';

describe('common institution prepositions', () => {
  beforeEach(() => localStorage.clear());
  it('shares a hospital rule across hospital categories and existing manual prefixes', () => {
    const rules = defaultInstitutionPrepositions().map(rule => rule.family==='hospital' ? {...rule,prefix:'au sein de l’'} : rule);
    for (const name of ['Hôpital Saint-Antoine','Hôpital Universitaire La Paix','Hôpital Communautaire de Référence de Port-Salut','à l’Hôpital Saint-Antoine','l’Hôpital Saint-Antoine']) {
      expect(formatInstitutionAssignment(name,rules,'à')).toBe(`au sein de l’${name.replace(/^(?:à l’|l’)/,'')}`);
    }
    expect(formatInstitutionAssignment('Centre de Santé de Carradeux',rules)).toBe('au Centre de Santé de Carradeux');
  });
  it('separates grammar families even when they share an administrative type', () => {
    expect(formatInstitutionAssignment('Département Sanitaire du Sud')).toBe('au Département Sanitaire du Sud');
    expect(formatInstitutionAssignment('Direction Sanitaire du Sud-Est')).toBe('à la Direction Sanitaire du Sud-Est');
    expect(formatInstitutionAssignment('Bureau Départemental du Centre')).toBe('au Bureau Départemental du Centre');
    expect(institutionPrepositionFamily('Centre Médico-Social de Gebeau')?.id).toBe('social_medical_centre');
    expect(institutionPrepositionFamily('Centre Hospitalier de Kenscoff')?.id).toBe('hospital_centre');
    expect(institutionPrepositionFamily('Centre Communautaire de Santé de Duchity')?.id).toBe('health_centre');
  });
  it('recomposes articles and existing prepositions only once', () => {
    expect(formatInstitutionAssignment('Le Centre de Santé de Test')).toBe('au Centre de Santé de Test');
    expect(formatInstitutionAssignment('au sein du Département Sanitaire du Sud')).toBe('au Département Sanitaire du Sud');
    expect(formatInstitutionAssignment('La Direction Sanitaire')).toBe('à la Direction Sanitaire');
    expect(formatInstitutionAssignment('Hôpitaux Universitaires')).toBe('aux Hôpitaux Universitaires');
  });
  it('persists common rules and safely recovers from invalid cached values', () => {
    const rules=defaultInstitutionPrepositions().map(rule => rule.family==='department' ? {...rule,prefix:'au sein du',version:2} : rule);
    cacheInstitutionPrepositions(rules);
    expect(formatInstitutionAssignment('Département Sanitaire du Sud')).toBe('au sein du Département Sanitaire du Sud');
    expect(readInstitutionPrepositions()).toEqual(rules);
    cacheInstitutionPrepositions([{family:'department',prefix:'',version:1}]);
    expect(formatInstitutionAssignment('Département Sanitaire du Sud')).toBe('au Département Sanitaire du Sud');
  });
});

describe('institution as a contract subject and complement', () => {
  const rules = defaultInstitutionPrepositions();

  it.each([
    ['Direction des Services de Santé', 'la Direction des Services de Santé', 'de la Direction des Services de Santé', 'a besoin'],
    ['au sein du Centre de Santé', 'le Centre de Santé', 'du Centre de Santé', 'a besoin'],
    ["au sein de l'Hôpital Saint-Antoine", 'l’Hôpital Saint-Antoine', 'de l’Hôpital Saint-Antoine', 'a besoin'],
    ['affectée à l’Unité de soins', 'l’Unité de soins', 'de l’Unité de soins', 'a besoin'],
    ['UAS de Dessalines', 'l’UAS de Dessalines', 'de l’UAS de Dessalines', 'a besoin'],
    ['SONAPI', 'la SONAPI', 'de la SONAPI', 'a besoin'],
    ['Les UAS des Nippes', 'les UAS des Nippes', 'des UAS des Nippes', 'ont besoin'],
    ['Hôpitaux universitaires', 'les Hôpitaux universitaires', 'des Hôpitaux universitaires', 'ont besoin'],
    ['Unités de soins', 'les Unités de soins', 'des Unités de soins', 'ont besoin'],
    ['Bureaux communaux', 'les Bureaux communaux', 'des Bureaux communaux', 'ont besoin'],
    ['au sein des Ateliers mobiles', 'les Ateliers mobiles', 'des Ateliers mobiles', 'ont besoin'],
    ['Palais national', 'le Palais national', 'du Palais national', 'a besoin'],
    ['Point Horizon', 'l’établissement « Point Horizon »', 'de l’établissement « Point Horizon »', 'a besoin'],
    ['', 'l’établissement d’affectation', 'de l’établissement d’affectation', 'a besoin']
  ])('agrees with the institution in %s', (name, subject, of, needs) => {
    expect(contractInstitutionForms(name, rules)).toEqual({ subject, of, needs });
  });

  it('recovers articles from configured prepositions and catalogue labels', () => {
    const configured = rules.map(rule => rule.family === 'unit' ? { ...rule, prefix: 'auprès de l’' } : rule);
    expect(contractInstitutionForms('UCS Anacaona', configured).of).toBe('de l’UCS Anacaona');
    expect(contractInstitutionForms('Ateliers mobiles', rules, { label: 'Ateliers mobiles', prefix: 'dans les' }))
      .toEqual({ subject: 'les Ateliers mobiles', of: 'des Ateliers mobiles', needs: 'ont besoin' });
    expect(contractInstitutionForms('Passerelle', rules, { label: 'La Passerelle' }).of).toBe('de la Passerelle');
  });
});
