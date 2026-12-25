type PersonSearchFields = {
  firstName?: string | null;
  lastName?: string | null;
  nif?: string | null;
  ninu?: string | null;
  phone?: string | null;
};

type ContractSearchFields = PersonSearchFields & {
  position?: string | null;
  assignment?: string | null;
  annee_fiscale?: string | null;
};

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("fr")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function prepareSearchQuery(query: string) {
  const normalizedQuery = normalizeText(query);
  const queryDigits = query.replace(/\D/g, "");
  const isIdentifierQuery = queryDigits.length > 0 && !normalizedQuery.replace(/\d/g, "").trim();
  return {
    digits: isIdentifierQuery ? queryDigits : "",
    tokens: normalizedQuery && !isIdentifierQuery ? normalizedQuery.split(/\s+/) : []
  };
}

type SearchQuery = string | ReturnType<typeof prepareSearchQuery>;

function matchesFields(values: Array<string | null | undefined>, query: SearchQuery): boolean {
  const { digits, tokens } = typeof query === "string" ? prepareSearchQuery(query) : query;
  if (digits) {
    return values.some((value) => (value ?? "").replace(/\D/g, "").includes(digits));
  }

  if (!tokens.length) return true;
  const searchableText = normalizeText(values.filter(Boolean).join(" "));
  return tokens.every((token) => searchableText.includes(token));
}

function personFields(person: PersonSearchFields) {
  return [person.firstName, person.lastName, person.nif, person.ninu, person.phone];
}

export function matchesPersonSearch(person: PersonSearchFields, query: string): boolean {
  return matchesFields(personFields(person), query);
}

// Build each index only on its first use, for the lifetime of this list of rows.
export function createPersonSearch<T>(rows: T[], personOf: (row: T) => PersonSearchFields) {
  let numbers: string[] | undefined;
  let texts: string[] | undefined;
  return (query: string) => {
    if (!query.trim()) return rows;
    const { digits, tokens } = prepareSearchQuery(query);
    if (digits) {
      // Separate fields so the end of a NIF cannot match together with the start of a NINU.
      const index = numbers ??= rows.map(row =>
        personFields(personOf(row)).map(value => (value ?? "").replace(/\D/g, "")).join(" ")
      );
      return rows.filter((_, i) => index[i].includes(digits));
    }
    if (!tokens.length) return rows;
    const index = texts ??= rows.map(row => normalizeText(personFields(personOf(row)).filter(Boolean).join(" ")));
    return rows.filter((_, i) => tokens.every(token => index[i].includes(token)));
  };
}

export function matchesContractSearch(contract: ContractSearchFields, query: SearchQuery): boolean {
  return matchesFields(
    [
      contract.firstName,
      contract.lastName,
      contract.nif,
      contract.ninu,
      contract.position,
      contract.assignment,
      contract.annee_fiscale
    ],
    query
  );
}
