export function getFiscalYearForDate(date) {
    var startYear = date.getMonth() >= 9 ? date.getFullYear() : date.getFullYear() - 1;
    return "".concat(startYear, "-").concat(startYear + 1);
}
export function parseFiscalYear(fiscalYear) {
    var _a;
    var match = /^(\d{4})-(\d{4})$/.exec((_a = fiscalYear === null || fiscalYear === void 0 ? void 0 : fiscalYear.trim()) !== null && _a !== void 0 ? _a : "");
    if (!match)
        return null;
    var startYear = Number(match[1]);
    var endYear = Number(match[2]);
    return endYear === startYear + 1 ? { startYear: startYear, endYear: endYear } : null;
}
export function getContractFiscalYear(contract) {
    var _a;
    var stored = (_a = contract.annee_fiscale) === null || _a === void 0 ? void 0 : _a.trim();
    if (stored && parseFiscalYear(stored))
        return stored;
    var created = new Date(contract.createdAt || "");
    return getFiscalYearForDate(Number.isNaN(created.getTime()) ? new Date() : created);
}
