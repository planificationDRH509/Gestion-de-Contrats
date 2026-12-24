import { normalizeSuggestionGrammarValue as fold, stripSuggestionPrefix } from "../../lib/suggestionPrefixes";

type Label = { label: string; labelFeminine?: string | null };
export type SpellingInput = {
  contracts: readonly { position: string; assignment: string }[];
  positions: readonly Label[];
  institutions: readonly Label[];
  grid: readonly { masculine: string; feminine: string }[];
};
export type Kind = "position" | "institution";
type Source = "Grille salariale" | "Suggestions" | "Catalogue";
type Reason = "Accent" | "Orthographe" | "Majuscule" | "Répétition" | "Espacement";
type Entry = { original: string; contracts: number; sources: Source[] };
export type Finding = Entry & {
  kind: Kind;
  proposed: string;
  reasons: Reason[];
  matchingContracts: number;
  example?: { term: string; contracts: number };
};

// A frequent spelling can itself lack accents. Keep this vocabulary to common
// terms, never the names of the people or places in an institution's name.
const vocabulary = new Map(`
  hôpital hôpitaux hospitalier centre santé communautaire référence sanitaire
  département départemental départementale départementales unité maternité
  université état école développement évaluation contrôle études secrétaire
  médicament médecine médico médicale médical général générale généraux
  sécurité médecin généraliste pédiatre pédiatrie spécialiste anesthésiste
  orthopédiste épidémiologie infirmière infirmières mécanicien mécanicienne
  mécanique électricien électricienne électricité électrique électronique
  ingénieur ingénieure génie économiste réceptionniste caissière
  contrôleur contrôleuse opérateur opératrice ménagère cuisinière conseillère
  chargé chargée réfrigération télécommunication télécommunications trésor
  éducation réseau réseaux régisseur régisseuse réadaptation gynécologue
  gynécologie obstétricien obstétrique stérilisation hygiéniste nutritionniste
  auxiliaire laboratoire chaîne commis douanier traditionnelle arrondissement
  agent agente technicien technicienne infirmier infirmiers assistant assistante
  directeur directrice chef cheffe professionnel professionnelle administratif
  administrative direction universitaire national nationale service services
  commune communal communale section gestion social sociale soins personnel
  saint sainte hospital
  adjoint adjointe administrateur administratrice affaires agronome analyste
  archiviste brigade chauffeur chauffeuse comptable consultant consultante
  coordonnateur coordonnatrice dactylographe directions documentaliste
  douanière doyen doyenne délégué déléguée entretien faculté financier financière
  informatique inspecteur inspectrice intendant intendante juridique juridiques
  liaison ligne livre livres magasinier magasinière maintenance manutentionnaire
  massothérapeute messager messagère mission pharmacie pharmacien pharmacienne
  photocopieuse premier première programmeur programmeuse protocole supérieures
  technique techniques technologiste teneur teneuse vérificateur vérificatrice
  écoles aide bureau central ministre clinique dispensaire sanatorium
  ressources humaines administration coordination publique publiques
  approvisionnement communication formation information budget diagnostic
  intégral intrants maladies infectieuses transmissibles perfectionnement
  sciences promotion protection environnement famille programme élargi
  vaccination urgences sanitaires mentale appui décentralisation relations
  transfusion sanguine légal populaire multifonctionnel prise chirurgie
  population statistiques sociales cubain cubaine polyvalent polyvalente
  soignant soignante gardien gardienne gérant gérante stock stocks radiologie
  radiologue imagerie dentiste dentaire optique sage femme
  responsable principal principale logistique suivi planification finance
  finances projets projet prévention lutte analyse données systèmes système
  matériel équipements réanimation ambulancier ambulancière
  soutien nettoyage surface stagiaire contractuel contractuelle
`.trim().split(/\s+/).map(word => [fold(word), word]));

const words = /[\p{L}\p{M}\d]+/gu;
const abbreviation = /\d|^\p{Lu}{2,}$|\p{Ll}\p{Lu}/u;
const upper = /^\p{Lu}/u;
const capitalize = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
const connectors = new Set(["de", "du", "des", "au", "aux", "en", "et", "pour", "par", "dans", "avec", "sans", "à"]);
// These words can be part of a place or an official name, even inside a label.
const nameWords = new Set(["saint", "sainte", "etat", "universite", "tresor", "hospital"]);

function labelBody(value: string, kind: Kind) {
  const stripped = stripSuggestionPrefix(value, kind);
  // Keep the article outside the name, including in "au sein de l’Hôpital".
  return kind === "institution" ? stripped.replace(/^(?:l['’]|(?:le|la|les)\s+)/i, "") : stripped;
}

function descriptive(key: string, previous: string) {
  return vocabulary.has(key) && !nameWords.has(key) && !(key === "centre" && previous === "du");
}

const commonMistakes = new Map([
  ["auxiliere", "auxiliaire"], ["nutritioniste", "nutritionniste"], ["commi", "commis"]
]);

function collect(input: SpellingInput, kind: Kind) {
  const labels = new Map<string, Entry>();
  function add(value?: string | null, source?: Source) {
    if (!value?.trim()) return;
    const original = value.normalize("NFC");
    const entry = labels.get(original) ?? { original, contracts: 0, sources: [] as Source[] };
    if (!source) entry.contracts++;
    else if (!entry.sources.includes(source)) entry.sources.push(source);
    labels.set(original, entry);
  }
  for (const contract of input.contracts) add(kind === "position" ? contract.position : contract.assignment);
  if (kind === "position") {
    for (const row of input.grid) {
      add(row.masculine, "Grille salariale");
      add(row.feminine, "Grille salariale");
    }
  }
  const source = kind === "position" ? "Suggestions" : "Catalogue";
  for (const row of kind === "position" ? input.positions : input.institutions) {
    add(row.label, source);
    add(row.labelFeminine, source);
  }
  return labels;
}

type Votes = Map<string, number>;
function vote(votes: Votes, form: string, count: number) {
  votes.set(form, (votes.get(form) ?? 0) + count);
}

function majority(votes?: Votes) {
  let total = 0, best = 0, result = "";
  for (const [form, count] of votes ?? []) {
    total += count;
    if (count > best) { best = count; result = form; }
  }
  return best >= 3 && best >= 3 * (total - best) ? result : undefined;
}

// Shared deletion keys find insertions, omissions, substitutions and swapped
// letters without comparing every pair of labels in the workspace.
function deletionKeys(key: string) {
  const keys = new Set([key]);
  if (key.length >= 4 && key.length <= 40) {
    for (let i = 0; i < key.length; i++) keys.add(key.slice(0, i) + key.slice(i + 1));
  }
  return keys;
}

function isTypo(a: string, b: string) {
  if (a.length > b.length) return isTypo(b, a);
  if (a === b || b.length - a.length > 1) return false;
  // Keep gender, plural and specialty variants distinct.
  if ((b === a + "e" && !b.endsWith("aire")) || b === a + "s" || b === a + "x" ||
      (a.endsWith("ie") && b === a + "n") ||
      a.replace(/log(ie|ue)$/, "log") === b.replace(/log(ie|ue)$/, "log")) return false;
  let i = 0;
  while (a[i] === b[i]) i++;
  if (a.length !== b.length) return a.slice(i) === b.slice(i + 1);
  return a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

function indexLabels(entries: Entry[], kind: Kind) {
  const counts: Votes = new Map();
  const occurrences: Votes = new Map();
  const forms = new Map<string, Votes>();
  const contexts = new Map<string, Votes>();
  const neighbors = new Map<string, string[]>();

  function record(index: Map<string, Votes>, key: string, word: string, weight: number) {
    const votes = index.get(key) ?? new Map();
    vote(votes, word, weight);
    index.set(key, votes);
  }
  for (const entry of entries) {
    const label = labelBody(entry.original, kind);
    const tokens = label.match(words) ?? [];
    // A repeated word in one contract is still just one supporting contract.
    for (const word of new Set(tokens)) vote(occurrences, word, entry.contracts);
    const keys = tokens.map(fold);
    const weight = entry.contracts || 1;
    const full = keys.join(" ");
    for (const [i, word] of tokens.entries()) {
      if (abbreviation.test(word) || word.length < 4) continue;
      const key = keys[i];
      vote(counts, key, weight);
      record(forms, key, word.toLowerCase(), weight);
      record(contexts, full + ":" + i, word, weight);
      record(contexts, keys.slice(Math.max(0, i - 2), i + 1).join(" "), word, weight);
    }
  }
  for (const key of counts.keys()) {
    if (counts.get(key)! < 3) continue;
    for (const signature of deletionKeys(key)) {
      const bucket = neighbors.get(signature) ?? [];
      bucket.push(key);
      neighbors.set(signature, bucket);
    }
  }

  function spelling(key: string, previous: string) {
    if (previous === "unite" && key === "national") return "nationale";
    if (previous === "directeur" && key === "medicale") return "medical";
    if (previous === "directrice" && key === "medical") return "medicale";
    if (previous === "sante" && key === "communicataire") return "communautaire";
    const known = commonMistakes.get(key);
    if (known) return known;
    if (vocabulary.has(key)) return key;
    const candidates = new Set<string>();
    for (const signature of deletionKeys(key)) {
      for (const other of neighbors.get(signature) ?? []) {
        if (!isTypo(key, other)) continue;
        const count = counts.get(other)!;
        if (count >= 3 * (counts.get(key) ?? 1)) candidates.add(other);
      }
    }
    return candidates.size === 1 ? [...candidates][0] : key;
  }

  return { contexts, forms, spelling, occurrences };
}

function analyseKind(input: SpellingInput, kind: Kind) {
  const labels = collect(input, kind);
  const entries = [...labels.values()];
  const index = indexLabels(entries, kind);
  const findings: Finding[] = [];
  for (const entry of entries) {
    const reasons = new Set<Reason>();
    const compact = entry.original.trim().replace(/\s+/gu, " ")
      .replace(/\b(au|de)(?=\p{Lu}\p{Ll})/gu, "$1 ")
      .replace(/\( +/g, "(").replace(/ +\)/g, ")").replace(/(\p{L})\((?=\p{Lu}{2})/gu, "$1 (");
    if (compact !== entry.original) reasons.add("Espacement");
    const separated = compact.replace(/\bd(?=État\b)/gu, "d’");
    if (separated !== compact) reasons.add("Orthographe");
    const clean = separated.replace(/(?<![\p{L}\d])((?:\p{L}+ ){0,5}\p{L}+)(?: \1)+(?![\p{L}\d])/giu,
      (match, phrase: string) => {
        if (abbreviation.test(phrase) || (upper.test(phrase) && !vocabulary.has(fold(phrase.split(" ")[0])))) return match;
        reasons.add("Répétition");
        return phrase;
      });
    const body = labelBody(clean, kind);
    const prefix = clean.slice(0, clean.length - body.length);
    const tokens = body.match(words) ?? [];
    const keys = tokens.map(fold);
    let cursor = 0;
    let example: Finding["example"];
    const proposed = prefix + body.replace(words, (word, offset: number) => {
      const i = cursor++;
      const key = keys[i];
      const previous = keys[i - 1];
      const lower = word.toLowerCase();
      if (i > 0 && (connectors.has(lower) ||
          (/^[dl]$/.test(lower) && /['’]/.test(body[offset + word.length])) ||
          (/^(le|la|les)$/.test(lower) && descriptive(keys[i + 1], key)))) {
        if (word !== lower) reasons.add("Majuscule");
        return lower;
      }
      if (word.length < 4) return word;
      if (abbreviation.test(word) && !descriptive(key, previous)) {
        const canonical = vocabulary.get(key)?.toUpperCase();
        if (!canonical || word !== word.toUpperCase() || canonical === word) return word;
        reasons.add("Accent");
        return canonical;
      }
      const corrected = index.spelling(key, previous);
      const exact = majority(index.contexts.get(keys.join(" ") + ":" + i));
      if (kind === "institution" && i > 0 && upper.test(word) && !vocabulary.has(key)) {
        // Only restore a proper name's accents within the same institution.
        // A near match is allowed solely in a recognized recurring heading.
        const heading = [...keys.slice(0, i), corrected].join(" ");
        if (corrected === key) {
          if (exact && upper.test(exact) && exact.toLowerCase() !== key && lower === key) {
            reasons.add("Accent");
            return exact;
          }
          return word;
        }
        if (i > 2 || !vocabulary.has(corrected) || !index.contexts.has(heading)) return word;
      }
      const usual = majority(index.forms.get(corrected));
      // "Chargé de mission" and "prise en charge" do not share an accent.
      const term = key === "charge" && (i > 0 || kind === "institution") ? lower
        : vocabulary.get(corrected) ?? (usual && (usual !== corrected || lower === key) ? usual : lower);
      keys[i] = corrected;
      const phrase = majority(index.contexts.get(keys.slice(Math.max(0, i - 2), i + 1).join(" ")));
      // A frequent capital on a descriptive word is still an error. Never let
      // a majority of title-cased labels turn a correct label back into one.
      const casing = (corrected === key ? exact : undefined) ?? (phrase && !upper.test(phrase) ? phrase : word);
      const initial = i === 0 || (!descriptive(corrected, previous) &&
        upper.test(vocabulary.has(corrected) ? word : casing));
      const replacement = initial ? capitalize(term) : term;
      if (replacement !== word) {
        if (fold(replacement) !== key) reasons.add("Orthographe");
        else if (term !== lower) reasons.add("Accent");
        if (initial !== upper.test(word) || /\p{Lu}/u.test(word.slice(1))) reasons.add("Majuscule");
        const contracts = index.occurrences.get(replacement) ?? 0;
        if (contracts >= 3 && contracts > (example?.contracts ?? 0)) example = { term: replacement, contracts };
      }
      return replacement;
    });
    if (proposed !== entry.original) {
      const matchingContracts = labels.get(proposed)?.contracts ?? 0;
      findings.push({ ...entry, kind, proposed, reasons: [...reasons], matchingContracts,
        example: matchingContracts ? undefined : example });
    }
  }
  return findings;
}

export function analyseSpelling(input: SpellingInput) {
  return [...analyseKind(input, "position"), ...analyseKind(input, "institution")]
    .sort((a, b) => b.contracts - a.contracts || a.original.localeCompare(b.original, "fr"));
}
