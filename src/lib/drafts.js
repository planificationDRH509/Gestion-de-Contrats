var __assign = (this && this.__assign) || function () {
    __assign = Object.assign || function(t) {
        for (var s, i = 1, n = arguments.length; i < n; i++) {
            s = arguments[i];
            for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p))
                t[p] = s[p];
        }
        return t;
    };
    return __assign.apply(this, arguments);
};
import { referenceContractTemplate } from '../features/settings/referenceContractTemplate';
export var LEGACY_DRAFT = __assign({ id: 'contract-reference-v1', name: 'Contrat de service — référence' }, referenceContractTemplate);
export function validateDraft(value) {
    if (!value || typeof value.id !== 'string' || !/^[a-zA-Z0-9_-]{1,150}$/.test(value.id))
        throw new Error('Identifiant de draft invalide.');
    var name = typeof value.name === 'string' ? value.name.trim() : '';
    if (!name || name.length > 200)
        throw new Error('Nom de draft obligatoire (200 caractères maximum).');
    if (typeof value.html !== 'string' || !value.html.trim() || value.html.length > 500000 || typeof value.css !== 'string' || value.css.length > 200000)
        throw new Error('Contenu du draft invalide.');
    return { id: value.id, name: name, html: value.html, css: value.css };
}
export function findContractDraft(contract, registry) {
    var _a;
    var id = contract.draftId || LEGACY_DRAFT.id;
    return (_a = registry === null || registry === void 0 ? void 0 : registry.drafts.find(function (draft) { return draft.id === id; })) !== null && _a !== void 0 ? _a : (id === LEGACY_DRAFT.id ? LEGACY_DRAFT : undefined);
}
/** Old contracts and pending requests always belong to the original draft. */
export function migrateLegacyDraft(contract) {
    return __assign(__assign({}, contract), { draftId: contract.draftId || LEGACY_DRAFT.id });
}
