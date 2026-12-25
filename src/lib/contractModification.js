// "assignment" is the workplace printed on the contract and remains a content edit.
function isIgnoredField(field) {
    return /^(status|comment(?:aire)?s?|(?:dossier|folder|lot|list|tag|postit|file|fichier|attachment|roadmap)(?:s|ids?)?)$/i.test((field !== null && field !== void 0 ? field : "").replace(/[_-]/g, ""));
}
export function isIgnoredContractChange(_a) {
    var action = _a.action, changes = _a.changes;
    // An automatic status change can accompany a correction to the contract.
    return (changes === null || changes === void 0 ? void 0 : changes.length) ? changes.every(function (change) { return isIgnoredField(change.field); }) : isIgnoredField(action);
}
/** Keep the sync clock independent of the date used for the contract list. */
export function contractModificationTime(contract) {
    var _a, _b, _c, _d, _e;
    var latest = Date.parse((_b = (_a = contract.auditHistory) === null || _a === void 0 ? void 0 : _a.initialModifiedAt) !== null && _b !== void 0 ? _b : "");
    var hasIgnoredChange = false;
    for (var _i = 0, _f = (_d = (_c = contract.auditHistory) === null || _c === void 0 ? void 0 : _c.entries) !== null && _d !== void 0 ? _d : []; _i < _f.length; _i++) {
        var entry = _f[_i];
        if (isIgnoredContractChange(entry)) {
            hasIgnoredChange = true;
            continue;
        }
        var time = Date.parse(entry.at);
        if (Number.isFinite(time) && (!Number.isFinite(latest) || time > latest))
            latest = time;
    }
    if (Number.isFinite(latest))
        return latest;
    if (!hasIgnoredChange) {
        // Older records may have a modification date but no detailed history.
        var modified = Date.parse((_e = contract.modifiedAt) !== null && _e !== void 0 ? _e : "");
        if (Number.isFinite(modified))
            return modified;
        var updated = Date.parse(contract.updatedAt);
        if (Number.isFinite(updated))
            return updated;
    }
    return Date.parse(contract.createdAt);
}
// Read each history just once, before slicing pages.
export function sortByContractModification(contracts) {
    return contracts.map(function (contract) { return ({ contract: contract, time: contractModificationTime(contract) || 0 }); })
        .sort(function (a, b) { return b.time - a.time || a.contract.id.localeCompare(b.contract.id); })
        .map(function (item) { return item.contract; });
}
