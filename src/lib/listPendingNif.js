var __spreadArray = (this && this.__spreadArray) || function (to, from, pack) {
    if (pack || arguments.length === 2) for (var i = 0, l = from.length, ar; i < l; i++) {
        if (ar || !(i in from)) {
            if (!ar) ar = Array.prototype.slice.call(from, 0, i);
            ar[i] = from[i];
        }
    }
    return to.concat(ar || Array.prototype.slice.call(from));
};
/** Keep leading zeroes, including the nine-digit format present in older contracts. */
export function listNifKey(value) {
    if (!/^[0-9 .\u00a0\u202f-]+$/.test(value))
        return null;
    var digits = value.replace(/\D/g, "");
    return /^\d{9,10}$/.test(digits) ? digits : null;
}
export function pendingNifChanges(pending, resolved) {
    var values = pending !== null && pending !== void 0 ? pending : [];
    if (!Array.isArray(values) || __spreadArray(__spreadArray([], values, true), (resolved === undefined ? [] : [resolved]), true).some(function (value) { return typeof value !== "string" || !/^\d{9,10}$/.test(value); }))
        throw new Error("NIF en attente invalide.");
    return Array.from(new Set(values));
}
export function updatePendingNifs(current, added, resolved, memberNifs) {
    var members = new Set(memberNifs.map(function (value) { return listNifKey(value !== null && value !== void 0 ? value : ""); }));
    return Array.from(new Set(__spreadArray(__spreadArray([], current, true), added, true))).filter(function (nif) { return nif !== resolved && !members.has(nif); }).sort();
}
export function checkPendingDecision(current, resolved, ids, action) {
    if (resolved !== undefined && (action !== "assign" || ids.length > 1 || !current.includes(resolved))) {
        throw new Error("Cette attente a changé. Actualisez le lot.");
    }
}
