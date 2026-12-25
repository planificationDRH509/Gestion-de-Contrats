var __extends = (this && this.__extends) || (function () {
    var extendStatics = function (d, b) {
        extendStatics = Object.setPrototypeOf ||
            ({ __proto__: [] } instanceof Array && function (d, b) { d.__proto__ = b; }) ||
            function (d, b) { for (var p in b) if (Object.prototype.hasOwnProperty.call(b, p)) d[p] = b[p]; };
        return extendStatics(d, b);
    };
    return function (d, b) {
        if (typeof b !== "function" && b !== null)
            throw new TypeError("Class extends value " + String(b) + " is not a constructor or null");
        extendStatics(d, b);
        function __() { this.constructor = d; }
        d.prototype = b === null ? Object.create(b) : (__.prototype = b.prototype, new __());
    };
})();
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
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __generator = (this && this.__generator) || function (thisArg, body) {
    var _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] }, f, y, t, g = Object.create((typeof Iterator === "function" ? Iterator : Object).prototype);
    return g.next = verb(0), g["throw"] = verb(1), g["return"] = verb(2), typeof Symbol === "function" && (g[Symbol.iterator] = function() { return this; }), g;
    function verb(n) { return function (v) { return step([n, v]); }; }
    function step(op) {
        if (f) throw new TypeError("Generator is already executing.");
        while (g && (g = 0, op[0] && (_ = 0)), _) try {
            if (f = 1, y && (t = op[0] & 2 ? y["return"] : op[0] ? y["throw"] || ((t = y["return"]) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done) return t;
            if (y = 0, t) op = [op[0] & 2, t.value];
            switch (op[0]) {
                case 0: case 1: t = op; break;
                case 4: _.label++; return { value: op[1], done: false };
                case 5: _.label++; y = op[1]; op = [0]; continue;
                case 7: op = _.ops.pop(); _.trys.pop(); continue;
                default:
                    if (!(t = _.trys, t = t.length > 0 && t[t.length - 1]) && (op[0] === 6 || op[0] === 2)) { _ = 0; continue; }
                    if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) { _.label = op[1]; break; }
                    if (op[0] === 6 && _.label < t[1]) { _.label = t[1]; t = op; break; }
                    if (t && _.label < t[2]) { _.label = t[2]; _.ops.push(op); break; }
                    if (t[2]) _.ops.pop();
                    _.trys.pop(); continue;
            }
            op = body.call(thisArg, _);
        } catch (e) { op = [6, e]; y = 0; } finally { f = t = 0; }
        if (op[0] & 5) throw op[1]; return { value: op[0] ? op[1] : void 0, done: true };
    }
};
var __spreadArray = (this && this.__spreadArray) || function (to, from, pack) {
    if (pack || arguments.length === 2) for (var i = 0, l = from.length, ar; i < l; i++) {
        if (ar || !(i in from)) {
            if (!ar) ar = Array.prototype.slice.call(from, 0, i);
            ar[i] = from[i];
        }
    }
    return to.concat(ar || Array.prototype.slice.call(from));
};
import { describeDocumentAlerts, describeIdentifierAlerts, documentAlertsSchema, identifierAlertsSchema } from "../src/lib/contractDocumentAlerts";
import { initializeDrafts, readDrafts, selectContractDraft, manageDrafts } from "./drafts";
import { initializeMinisters, readMinisters, readContractMinister, selectContractMinister, manageMinisters } from "./ministers";
import { assertContractDuration } from "../src/lib/contractDuration";
import { isIgnoredContractChange, sortByContractModification } from "../src/lib/contractModification";
import { numberToFrenchWords } from "../src/lib/numberToFrenchWords";
import fs from "node:fs";
import path from "node:path";
import { randomInt, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { migrateSalaryText } from "./salaryTextMigration";
import { initializeContractLists, readContractLists, mutateContractList, needsInitialEditTime } from "./contractLists";
import { normalizeInstitution, validateInstitution } from "../src/lib/institutions";
function readContractDuration(value) {
    try {
        assertContractDuration(value);
        return value;
    }
    catch (error) {
        throw new HttpError(400, error.message);
    }
}
var HttpError = /** @class */ (function (_super) {
    __extends(HttpError, _super);
    function HttpError(status, message) {
        var _this = _super.call(this, message) || this;
        Object.setPrototypeOf(_this, HttpError.prototype);
        _this.status = status;
        return _this;
    }
    return HttpError;
}(Error));
var API_PREFIX = "/api/local";
var SQLITE_FILENAME = "contribution.sqlite";
var WORKSPACES = [
    { id: "workspace_default", name: "Planification" },
    { id: "workspace_mouvement", name: "Mouvement" },
    { id: "workspace_avantages", name: "Avantages Sociaux" }
];
var ALLOWED_STATUSES = new Set([
    "draft",
    "final",
    "saisie",
    "liste",
    "correction",
    "imprime",
    "signe",
    "transfere",
    "classe"
]);
function nowIso() {
    return new Date().toISOString();
}
function asString(value) {
    return typeof value === "string" ? value : "";
}
function asNullableString(value) {
    if (typeof value !== "string") {
        return null;
    }
    var trimmed = value.trim();
    return trimmed.length ? trimmed : null;
}
function asNumber(value, fallback) {
    if (fallback === void 0) { fallback = 0; }
    if (typeof value === "number" && Number.isFinite(value)) {
        return value;
    }
    if (typeof value === "string") {
        var parsed = Number(value);
        if (Number.isFinite(parsed)) {
            return parsed;
        }
    }
    return fallback;
}
function asInteger(value, fallback) {
    if (fallback === void 0) { fallback = 0; }
    var parsed = Math.trunc(asNumber(value, fallback));
    return Number.isFinite(parsed) ? parsed : fallback;
}
function readIdentifierAlerts(value) {
    var parsed = identifierAlertsSchema.safeParse(value);
    if (!parsed.success)
        throw new HttpError(400, "Alerte NIF ou NINU invalide.");
    return parsed.data;
}
function readDocumentAlerts(value) {
    var parsed = documentAlertsSchema.safeParse(value);
    if (!parsed.success)
        throw new HttpError(400, "Pièce ou état d’alerte invalide.");
    return parsed.data;
}
function parseBody(req) {
    return new Promise(function (resolve, reject) {
        var chunks = [];
        req.on("data", function (chunk) { return chunks.push(Buffer.from(chunk)); });
        req.on("end", function () {
            if (chunks.length === 0) {
                resolve({});
                return;
            }
            var raw = Buffer.concat(chunks).toString("utf8");
            try {
                var parsed = JSON.parse(raw);
                resolve(parsed && typeof parsed === "object" ? parsed : {});
            }
            catch (_a) {
                reject(new HttpError(400, "Corps JSON invalide."));
            }
        });
        req.on("error", function () { return reject(new HttpError(400, "Requête invalide.")); });
    });
}
function sendJson(res, status, payload) {
    var body = JSON.stringify(payload);
    res.statusCode = status;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.end(body);
}
function respondError(res, error) {
    if (error instanceof HttpError) {
        sendJson(res, error.status, { error: error.message });
        return;
    }
    var message = error instanceof Error ? error.message : "Erreur interne SQLite locale.";
    sendJson(res, 500, { error: message });
}
function quoteIdentifier(value) {
    return "\"".concat(value.replace(/"/g, "\"\""), "\"");
}
function toSqlLiteral(value) {
    if (value === null || value === undefined) {
        return "NULL";
    }
    if (typeof value === "number") {
        return Number.isFinite(value) ? String(value) : "NULL";
    }
    if (typeof value === "bigint") {
        return value.toString();
    }
    if (typeof value === "boolean") {
        return value ? "1" : "0";
    }
    if (value instanceof Uint8Array) {
        return "X'".concat(Buffer.from(value).toString("hex"), "'");
    }
    var text = String(value);
    return "'".concat(text.replace(/'/g, "''"), "'");
}
function parseDateInput(value) {
    var _a = value.split("-"), yearRaw = _a[0], monthRaw = _a[1], dayRaw = _a[2];
    var year = Number(yearRaw);
    var month = Number(monthRaw);
    var day = Number(dayRaw);
    if (!year || !month || !day)
        return null;
    var parsed = new Date(year, month - 1, day);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}
function toValidDate(value) {
    if (!value)
        return null;
    var parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
}
function startOfDay(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}
function isDateInRange(date, startInclusive, endExclusive) {
    return date >= startInclusive && date < endExclusive;
}
function getContractStartDate(contract) {
    var _a, _b;
    var createdAt = (_a = toValidDate(contract.createdAt)) !== null && _a !== void 0 ? _a : new Date();
    var endYear = createdAt.getFullYear();
    if (createdAt.getMonth() >= 9) {
        endYear += 1;
    }
    var durationMonths = (_b = contract.durationMonths) !== null && _b !== void 0 ? _b : 12;
    var targetStartMonth = 8 - durationMonths + 1;
    var startDate = new Date(endYear, targetStartMonth, 1);
    while (startDate.getDay() !== 1) {
        startDate.setDate(startDate.getDate() + 1);
    }
    return startDate;
}
function getCurrentFiscalYearStart(now) {
    if (now === void 0) { now = new Date(); }
    var fiscalStartYear = now.getMonth() >= 9 ? now.getFullYear() : now.getFullYear() - 1;
    return new Date(fiscalStartYear, 9, 1);
}
function matchesContractDateFilter(contract, mode, options) {
    var _a, _b, _c;
    if (options === void 0) { options = {}; }
    if (!mode || mode === "all") {
        return true;
    }
    var now = (_a = options.now) !== null && _a !== void 0 ? _a : new Date();
    if (mode === "fiscal_year_current") {
        var currentStartYear = now.getMonth() >= 9 ? now.getFullYear() : now.getFullYear() - 1;
        var currentFiscalYear = "".concat(currentStartYear, "-").concat(currentStartYear + 1);
        var createdAt = (_b = toValidDate(contract.createdAt)) !== null && _b !== void 0 ? _b : now;
        var contractFiscalYear = ((_c = contract.annee_fiscale) === null || _c === void 0 ? void 0 : _c.trim()) || "".concat(createdAt.getMonth() >= 9 ? createdAt.getFullYear() : createdAt.getFullYear() - 1, "-").concat(createdAt.getMonth() >= 9 ? createdAt.getFullYear() + 1 : createdAt.getFullYear());
        return contractFiscalYear === currentFiscalYear;
    }
    var createdDate = toValidDate(contract.createdAt);
    if (!createdDate)
        return false;
    var todayStart = startOfDay(now);
    if (mode === "day") {
        var explicitDay = options.dayDateInput ? parseDateInput(options.dayDateInput) : null;
        var dayStart = explicitDay ? startOfDay(explicitDay) : todayStart;
        var nextDay = new Date(dayStart);
        nextDay.setDate(nextDay.getDate() + 1);
        return isDateInRange(createdDate, dayStart, nextDay);
    }
    if (mode === "range") {
        var explicitStart = options.rangeStartInput ? parseDateInput(options.rangeStartInput) : null;
        var explicitEnd = options.rangeEndInput ? parseDateInput(options.rangeEndInput) : null;
        if (!explicitStart && !explicitEnd) {
            return true;
        }
        var startBoundary = explicitStart ? startOfDay(explicitStart) : null;
        var endBoundary = explicitEnd ? startOfDay(explicitEnd) : null;
        if (startBoundary && createdDate < startBoundary) {
            return false;
        }
        if (endBoundary) {
            var nextDay = new Date(endBoundary);
            nextDay.setDate(nextDay.getDate() + 1);
            if (createdDate >= nextDay) {
                return false;
            }
        }
        return true;
    }
    if (mode === "week") {
        var dayOfWeek = todayStart.getDay();
        var diffToMonday = (dayOfWeek + 6) % 7;
        var weekStart = new Date(todayStart);
        weekStart.setDate(weekStart.getDate() - diffToMonday);
        var nextWeek = new Date(weekStart);
        nextWeek.setDate(nextWeek.getDate() + 7);
        return isDateInRange(createdDate, weekStart, nextWeek);
    }
    if (mode === "month") {
        var monthStart = new Date(todayStart.getFullYear(), todayStart.getMonth(), 1);
        var nextMonth = new Date(todayStart.getFullYear(), todayStart.getMonth() + 1, 1);
        return isDateInRange(createdDate, monthStart, nextMonth);
    }
    return true;
}
function contractMatchesQuery(contract, query) {
    var _a, _b, _c;
    var normalizedQuery = query
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLocaleLowerCase("fr")
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
    if (!normalizedQuery)
        return true;
    var values = [
        contract.firstName,
        contract.lastName,
        (_a = contract.nif) !== null && _a !== void 0 ? _a : "",
        (_b = contract.ninu) !== null && _b !== void 0 ? _b : "",
        contract.position,
        contract.assignment,
        (_c = contract.annee_fiscale) !== null && _c !== void 0 ? _c : ""
    ];
    var queryDigits = query.replace(/\D/g, "");
    if (queryDigits && !normalizedQuery.replace(/\d/g, "").trim()) {
        return values.some(function (value) { return value.replace(/\D/g, "").includes(queryDigits); });
    }
    var searchableText = values
        .join(" ")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLocaleLowerCase("fr")
        .replace(/[^a-z0-9]+/g, " ");
    return normalizedQuery.split(/\s+/).every(function (token) { return searchableText.includes(token); });
}
function sortContracts(contracts, sort) {
    if (sort === "modifiedAt_desc")
        return sortByContractModification(contracts);
    var sorted = __spreadArray([], contracts, true);
    switch (sort) {
        case "createdAt_asc":
            return sorted.sort(function (a, b) { return a.createdAt.localeCompare(b.createdAt); });
        case "name_asc":
            return sorted.sort(function (a, b) { return "".concat(a.lastName, " ").concat(a.firstName).localeCompare("".concat(b.lastName, " ").concat(b.firstName)); });
        case "name_desc":
            return sorted.sort(function (a, b) { return "".concat(b.lastName, " ").concat(b.firstName).localeCompare("".concat(a.lastName, " ").concat(a.firstName)); });
        case "nif_asc":
            return sorted.sort(function (a, b) { var _a, _b; return ((_a = a.nif) !== null && _a !== void 0 ? _a : "").localeCompare((_b = b.nif) !== null && _b !== void 0 ? _b : "", "fr", { numeric: true }); });
        case "nif_desc":
            return sorted.sort(function (a, b) { var _a, _b; return ((_a = b.nif) !== null && _a !== void 0 ? _a : "").localeCompare((_b = a.nif) !== null && _b !== void 0 ? _b : "", "fr", { numeric: true }); });
        case "createdAt_desc":
        default:
            return sorted.sort(function (a, b) { return b.createdAt.localeCompare(a.createdAt); });
    }
}
function fiscalYearFor(date) {
    var startYear = date.getMonth() >= 9 ? date.getFullYear() : date.getFullYear() - 1;
    var endYear = startYear + 1;
    var code = "".concat(String(startYear).slice(-2)).concat(String(endYear).slice(-2));
    var label = "".concat(startYear, "-").concat(endYear);
    return { code: code, label: label };
}
function parseHistory(value) {
    var fallbackActor = { name: "Administrateur" };
    if (!value) {
        return {
            version: 2,
            createdAt: nowIso(),
            createdBy: fallbackActor,
            entries: []
        };
    }
    try {
        var parsed = JSON.parse(value);
        if ((parsed === null || parsed === void 0 ? void 0 : parsed.version) === 2 && Array.isArray(parsed.entries)) {
            return {
                version: 2,
                createdAt: asString(parsed.createdAt) || nowIso(),
                createdBy: normalizeAuditActor(parsed.createdBy, fallbackActor),
                initialModifiedAt: asString(parsed.initialModifiedAt) || undefined,
                entries: parsed.entries
                    .filter(function (entry) { return entry && typeof entry === "object"; })
                    .map(function (entry) {
                    var item = entry;
                    return {
                        id: asString(item.id) || randomUUID(),
                        action: normalizeAuditAction(item.action),
                        at: asString(item.at) || nowIso(),
                        actor: normalizeAuditActor(item.actor, fallbackActor),
                        changes: Array.isArray(item.changes)
                            ? item.changes
                                .filter(function (change) { return change && typeof change === "object"; })
                                .map(function (change) {
                                var auditChange = change;
                                return {
                                    field: asString(auditChange.field),
                                    previousValue: asAuditValue(auditChange.previousValue),
                                    newValue: asAuditValue(auditChange.newValue)
                                };
                            })
                                .filter(function (change) { return change.field; })
                            : []
                    };
                })
            };
        }
        var createdAt_1 = asString(parsed === null || parsed === void 0 ? void 0 : parsed.createdAt) || nowIso();
        var createdBy_1 = normalizeAuditActor(parsed === null || parsed === void 0 ? void 0 : parsed.createdBy, fallbackActor);
        var legacyUpdates = Array.isArray(parsed === null || parsed === void 0 ? void 0 : parsed.updates) ? parsed.updates : [];
        return {
            version: 2,
            createdAt: createdAt_1,
            createdBy: createdBy_1,
            initialModifiedAt: asString(parsed === null || parsed === void 0 ? void 0 : parsed.initialModifiedAt) || undefined,
            entries: legacyUpdates
                .filter(function (update) { return update && typeof update === "object"; })
                .map(function (update) {
                var item = update;
                return {
                    id: randomUUID(),
                    action: "modification",
                    at: asString(item.updatedAt) || createdAt_1,
                    actor: normalizeAuditActor(item.updatedBy, createdBy_1),
                    changes: Array.isArray(item.changes)
                        ? item.changes
                            .map(function (field) { return asString(field); })
                            .filter(Boolean)
                            .map(function (field) { return ({
                            field: field,
                            previousValue: null,
                            newValue: null
                        }); })
                        : []
                };
            })
        };
    }
    catch (_a) {
        return {
            version: 2,
            createdAt: nowIso(),
            createdBy: fallbackActor,
            entries: []
        };
    }
}
function asAuditValue(value) {
    if (value === undefined || value === null)
        return null;
    if (typeof value === "string" ||
        typeof value === "number" ||
        typeof value === "boolean") {
        return value;
    }
    return String(value);
}
function normalizeAuditActor(value, fallback) {
    if (typeof value === "string") {
        return { name: value.trim() || fallback.name };
    }
    if (!value || typeof value !== "object")
        return fallback;
    var actor = value;
    return {
        id: asNullableString(actor.id),
        name: asString(actor.name).trim() || fallback.name,
        role: asNullableString(actor.role)
    };
}
function normalizeAuditAction(value) {
    var action = asString(value);
    if (action === "creation" ||
        action === "modification" ||
        action === "status" ||
        action === "dossier" ||
        action === "duration" ||
        action === "comment" ||
        action === "deletion" ||
        action === "restoration") {
        return action;
    }
    return "modification";
}
function appendHistoryEntry(history, actor, action, changes, at, previousUpdatedAt) {
    var _a;
    if (at === void 0) { at = nowIso(); }
    if (changes.length === 0 && action !== "deletion")
        return;
    if (!history.entries.length && isIgnoredContractChange({ action: action, changes: changes })) {
        (_a = history.initialModifiedAt) !== null && _a !== void 0 ? _a : (history.initialModifiedAt = previousUpdatedAt);
    }
    history.entries.push({
        id: randomUUID(),
        action: action,
        at: at,
        actor: actor,
        changes: changes
    });
}
function mapApplicant(row) {
    return {
        id: asString(row.nif),
        workspaceId: asString(row.workspace_id),
        gender: asString(row.sexe),
        firstName: asString(row.prenom),
        lastName: asString(row.nom),
        nif: asString(row.nif),
        ninu: asNullableString(row.ninu),
        phone: asNullableString(row.telephone),
        address: asString(row.adresse),
        createdAt: asString(row.created_at),
        updatedAt: asString(row.updated_at),
        deletedAt: asNullableString(row.deleted_at)
    };
}
function dossierColor(value) {
    if (value == null)
        return null;
    if (typeof value !== "string" || !/^#[a-f0-9]{6}$/i.test(value)) {
        throw new HttpError(400, "Couleur de dossier invalide.");
    }
    return value;
}
function mapDossier(row) {
    return {
        id: asString(row.id),
        workspaceId: asString(row.workspace_id),
        parentId: asNullableString(row.parent_id),
        color: asNullableString(row.color),
        name: asString(row.name),
        status: asString(row.status) === "classified" ? "classified" : "active",
        isEphemeral: Number(row.is_ephemeral) === 1,
        priority: asString(row.priority),
        contractTargetCount: asInteger(row.contract_target_count, 0),
        comment: asNullableString(row.comment),
        deadlineDate: asNullableString(row.deadline_date),
        focalPoint: asNullableString(row.focal_point),
        roadmapSheetNumber: asNullableString(row.roadmap_sheet_number),
        defaultDurationMonths: asInteger(row.default_duration_months, 0) || null,
        createdAt: asString(row.created_at),
        updatedAt: asString(row.updated_at),
        deletedAt: asNullableString(row.deleted_at),
        createdBy: asNullableString(row.created_by)
    };
}
function mapContract(row) {
    return {
        id: row.id_contrat,
        draftId: row.draft_id,
        ministerId: row.ministre_id,
        minister: readContractMinister(getDb(), row.ministre_id),
        workspaceId: row.workspace_id,
        dossierId: row.dossier_id,
        applicantId: row.nif,
        status: row.status,
        gender: row.sexe,
        firstName: row.prenom,
        lastName: row.nom,
        nif: row.nif,
        ninu: row.ninu,
        address: row.adresse,
        position: row.titre,
        assignment: row.lieu_affectation,
        salaryNumber: row.salaire_en_chiffre,
        salaryText: numberToFrenchWords(row.salaire_en_chiffre),
        durationMonths: row.duree_contrat,
        annee_fiscale: row.annee_fiscale,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        deletedAt: row.deleted_at,
        createdBy: row.created_by,
        identifierAlerts: JSON.parse(row.identifier_alerts),
        documentAlerts: JSON.parse(row.document_alerts),
        commentaire: row.commentaire,
        auditHistory: parseHistory(row.historique_saisie),
        tags: getTagsForContract(row.id_contrat)
    };
}
function mapTag(row) {
    return {
        id: row.id,
        workspaceId: row.workspace_id,
        name: row.name,
        color: row.color,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        deletedAt: row.deleted_at,
        createdBy: row.created_by
    };
}
function getTagsForContract(contractId) {
    var db = getDb();
    var rows = db
        .prepare("\n      SELECT t.*\n      FROM tags t\n      INNER JOIN contract_tags ct ON ct.tag_id = t.id\n      WHERE ct.contract_id = :contract_id\n        AND t.deleted_at IS NULL\n      ORDER BY t.name COLLATE NOCASE ASC\n    ")
        .all({ contract_id: contractId });
    return rows.map(mapTag);
}
function normalizeTagName(name) {
    return name.trim().replace(/\s+/g, " ");
}
function tagColor(name) {
    var hash = 0;
    for (var _i = 0, name_1 = name; _i < name_1.length; _i++) {
        var char = name_1[_i];
        hash = (hash * 31 + char.charCodeAt(0)) % 360;
    }
    return "hsl(".concat(hash, ", 70%, 42%)");
}
function getDbFilePath() {
    var fromEnv = process.env.CONTRIBUTION_SQLITE_PATH;
    if (fromEnv === null || fromEnv === void 0 ? void 0 : fromEnv.trim()) {
        return path.resolve(process.cwd(), fromEnv.trim());
    }
    return path.resolve(process.cwd(), ".local-data", SQLITE_FILENAME);
}
function ensureDir(filePath) {
    var directory = path.dirname(filePath);
    fs.mkdirSync(directory, { recursive: true });
}
var cachedDb = null;
function getDb() {
    if (cachedDb) {
        return cachedDb;
    }
    var filePath = getDbFilePath();
    ensureDir(filePath);
    var db = new DatabaseSync(filePath);
    db.exec("PRAGMA foreign_keys = ON;");
    db.exec("PRAGMA journal_mode = WAL;");
    db.exec("\n    CREATE TABLE IF NOT EXISTS workspaces (\n      id TEXT PRIMARY KEY,\n      name TEXT NOT NULL,\n      created_at TEXT NOT NULL,\n      updated_at TEXT NOT NULL,\n      deleted_at TEXT\n    );\n\n    CREATE TABLE IF NOT EXISTS restriction_operations (\n      actor_id TEXT NOT NULL,\n      operation_id TEXT NOT NULL,\n      result TEXT NOT NULL,\n      PRIMARY KEY (actor_id, operation_id)\n    );\n\n    CREATE TABLE IF NOT EXISTS restriction_entries (\n      nif TEXT NOT NULL CHECK (nif GLOB '[0-9][0-9][0-9]-[0-9][0-9][0-9]-[0-9][0-9][0-9]-[0-9]'),\n      nom TEXT NOT NULL CHECK (trim(nom) <> ''),\n      prenom TEXT NOT NULL CHECK (trim(prenom) <> ''),\n      categorie TEXT NOT NULL CHECK (trim(categorie) <> ''),\n      category_key TEXT NOT NULL,\n      PRIMARY KEY (nif, category_key)\n    );\n\n    CREATE TABLE IF NOT EXISTS identification (\n      nif TEXT PRIMARY KEY,\n      nom TEXT NOT NULL,\n      prenom TEXT NOT NULL,\n      sexe TEXT NOT NULL CHECK (sexe IN ('Homme','Femme')),\n      ninu TEXT UNIQUE,\n      telephone TEXT,\n      adresse TEXT NOT NULL,\n      workspace_id TEXT NOT NULL DEFAULT 'workspace_default',\n      created_at TEXT NOT NULL,\n      updated_at TEXT NOT NULL,\n      deleted_at TEXT,\n      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE\n    );\n\n    CREATE INDEX IF NOT EXISTS identification_workspace_idx\n      ON identification (workspace_id);\n\n    CREATE INDEX IF NOT EXISTS identification_name_idx\n      ON identification (workspace_id, nom, prenom);\n\n    CREATE INDEX IF NOT EXISTS identification_ninu_idx\n      ON identification (workspace_id, ninu);\n\n    CREATE TABLE IF NOT EXISTS dossiers (\n      id TEXT PRIMARY KEY,\n      workspace_id TEXT NOT NULL,\n      id_contrat TEXT,\n      name TEXT NOT NULL,\n      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','classified')),\n      is_ephemeral INTEGER NOT NULL DEFAULT 0,\n      priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal','urgence')),\n      contract_target_count INTEGER NOT NULL DEFAULT 0 CHECK (contract_target_count >= 0),\n      comment TEXT,\n      deadline_date TEXT,\n      focal_point TEXT,\n      roadmap_sheet_number TEXT,\n      default_duration_months INTEGER,\n      created_at TEXT NOT NULL,\n      updated_at TEXT NOT NULL,\n      deleted_at TEXT,\n      created_by TEXT,\n      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE\n    );\n\n    CREATE UNIQUE INDEX IF NOT EXISTS dossiers_workspace_name_unique_idx\n      ON dossiers (workspace_id, name COLLATE NOCASE)\n      WHERE deleted_at IS NULL;\n\n    CREATE INDEX IF NOT EXISTS dossiers_workspace_idx\n      ON dossiers (workspace_id);\n\n    CREATE TABLE IF NOT EXISTS contract_roadmaps (\n      workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,\n      id TEXT NOT NULL,\n      contract_ids TEXT NOT NULL,\n      image TEXT NOT NULL,\n      PRIMARY KEY (workspace_id, id)\n    );\n\n    CREATE TABLE IF NOT EXISTS dossier_roadmaps (\n      dossier_id TEXT NOT NULL REFERENCES dossiers(id) ON DELETE CASCADE,\n      id TEXT NOT NULL,\n      image TEXT NOT NULL,\n      PRIMARY KEY (dossier_id, id)\n    );\n\n    CREATE TABLE IF NOT EXISTS contrat (\n      id_contrat TEXT PRIMARY KEY,\n      nif TEXT NOT NULL,\n      duree_contrat INTEGER NOT NULL DEFAULT 12,\n      annee_fiscale TEXT NOT NULL,\n      salaire_en_chiffre REAL NOT NULL,\n      titre TEXT NOT NULL,\n      lieu_affectation TEXT NOT NULL,\n      historique_saisie TEXT NOT NULL,\n      commentaire TEXT,\n      created_by TEXT,\n      workspace_id TEXT NOT NULL,\n      dossier_id TEXT,\n      status TEXT NOT NULL DEFAULT 'draft'\n        CHECK (status IN ('draft','final','saisie','liste','correction','imprime','signe','transfere','classe')),\n      created_at TEXT NOT NULL,\n      updated_at TEXT NOT NULL,\n      deleted_at TEXT,\n      FOREIGN KEY (nif) REFERENCES identification(nif) ON DELETE RESTRICT ON UPDATE CASCADE,\n      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE,\n      FOREIGN KEY (dossier_id) REFERENCES dossiers(id) ON DELETE SET NULL\n    );\n\n    CREATE INDEX IF NOT EXISTS contrat_workspace_idx\n      ON contrat (workspace_id);\n\n    CREATE INDEX IF NOT EXISTS contrat_nif_idx\n      ON contrat (workspace_id, nif);\n\n    CREATE INDEX IF NOT EXISTS contrat_dossier_idx\n      ON contrat (workspace_id, dossier_id);\n\n    CREATE TABLE IF NOT EXISTS tags (\n      id TEXT PRIMARY KEY,\n      workspace_id TEXT NOT NULL,\n      name TEXT NOT NULL,\n      color TEXT NOT NULL DEFAULT '#64748b',\n      created_at TEXT NOT NULL,\n      updated_at TEXT NOT NULL,\n      deleted_at TEXT,\n      created_by TEXT,\n      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE\n    );\n\n    CREATE UNIQUE INDEX IF NOT EXISTS tags_workspace_name_unique_idx\n      ON tags (workspace_id, name COLLATE NOCASE)\n      WHERE deleted_at IS NULL;\n\n    CREATE INDEX IF NOT EXISTS tags_workspace_idx\n      ON tags (workspace_id);\n\n    CREATE TABLE IF NOT EXISTS contract_tags (\n      contract_id TEXT NOT NULL,\n      tag_id TEXT NOT NULL,\n      created_at TEXT NOT NULL,\n      PRIMARY KEY (contract_id, tag_id),\n      FOREIGN KEY (contract_id) REFERENCES contrat(id_contrat) ON DELETE CASCADE,\n      FOREIGN KEY (tag_id) REFERENCES tags(id) ON DELETE CASCADE\n    );\n\n    CREATE INDEX IF NOT EXISTS contract_tags_contract_id_idx\n      ON contract_tags (contract_id);\n\n    CREATE INDEX IF NOT EXISTS contract_tags_tag_id_idx\n      ON contract_tags (tag_id);\n\n    CREATE TABLE IF NOT EXISTS contract_print_jobs (\n      id TEXT PRIMARY KEY,\n      workspace_id TEXT NOT NULL,\n      contract_ids_json TEXT NOT NULL,\n      created_at TEXT NOT NULL,\n      printed_at TEXT,\n      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE\n    );\n\n    CREATE TABLE IF NOT EXISTS autocompletion (\n      id TEXT PRIMARY KEY,\n      type TEXT NOT NULL CHECK (type IN ('address','position','institution')),\n      label TEXT NOT NULL,\n      salaries TEXT,\n      address_keywords TEXT,\n      department TEXT,\n      commune TEXT,\n      order_index INTEGER NOT NULL DEFAULT 0,\n      workspace_id TEXT NOT NULL,\n      created_at TEXT NOT NULL,\n      updated_at TEXT NOT NULL,\n      FOREIGN KEY (workspace_id) REFERENCES workspaces(id) ON DELETE CASCADE\n    );\n\n    CREATE INDEX IF NOT EXISTS autocompletion_workspace_type_idx\n      ON autocompletion (workspace_id, type);\n  ");
    var ensureColumns = function (table, columns) {
        var info = db.prepare("PRAGMA table_info(".concat(table, ")")).all();
        var _loop_1 = function (column) {
            if (!info.some(function (item) { return item.name === column.name; })) {
                db.exec(column.sql);
            }
        };
        for (var _i = 0, columns_1 = columns; _i < columns_1.length; _i++) {
            var column = columns_1[_i];
            _loop_1(column);
        }
    };
    ensureColumns("autocompletion", [
        {
            name: "salaries",
            sql: "ALTER TABLE autocompletion ADD COLUMN salaries TEXT;"
        },
        {
            name: "department",
            sql: "ALTER TABLE autocompletion ADD COLUMN department TEXT;"
        },
        {
            name: "commune",
            sql: "ALTER TABLE autocompletion ADD COLUMN commune TEXT;"
        },
        { name: "institution_type", sql: "ALTER TABLE autocompletion ADD COLUMN institution_type TEXT;" },
        { name: "prefix", sql: "ALTER TABLE autocompletion ADD COLUMN prefix TEXT;" },
        { name: "source_url", sql: "ALTER TABLE autocompletion ADD COLUMN source_url TEXT;" },
        { name: "version", sql: "ALTER TABLE autocompletion ADD COLUMN version INTEGER NOT NULL DEFAULT 1;"
        }
    ]);
    ensureColumns("identification", [
        {
            name: "telephone",
            sql: "ALTER TABLE identification ADD COLUMN telephone TEXT;"
        }
    ]);
    ensureColumns("dossiers", [
        {
            name: "parent_id",
            sql: "ALTER TABLE dossiers ADD COLUMN parent_id TEXT REFERENCES dossiers(id) ON DELETE RESTRICT;"
        },
        {
            name: "color",
            sql: "ALTER TABLE dossiers ADD COLUMN color TEXT CHECK (color IS NULL OR color GLOB '#[0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f][0-9A-Fa-f]');"
        },
        {
            name: "status",
            sql: "ALTER TABLE dossiers ADD COLUMN status TEXT NOT NULL DEFAULT 'active';"
        },
        {
            name: "default_duration_months",
            sql: "ALTER TABLE dossiers ADD COLUMN default_duration_months INTEGER;"
        },
        {
            name: "created_by",
            sql: "ALTER TABLE dossiers ADD COLUMN created_by TEXT;"
        }
    ]);
    // Existing folders remain roots. New links are validated at insertion and cannot be changed later.
    db.exec("\n    CREATE INDEX IF NOT EXISTS dossiers_parent_idx ON dossiers(parent_id) WHERE parent_id IS NOT NULL;\n    CREATE TRIGGER IF NOT EXISTS dossier_parent_insert BEFORE INSERT ON dossiers\n    WHEN NEW.parent_id IS NOT NULL AND NOT EXISTS (\n      SELECT 1 FROM dossiers WHERE id = NEW.parent_id AND workspace_id = NEW.workspace_id\n        AND deleted_at IS NULL AND id <> NEW.id\n    )\n    BEGIN SELECT RAISE(ABORT, 'Dossier parent introuvable.'); END;\n    CREATE TRIGGER IF NOT EXISTS dossier_parent_immutable BEFORE UPDATE OF parent_id, workspace_id ON dossiers\n    WHEN NEW.parent_id IS NOT OLD.parent_id OR NEW.workspace_id IS NOT OLD.workspace_id\n    BEGIN SELECT RAISE(ABORT, 'Le dossier parent et son espace ne peuvent pas \u00EAtre modifi\u00E9s.'); END;\n    CREATE TRIGGER IF NOT EXISTS dossier_parent_delete BEFORE UPDATE OF deleted_at ON dossiers\n    WHEN NEW.deleted_at IS NOT NULL AND EXISTS (\n      SELECT 1 FROM dossiers WHERE parent_id = OLD.id AND deleted_at IS NULL\n    )\n    BEGIN SELECT RAISE(ABORT, 'Ce dossier contient des sous-dossiers.'); END;\n  ");
    ensureColumns("contrat", [
        {
            name: "identifier_alerts",
            sql: "ALTER TABLE contrat ADD COLUMN identifier_alerts TEXT NOT NULL DEFAULT '[]';"
        },
        {
            name: "document_alerts",
            sql: "ALTER TABLE contrat ADD COLUMN document_alerts TEXT NOT NULL DEFAULT '[]';"
        },
        {
            name: "commentaire",
            sql: "ALTER TABLE contrat ADD COLUMN commentaire TEXT;"
        },
        {
            name: "created_by",
            sql: "ALTER TABLE contrat ADD COLUMN created_by TEXT;"
        }
    ]);
    var now = nowIso();
    var upsertWorkspace = db.prepare("\n    INSERT INTO workspaces (id, name, created_at, updated_at)\n    VALUES (:id, :name, :created_at, :updated_at)\n    ON CONFLICT(id) DO UPDATE SET\n      name = excluded.name,\n      updated_at = excluded.updated_at\n  ");
    for (var _i = 0, WORKSPACES_1 = WORKSPACES; _i < WORKSPACES_1.length; _i++) {
        var workspace = WORKSPACES_1[_i];
        upsertWorkspace.run({
            id: workspace.id,
            name: workspace.name,
            created_at: now,
            updated_at: now
        });
    }
    var existingAutoCount = db.prepare("SELECT count(*) as c FROM autocompletion WHERE workspace_id = 'workspace_default'").get();
    if (existingAutoCount.c === 0) {
        var addresses = [
            "Port-au-Prince", "Delmas", "Pétion-Ville", "Tabarre", "Croix-des-Bouquets",
            "Carrefour", "Kenscoff", "Gressier", "Léogâne", "Jacmel", "Les Cayes",
            "Cap-Haïtien", "Gonaïves", "Saint-Marc", "Jérémie", "Hinche"
        ];
        var positions = [
            { l: "Agent de Liaison", s: 25000 },
            { l: "Intendant", s: 35000 },
            { l: "Auxiliaire-Infirmière", s: 30000 },
            { l: "Infirmière de Ligne", s: 45000 },
            { l: "Aide-Infirmière", s: 25000 },
            { l: "Médecin", s: 75000 },
            { l: "Technicien de Laboratoire", s: 40000 },
            { l: "Pharmacien", s: 60000 },
            { l: "Sage-Femme", s: 45000 },
            { l: "Assistante Administrative", s: 30000 },
            { l: "Agent de Sécurité", s: 20000 },
            { l: "Chauffeur", s: 25000 },
            { l: "Ménagère", s: 18000 },
            { l: "Cuisinier(ère)", s: 20000 }
        ];
        var institutions = [
            { l: "Hôpital de l'Université d'État d'Haïti (HUEH)", k: ["port-au-prince"] },
            { l: "Sanatorium", k: ["port-au-prince"] },
            { l: "Centre de Santé de Delmas 33", k: ["delmas"] },
            { l: "Centre de Santé de Delmas 75", k: ["delmas"] },
            { l: "Hôpital de la Communauté Haïtienne", k: ["pétion-ville", "petion-ville"] },
            { l: "Centre de Santé de Tabarre", k: ["tabarre"] },
            { l: "Hôpital Universitaire de la Paix", k: ["delmas"] },
            { l: "Centre de Santé de Croix-des-Bouquets", k: ["croix-des-bouquets"] },
            { l: "Hôpital Sainte-Catherine Labouré", k: ["carrefour"] },
            { l: "Centre Hospitalier de Kenscoff", k: ["kenscoff"] },
            { l: "Hôpital Immaculée Conception (Les Cayes)", k: ["les cayes", "cayes"] },
            { l: "Hôpital Justinien (Cap-Haïtien)", k: ["cap-haïtien", "cap-haitien", "cap haïtien"] },
            { l: "Hôpital La Providence (Gonaïves)", k: ["gonaïves", "gonaives"] },
            { l: "Maternité Isaïe Jeanty", k: ["port-au-prince"] },
            { l: "Direction Générale", k: [] },
            { l: "Direction Départementale", k: [] }
        ];
        var insertAuto_1 = db.prepare("\n        INSERT INTO autocompletion (id, type, label, salaries, address_keywords, order_index, workspace_id, created_at, updated_at)\n        VALUES (:id, :type, :label, :salaries, :address_keywords, :order_index, :workspace_id, :created_at, :updated_at)\n    ");
        addresses.forEach(function (label, idx) {
            insertAuto_1.run({
                id: randomUUID(), type: "address",
                label: label,
                salaries: null, address_keywords: null,
                order_index: idx, workspace_id: "workspace_default", created_at: now, updated_at: now
            });
        });
        positions.forEach(function (p, idx) {
            insertAuto_1.run({
                id: randomUUID(), type: "position", label: p.l, salaries: JSON.stringify([p.s]), address_keywords: null,
                order_index: idx, workspace_id: "workspace_default", created_at: now, updated_at: now
            });
        });
        institutions.forEach(function (i, idx) {
            insertAuto_1.run({
                id: randomUUID(), type: "institution", label: i.l, salaries: null, address_keywords: JSON.stringify(i.k),
                order_index: idx, workspace_id: "workspace_default", created_at: now, updated_at: now
            });
        });
    }
    migrateSalaryText(db, filePath);
    initializeMinisters(db);
    initializeDrafts(db);
    initializeContractLists(db);
    db.exec("UPDATE contrat SET status = 'imprime' WHERE status = 'impression_partiel'");
    db.exec("CREATE TABLE IF NOT EXISTS private_lot_magnets (\n    owner_id TEXT NOT NULL, workspace_id TEXT NOT NULL REFERENCES workspaces(id),\n    fiscal_year TEXT NOT NULL, revision TEXT NOT NULL, document TEXT NOT NULL,\n    PRIMARY KEY (owner_id, workspace_id, fiscal_year)\n  )");
    cachedDb = db;
    return db;
}
function buildSqlBackupDump(db) {
    var lines = [];
    var generatedAt = nowIso();
    lines.push("-- Contribution SQLite backup");
    lines.push("-- Generated at ".concat(generatedAt));
    lines.push("PRAGMA foreign_keys=OFF;");
    lines.push("BEGIN TRANSACTION;");
    var schemaRows = db
        .prepare("\n      SELECT type, name, sql\n      FROM sqlite_master\n      WHERE sql IS NOT NULL\n        AND name NOT LIKE 'sqlite_%'\n      ORDER BY\n        CASE type\n          WHEN 'table' THEN 0\n          WHEN 'index' THEN 1\n          WHEN 'trigger' THEN 2\n          WHEN 'view' THEN 3\n          ELSE 4\n        END,\n        name\n    ")
        .all();
    // Restore data before enabling write guards (notably sealed contract lists).
    for (var _i = 0, _a = schemaRows.filter(function (item) { return item.type !== "trigger"; }); _i < _a.length; _i++) {
        var row = _a[_i];
        var statement = row.sql.trim();
        if (statement.length) {
            lines.push("".concat(statement, ";"));
        }
    }
    var tableRows = db
        .prepare("\n      SELECT name\n      FROM sqlite_master\n      WHERE type = 'table'\n        AND name NOT LIKE 'sqlite_%'\n      ORDER BY name\n    ")
        .all();
    for (var _b = 0, tableRows_1 = tableRows; _b < tableRows_1.length; _b++) {
        var tableRow = tableRows_1[_b];
        var tableName = asString(tableRow.name);
        if (!tableName) {
            continue;
        }
        var tableInfo = db
            .prepare("PRAGMA table_info(".concat(quoteIdentifier(tableName), ")"))
            .all();
        var columns = tableInfo
            .map(function (column) { return asString(column.name); })
            .filter(function (column) { return column.length > 0; });
        if (columns.length === 0) {
            continue;
        }
        var selectSql = "SELECT ".concat(columns.map(quoteIdentifier).join(", "), " FROM ").concat(quoteIdentifier(tableName));
        var rows = db.prepare(selectSql).all();
        var _loop_2 = function (row) {
            var values = columns.map(function (columnName) { return toSqlLiteral(row[columnName]); });
            lines.push("INSERT INTO ".concat(quoteIdentifier(tableName), " (").concat(columns
                .map(quoteIdentifier)
                .join(", "), ") VALUES (").concat(values.join(", "), ");"));
        };
        for (var _c = 0, rows_1 = rows; _c < rows_1.length; _c++) {
            var row = rows_1[_c];
            _loop_2(row);
        }
    }
    for (var _d = 0, _e = schemaRows.filter(function (item) { return item.type === "trigger"; }); _d < _e.length; _d++) {
        var row = _e[_d];
        lines.push("".concat(row.sql.trim(), ";"));
    }
    lines.push("COMMIT;");
    lines.push("PRAGMA foreign_keys=ON;");
    lines.push("");
    return lines.join("\n");
}
function buildContractRows(workspaceId, deletionState) {
    if (deletionState === void 0) { deletionState = "active"; }
    var db = getDb();
    var deletionClause = deletionState === "deleted"
        ? "AND c.deleted_at IS NOT NULL"
        : "AND c.deleted_at IS NULL";
    var rows = db
        .prepare("\n      SELECT\n        c.id_contrat, c.ministre_id, c.draft_id,\n        c.workspace_id,\n        c.dossier_id,\n        c.nif,\n        c.status,\n        c.duree_contrat,\n        c.salaire_en_chiffre,\n        c.titre,\n        c.lieu_affectation,\n        c.annee_fiscale,\n        c.created_at,\n        c.updated_at,\n        c.deleted_at,\n        c.historique_saisie,\n        c.identifier_alerts,\n        c.document_alerts,\n        c.commentaire,\n        c.created_by,\n        i.nom,\n        i.prenom,\n        i.sexe,\n        i.ninu,\n        i.adresse\n      FROM contrat c\n      INNER JOIN identification i ON i.nif = c.nif\n      WHERE c.workspace_id = :workspace_id\n        ".concat(deletionClause, "\n    "))
        .all({ workspace_id: workspaceId });
    return rows;
}
function buildContractId(db, date, requestedFiscalYear) {
    var _a;
    if (date === void 0) { date = new Date(); }
    var fiscalMatch = /^(\d{4})-(\d{4})$/.exec((_a = requestedFiscalYear === null || requestedFiscalYear === void 0 ? void 0 : requestedFiscalYear.trim()) !== null && _a !== void 0 ? _a : "");
    var fiscal = fiscalMatch && Number(fiscalMatch[2]) === Number(fiscalMatch[1]) + 1
        ? {
            code: "".concat(fiscalMatch[1].slice(-2)).concat(fiscalMatch[2].slice(-2)),
            label: "".concat(fiscalMatch[1], "-").concat(fiscalMatch[2])
        }
        : fiscalYearFor(date);
    var existsStatement = db.prepare("SELECT id_contrat FROM contrat WHERE id_contrat = :id LIMIT 1");
    for (var index = 0; index < 200; index += 1) {
        var suffix = String(randomInt(0, 10000)).padStart(4, "0");
        var candidate = "".concat(fiscal.code).concat(suffix);
        var existing = existsStatement.get({ id: candidate });
        if (!existing) {
            return { id: candidate, fiscalYearLabel: fiscal.label };
        }
    }
    throw new HttpError(500, "Impossible de générer un ID_Contrat unique.");
}
function operatorFromRequest(req) {
    var raw = req.headers["x-operator-name"];
    var name = "Administrateur";
    if (typeof raw === "string" && raw.trim()) {
        name = raw.trim();
    }
    else if (Array.isArray(raw)) {
        var first = raw.find(function (item) { return item.trim(); });
        if (first) {
            name = first.trim();
        }
    }
    var idHeader = req.headers["x-operator-id"];
    var roleHeader = req.headers["x-operator-role"];
    return {
        id: typeof idHeader === "string" ? idHeader : null,
        name: name,
        role: typeof roleHeader === "string" ? roleHeader : null
    };
}
function handleRoadmapPages(req, res, db, url, method) {
    return __awaiter(this, void 0, void 0, function () {
        var actor, workspace, contracts, dossier, id, where, row, rows, scope, row, _a, pages, contractIds, insert, _i, pages_1, page, image;
        var _b, _c;
        return __generator(this, function (_d) {
            switch (_d.label) {
                case 0:
                    actor = operatorFromRequest(req);
                    workspace = url.searchParams.get("workspaceId");
                    contracts = url.pathname === "".concat(API_PREFIX, "/contracts/roadmaps/pages");
                    dossier = url.searchParams.get("dossierId");
                    id = url.searchParams.get("id");
                    if (!workspace || !actor.id || !["admin", "agent", "controller", "reader"].includes((_b = actor.role) !== null && _b !== void 0 ? _b : "")) {
                        throw new HttpError(403, "Connexion requise.");
                    }
                    if (method === "GET") {
                        if (contracts) {
                            where = "FROM contract_roadmaps p WHERE workspace_id = ? AND EXISTS (\n        SELECT 1 FROM contrat c JOIN json_each(p.contract_ids) j ON c.id_contrat = j.value\n        WHERE c.workspace_id = p.workspace_id AND c.deleted_at IS NULL)";
                            if (id) {
                                row = db.prepare("SELECT image ".concat(where, " AND id = ?")).get(workspace, id);
                                if (!row)
                                    throw new HttpError(404, "Image introuvable.");
                                sendJson(res, 200, row.image);
                            }
                            else {
                                rows = db.prepare("SELECT id, contract_ids ".concat(where, " ORDER BY id")).all(workspace);
                                sendJson(res, 200, rows.map(function (row) { return ({ id: row.id, contract_ids: JSON.parse(asString(row.contract_ids)) }); }));
                            }
                            return [2 /*return*/];
                        }
                        scope = "FROM dossier_roadmaps p JOIN dossiers d ON d.id = p.dossier_id\n      WHERE d.workspace_id = ? AND d.deleted_at IS NULL";
                        if (id) {
                            row = db.prepare("SELECT p.image ".concat(scope, " AND p.dossier_id = ? AND p.id = ?")).get(workspace, dossier, id);
                            if (!row)
                                throw new HttpError(404, "Image introuvable.");
                            sendJson(res, 200, row.image);
                        }
                        else {
                            sendJson(res, 200, db.prepare("SELECT p.dossier_id, p.id ".concat(scope, " ORDER BY p.dossier_id, p.id")).all(workspace));
                        }
                        return [2 /*return*/];
                    }
                    if (method !== "POST")
                        throw new HttpError(405, "Méthode non autorisée.");
                    if (actor.role !== "agent" && actor.role !== "admin" && !(contracts && actor.role === "controller")) {
                        throw new HttpError(403, "Modification non autorisée.");
                    }
                    return [4 /*yield*/, parseBody(req)];
                case 1:
                    _a = _d.sent(), pages = _a.pages, contractIds = _a.contractIds;
                    if (contracts) {
                        if (!Array.isArray(contractIds) || !contractIds.length || contractIds.some(function (id) { return typeof id !== "string"; }) ||
                            ((_c = db.prepare("SELECT count(*) AS n FROM contrat WHERE workspace_id=? AND deleted_at IS NULL\n          AND id_contrat IN (SELECT value FROM json_each(?))").get(workspace, JSON.stringify(contractIds))) === null || _c === void 0 ? void 0 : _c.n) !== contractIds.length) {
                            throw new HttpError(400, "Sélection de contrats invalide.");
                        }
                    }
                    else if (!db.prepare("SELECT 1 FROM dossiers WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL").get(dossier, workspace)) {
                        throw new HttpError(404, "Dossier introuvable.");
                    }
                    if (!Array.isArray(pages) || !pages.length)
                        throw new HttpError(400, "Image requise.");
                    insert = db.prepare(contracts
                        ? "INSERT INTO contract_roadmaps (workspace_id, id, contract_ids, image) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING"
                        : "INSERT INTO dossier_roadmaps (dossier_id, id, image) VALUES (?, ?, ?) ON CONFLICT DO NOTHING");
                    db.exec("BEGIN");
                    try {
                        for (_i = 0, pages_1 = pages; _i < pages_1.length; _i++) {
                            page = pages_1[_i];
                            image = page === null || page === void 0 ? void 0 : page.image;
                            if (typeof (page === null || page === void 0 ? void 0 : page.id) !== "string" || !page.id || page.id.length > 100 || typeof image !== "string" ||
                                image.length > 8388608 || !image.startsWith("/9j/") || Buffer.from(image, "base64").subarray(-2).toString("hex") !== "ffd9") {
                                throw new HttpError(400, "Image invalide.");
                            }
                            if (contracts)
                                insert.run(workspace, page.id, JSON.stringify(contractIds), image);
                            else
                                insert.run(dossier, page.id, image);
                        }
                        db.exec("COMMIT");
                    }
                    catch (error) {
                        db.exec("ROLLBACK");
                        throw error;
                    }
                    sendJson(res, 200, true);
                    return [2 /*return*/];
            }
        });
    });
}
function handleLotMagnets(req, res, db, url, method) {
    return __awaiter(this, void 0, void 0, function () {
        var owner, workspace, rows, body, year, revision, previous, document, payload, result;
        return __generator(this, function (_a) {
            switch (_a.label) {
                case 0:
                    owner = operatorFromRequest(req).id;
                    workspace = url.searchParams.get("workspaceId");
                    if (!owner || owner !== url.searchParams.get("userId") || !workspace)
                        throw new HttpError(403, "Compte indisponible.");
                    if (method === "GET") {
                        rows = db.prepare("SELECT fiscal_year, revision, document FROM private_lot_magnets\n      WHERE owner_id = ? AND workspace_id = ?").all(owner, workspace);
                        sendJson(res, 200, rows.map(function (row) { return (__assign(__assign({}, row), { document: JSON.parse(asString(row.document)) })); }));
                        return [2 /*return*/];
                    }
                    return [4 /*yield*/, parseBody(req)];
                case 1:
                    body = _a.sent();
                    year = asString(body.fiscal_year);
                    revision = asString(body.revision);
                    previous = asString(body.previous);
                    document = body.document;
                    if (!/^\d{4}-\d{4}$/.test(year) || !revision || !Array.isArray(document === null || document === void 0 ? void 0 : document.ids) || !Array.isArray(document === null || document === void 0 ? void 0 : document.magnets))
                        throw new HttpError(400, "Aimants invalides.");
                    payload = JSON.stringify(document);
                    result = previous
                        ? db.prepare("UPDATE private_lot_magnets SET revision = ?, document = ?\n        WHERE owner_id = ? AND workspace_id = ? AND fiscal_year = ? AND revision = ?")
                            .run(revision, payload, owner, workspace, year, previous)
                        : db.prepare("INSERT INTO private_lot_magnets (owner_id, workspace_id, fiscal_year, revision, document)\n        VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING").run(owner, workspace, year, revision, payload);
                    sendJson(res, 200, Number(result.changes) === 1);
                    return [2 /*return*/];
            }
        });
    });
}
function handleRestrictions(req, res, db, url, method) {
    return __awaiter(this, void 0, void 0, function () {
        var actor, rows, body, legacy, kind, items, id, insert, remove, added, result, receipt, _i, items_1, patch, row, _a, items_2, item, row, nif, lastName, firstName, category, count;
        var _b, _c;
        return __generator(this, function (_d) {
            switch (_d.label) {
                case 0:
                    actor = operatorFromRequest(req);
                    if (!actor.id || !["admin", "agent", "controller", "reader"].includes((_b = actor.role) !== null && _b !== void 0 ? _b : "")) {
                        throw new HttpError(403, "Connexion requise.");
                    }
                    if (method === "GET") {
                        if (url.searchParams.has("count")) {
                            sendJson(res, 200, (_c = db.prepare("SELECT count(*) AS total FROM restriction_entries").get()) === null || _c === void 0 ? void 0 : _c.total);
                            return [2 /*return*/];
                        }
                        rows = db.prepare("SELECT nif, nom AS lastName, prenom AS firstName, categorie AS category FROM restriction_entries ORDER BY nif, category_key").all();
                        sendJson(res, 200, rows);
                        return [2 /*return*/];
                    }
                    if (!(method === "POST")) return [3 /*break*/, 2];
                    return [4 /*yield*/, parseBody(req)];
                case 1:
                    body = _d.sent();
                    legacy = body.kind === undefined;
                    kind = legacy ? "import" : body.kind;
                    items = legacy ? body.rows : body.items;
                    id = asString(body.id);
                    if ((!legacy && (!id.trim() || id.length > 150)) || (kind !== "import" && kind !== "change") ||
                        !Array.isArray(items) || !items.length || (kind === "import" && items.length > 5000)) {
                        throw new HttpError(400, "Lot de restrictions invalide.");
                    }
                    if (actor.role !== "admin" && (kind === "change" || actor.role !== "agent")) {
                        if (legacy)
                            throw new HttpError(403, "Import non autorisé.");
                        sendJson(res, 200, "denied");
                        return [2 /*return*/];
                    }
                    insert = db.prepare("INSERT INTO restriction_entries (nif, nom, prenom, categorie, category_key) VALUES (?, ?, ?, ?, ?) ON CONFLICT (nif, category_key) DO NOTHING");
                    remove = db.prepare("DELETE FROM restriction_entries WHERE nif = ? AND category_key = ? AND nom = ? AND prenom = ? AND categorie = ?");
                    added = 0;
                    result = "ok";
                    db.exec("BEGIN IMMEDIATE");
                    try {
                        receipt = !legacy && db.prepare("SELECT result FROM restriction_operations WHERE actor_id = ? AND operation_id = ?").get(actor.id, id);
                        if (receipt) {
                            result = String(receipt.result);
                        }
                        else {
                            db.exec("SAVEPOINT restriction_batch");
                            if (kind === "change") {
                                for (_i = 0, items_1 = items; _i < items_1.length; _i++) {
                                    patch = items_1[_i];
                                    if (!(patch === null || patch === void 0 ? void 0 : patch.before) || patch.after === undefined)
                                        throw new HttpError(400, "Modification invalide.");
                                    row = patch.before;
                                    if (!remove.run(asString(row.nif), asString(row.category).trim().toLowerCase(), asString(row.lastName), asString(row.firstName), asString(row.category)).changes) {
                                        result = "conflict";
                                        break;
                                    }
                                }
                            }
                            if (result === "ok")
                                for (_a = 0, items_2 = items; _a < items_2.length; _a++) {
                                    item = items_2[_a];
                                    row = kind === "change" ? item.after : item;
                                    if (kind === "change" && row === null)
                                        continue;
                                    nif = asString(row === null || row === void 0 ? void 0 : row.nif);
                                    lastName = asString(row === null || row === void 0 ? void 0 : row.lastName).trim();
                                    firstName = asString(row === null || row === void 0 ? void 0 : row.firstName).trim();
                                    category = asString(row === null || row === void 0 ? void 0 : row.category).trim().normalize("NFC");
                                    if (!/^\d{3}-\d{3}-\d{3}-\d$/.test(nif) || !lastName || !firstName || !category)
                                        throw new HttpError(400, "Ligne de restriction invalide.");
                                    count = Number(insert.run(nif, lastName, firstName, category, category.toLowerCase()).changes);
                                    if (!count && kind === "change") {
                                        result = "conflict";
                                        break;
                                    }
                                    added += count;
                                }
                            if (result === "conflict")
                                db.exec("ROLLBACK TO restriction_batch");
                            db.exec("RELEASE restriction_batch");
                            if (!legacy)
                                db.prepare("INSERT INTO restriction_operations VALUES (?, ?, ?)").run(actor.id, id, result);
                        }
                        db.exec("COMMIT");
                    }
                    catch (error) {
                        db.exec("ROLLBACK");
                        throw error;
                    }
                    sendJson(res, 200, legacy ? added : result);
                    return [2 /*return*/];
                case 2: throw new HttpError(405, "Méthode non autorisée.");
            }
        });
    });
}
// A card may change the person and the contract together. This runs in the
// same transaction as the contract PATCH, including any linked printed rows.
function saveCardIdentity(db, body, current, operator, at) {
    var _a;
    var next = body.cardIdentity;
    var expected = body.expectedIdentity;
    var workspace = asString(current.workspace_id);
    var oldNif = asString(current.nif);
    var row = db.prepare("SELECT * FROM identification WHERE nif=? AND workspace_id=? AND deleted_at IS NULL")
        .get(oldNif, workspace);
    if (!row || !expected || workspace !== body.workspaceId || workspace !== next.workspaceId ||
        oldNif !== next.id || next.nif !== body.nif)
        throw new HttpError(409, "La fiche d’identification a changé.");
    var before = mapApplicant(row);
    if (next.phone !== undefined && next.expectedUpdatedAt !== before.updatedAt) {
        throw new HttpError(409, "La fiche d’identification a changé.");
    }
    var phone = next.phone === undefined ? before.phone : asNullableString(next.phone);
    var fields = ["firstName", "lastName", "gender", "nif", "ninu", "address"];
    var changes = [];
    for (var _i = 0, fields_1 = fields; _i < fields_1.length; _i++) {
        var field = fields_1[_i];
        if (((_a = expected[field]) !== null && _a !== void 0 ? _a : null) !== before[field])
            throw new HttpError(409, "La fiche d’identification a changé.");
        var value = asNullableString(next[field]);
        if (!value && field !== "ninu")
            throw new HttpError(400, "Identité incomplète.");
        if (value !== before[field])
            changes.push({ field: field, previousValue: before[field], newValue: value });
    }
    if (next.gender !== "Homme" && next.gender !== "Femme")
        throw new HttpError(400, "Le sexe est invalide.");
    var nif = asString(next.nif);
    var ninu = asNullableString(next.ninu);
    if (db.prepare("SELECT 1 FROM identification WHERE nif<>? AND (nif=? OR ninu=?)").get(oldNif, nif, ninu)) {
        throw new HttpError(409, "Ce NIF ou ce NINU appartient déjà à une autre personne.");
    }
    db.prepare("UPDATE identification SET nif=?, ninu=?, prenom=?, nom=?, sexe=?, adresse=?, telephone=?, updated_at=?\n    WHERE nif=? AND workspace_id=?").run(nif, ninu, asString(next.firstName), asString(next.lastName), next.gender, asString(next.address), phone, at, oldNif, workspace);
    var titles = Array.isArray(body.linkedTitles) ? body.linkedTitles : [];
    var linked = db.prepare("SELECT id_contrat, titre, status, historique_saisie FROM contrat\n    WHERE workspace_id=? AND nif=? AND id_contrat<>? AND deleted_at IS NULL").all(workspace, nif, asString(current.id_contrat));
    var _loop_3 = function (other) {
        var delta = __spreadArray([], changes, true);
        var title = asString(other.titre);
        if (before.gender !== next.gender) {
            var match = titles.find(function (candidate) { return candidate.id === other.id_contrat; });
            if (!match || match.previous !== title || !asString(match.position).trim()) {
                throw new HttpError(409, "Un contrat lié a changé. Actualisez la carte.");
            }
            title = asString(match.position);
            if (title !== other.titre)
                delta.push({ field: "position", previousValue: asString(other.titre), newValue: title });
        }
        var status_1 = other.status === "imprime" && delta.length ? "correction" : asString(other.status);
        if (status_1 !== other.status)
            delta.push({ field: "status", previousValue: asString(other.status), newValue: status_1 });
        if (status_1 === other.status && title === other.titre)
            return "continue";
        var history_1 = parseHistory(asNullableString(other.historique_saisie));
        appendHistoryEntry(history_1, operator, "modification", delta, at);
        db.prepare("UPDATE contrat SET titre=?, status=?, historique_saisie=?, updated_at=? WHERE id_contrat=?")
            .run(title, status_1, JSON.stringify(history_1), at, other.id_contrat);
    };
    for (var _b = 0, linked_1 = linked; _b < linked_1.length; _b++) {
        var other = linked_1[_b];
        _loop_3(other);
    }
    return changes;
}
function handleSpellingCorrection(req, res, db) {
    return __awaiter(this, void 0, void 0, function () {
        var actor, body, workspaceId, corrections, targets, references, _i, corrections_1, correction, _a, field, original, proposed, selected, referenceIds, before, after, type, _b, selected_1, item, id, updatedAt, target, _c, referenceIds_1, id, timestamp_1, read_1, bulk_1, edits, entries, names, matched, _d, entries_1, entry, patch, current, label, key, update, _e, edits_1, edit, rename_1;
        var _f, _g, _h;
        return __generator(this, function (_j) {
            switch (_j.label) {
                case 0:
                    actor = operatorFromRequest(req);
                    if (!actor.id || !["admin", "agent", "controller"].includes((_f = actor.role) !== null && _f !== void 0 ? _f : "")) {
                        throw new HttpError(403, "Modification non autorisée.");
                    }
                    return [4 /*yield*/, parseBody(req)];
                case 1:
                    body = _j.sent();
                    workspaceId = body.workspaceId;
                    corrections = body.corrections === undefined ? [body] : body.corrections;
                    if (typeof workspaceId !== "string" || !workspaceId.trim() || !Array.isArray(corrections) || !corrections.length) {
                        throw new HttpError(400, "Sélection de corrections invalide.");
                    }
                    targets = new Map();
                    references = new Map();
                    for (_i = 0, corrections_1 = corrections; _i < corrections_1.length; _i++) {
                        correction = corrections_1[_i];
                        _a = correction !== null && correction !== void 0 ? correction : {}, field = _a.field, original = _a.original, proposed = _a.proposed, selected = _a.contracts, referenceIds = _a.referenceIds;
                        if ((field !== "position" && field !== "assignment") || !asString(original).trim() || !asString(proposed).trim() ||
                            !Array.isArray(selected) || !Array.isArray(referenceIds) || (!selected.length && !referenceIds.length)) {
                            throw new HttpError(400, "Sélection ou correction invalide.");
                        }
                        if (referenceIds.length && actor.role !== "admin") {
                            throw new HttpError(403, "Modification du catalogue réservée aux administrateurs.");
                        }
                        before = asString(original).normalize("NFC");
                        after = asString(proposed).trim().normalize("NFC");
                        type = field === "position" ? "position" : "institution";
                        if (before === after || (type === "institution" && referenceIds.length && after.length > 250)) {
                            throw new HttpError(400, "Correction invalide.");
                        }
                        for (_b = 0, selected_1 = selected; _b < selected_1.length; _b++) {
                            item = selected_1[_b];
                            id = asString(item === null || item === void 0 ? void 0 : item.id);
                            updatedAt = asString(item === null || item === void 0 ? void 0 : item.updatedAt);
                            target = (_g = targets.get(id)) !== null && _g !== void 0 ? _g : { updatedAt: updatedAt };
                            if (!id.trim() || !updatedAt || target[field])
                                throw new HttpError(400, "Sélection de contrats invalide.");
                            if (target.updatedAt !== updatedAt)
                                throw new HttpError(409, "Un contrat a changé. Actualisez les propositions.");
                            target[field] = { before: before, after: after };
                            targets.set(id, target);
                        }
                        for (_c = 0, referenceIds_1 = referenceIds; _c < referenceIds_1.length; _c++) {
                            id = referenceIds_1[_c];
                            if (!asString(id).trim() || references.has(id))
                                throw new HttpError(400, "Sélection de références invalide.");
                            references.set(id, { type: type, before: before, after: after });
                        }
                    }
                    db.exec("BEGIN IMMEDIATE");
                    try {
                        timestamp_1 = nowIso();
                        read_1 = db.prepare("SELECT c.titre AS position, c.lieu_affectation AS assignment, c.updated_at,\n        c.status, c.historique_saisie, l.sealed_at\n      FROM contrat c LEFT JOIN contract_list_members m ON m.contract_id = c.id_contrat\n      LEFT JOIN contract_lists l ON l.id = m.list_id\n      WHERE c.id_contrat = ? AND c.workspace_id = ? AND c.deleted_at IS NULL");
                        bulk_1 = body.bulk === true || corrections.length > 1 || targets.size > 1;
                        edits = Array.from(targets, function (_a) {
                            var _b, _c, _d, _e;
                            var id = _a[0], target = _a[1];
                            var row = read_1.get(id, workspaceId);
                            if (!row || row.updated_at !== target.updatedAt)
                                throw new HttpError(409, "Un contrat a changé. Actualisez les propositions.");
                            if (row.sealed_at != null)
                                throw new HttpError(409, "Un contrat appartient à un lot scellé.");
                            var changes = [];
                            for (var _i = 0, _f = ["position", "assignment"]; _i < _f.length; _i++) {
                                var field = _f[_i];
                                var replacement = target[field];
                                if (!replacement)
                                    continue;
                                var previousValue = asString(row[field]);
                                if (previousValue.normalize("NFC") !== replacement.before) {
                                    throw new HttpError(409, "Un contrat a changé. Actualisez les propositions.");
                                }
                                changes.push({ field: field, previousValue: previousValue, newValue: replacement.after });
                            }
                            var nextStatus = !bulk_1 && row.status === "imprime" ? "correction" : asString(row.status);
                            if (nextStatus !== row.status)
                                changes.push({ field: "status", previousValue: "imprime", newValue: nextStatus });
                            var contractHistory = parseHistory(asNullableString(row.historique_saisie));
                            appendHistoryEntry(contractHistory, actor, "modification", changes, timestamp_1);
                            return { id: id, position: (_c = (_b = target.position) === null || _b === void 0 ? void 0 : _b.after) !== null && _c !== void 0 ? _c : row.position, assignment: (_e = (_d = target.assignment) === null || _d === void 0 ? void 0 : _d.after) !== null && _e !== void 0 ? _e : row.assignment, nextStatus: nextStatus, audit: JSON.stringify(contractHistory) };
                        });
                        // Compare the final catalogue, including collisions between selected proposals.
                        if (references.size) {
                            entries = db.prepare("SELECT id, type, label FROM autocompletion WHERE workspace_id = ? AND type IN ('institution','position')")
                                .all(workspaceId);
                            names = new Map();
                            matched = 0;
                            for (_d = 0, entries_1 = entries; _d < entries_1.length; _d++) {
                                entry = entries_1[_d];
                                patch = references.get(asString(entry.id));
                                current = asString(entry.label).normalize("NFC");
                                if (patch) {
                                    if (entry.type !== patch.type || current !== patch.before) {
                                        throw new HttpError(409, "Le catalogue a changé. Actualisez les propositions.");
                                    }
                                    matched++;
                                }
                                label = (_h = patch === null || patch === void 0 ? void 0 : patch.after) !== null && _h !== void 0 ? _h : current;
                                key = entry.type === "institution" ? "i:" + normalizeInstitution(label) : "p:" + label;
                                if (names.has(key) && (patch || names.get(key))) {
                                    throw new HttpError(409, entry.type === "institution" ? "Cette institution existe déjà." : "Cette fonction existe déjà.");
                                }
                                names.set(key, !!patch);
                            }
                            if (matched !== references.size)
                                throw new HttpError(409, "Le catalogue a changé. Actualisez les propositions.");
                        }
                        update = db.prepare("UPDATE contrat SET titre = ?, lieu_affectation = ?, status = ?, historique_saisie = ?, updated_at = ?\n      WHERE id_contrat = ? AND workspace_id = ? AND deleted_at IS NULL");
                        for (_e = 0, edits_1 = edits; _e < edits_1.length; _e++) {
                            edit = edits_1[_e];
                            update.run(edit.position, edit.assignment, edit.nextStatus, edit.audit, timestamp_1, edit.id, workspaceId);
                        }
                        rename_1 = db.prepare("UPDATE autocompletion SET label = ?, version = version + 1, updated_at = ?\n      WHERE id = ? AND workspace_id = ? AND type = ?");
                        references.forEach(function (patch, id) { return rename_1.run(patch.after, timestamp_1, id, workspaceId, patch.type); });
                        db.exec("COMMIT");
                    }
                    catch (error) {
                        db.exec("ROLLBACK");
                        throw error;
                    }
                    sendJson(res, 200, { contracts: targets.size, references: references.size });
                    return [2 /*return*/];
            }
        });
    });
}
function handleTagAssignments(req, res, db) {
    return __awaiter(this, void 0, void 0, function () {
        var _a, workspaceId, contractIds, tagId, action, rows, saved;
        return __generator(this, function (_b) {
            switch (_b.label) {
                case 0: return [4 /*yield*/, parseBody(req)];
                case 1:
                    _a = _b.sent(), workspaceId = _a.workspaceId, contractIds = _a.contractIds, tagId = _a.tagId, action = _a.action;
                    if (!asString(workspaceId) || !asString(tagId) || !Array.isArray(contractIds) ||
                        contractIds.some(function (id) { return !asString(id); }) || (action !== "add" && action !== "remove")) {
                        throw new HttpError(400, "Sélection de Post-it invalide.");
                    }
                    db.exec("BEGIN IMMEDIATE");
                    try {
                        rows = db.prepare("SELECT id_contrat FROM contrat\n      WHERE workspace_id = ? AND deleted_at IS NULL AND id_contrat IN (SELECT value FROM json_each(?))\n        AND EXISTS (SELECT 1 FROM tags WHERE id = ? AND workspace_id = contrat.workspace_id\n          AND (deleted_at IS NULL OR ? = 'remove'))")
                            .all(asString(workspaceId), JSON.stringify(contractIds), asString(tagId), action);
                        saved = rows.map(function (row) { return row.id_contrat; });
                        if (action === "add") {
                            db.prepare("INSERT OR IGNORE INTO contract_tags (contract_id, tag_id, created_at)\n        SELECT value, ?, ? FROM json_each(?)").run(asString(tagId), nowIso(), JSON.stringify(saved));
                        }
                        else {
                            db.prepare("DELETE FROM contract_tags WHERE tag_id = ? AND contract_id IN (SELECT value FROM json_each(?))")
                                .run(asString(tagId), JSON.stringify(saved));
                        }
                        db.exec("COMMIT");
                        sendJson(res, 200, saved);
                    }
                    catch (error) {
                        db.exec("ROLLBACK");
                        throw error;
                    }
                    return [2 /*return*/];
            }
        });
    });
}
function handleApiRequest(req, res) {
    return __awaiter(this, void 0, void 0, function () {
        var db, method, url, pathname, input, input, dump, timestamp, filename, rows, body, id, workspaceId, rows, body, workspaceId, name_2, color, existing, timestamp, id, row, body, workspaceId, contractId, tagId, contract, tag, body, workspaceId, contractId, tagId, workspaceId, rows, body, workspaceId, nifs, ninus, params_1, filters, placeholders, placeholders, rows, body, workspaceId, existingId, nif, ninu, hasPhone, phone, gender, firstName, lastName, address, timestamp, byNif, byNinu, byExistingId, target, previousNif, nifOwner, saved, body, id, workspaceId, workspaceId, nif, ninu, row, applicantByIdMatch, nif, row, workspaceId, rows, body, workspaceId, name_3, parentId, existing, timestamp, id, created, body, id, workspaceId, timestamp, dossierDeletion, unassigned, dossierByIdMatch, id, row, id, body, workspaceId, current, nextNameRaw, nextName, duplicate, timestamp, updated, body, payload_1, workspaceId, page, pageSize, items, included_1, excluded_1, creators_1, q_1, statuses_1, targetDossier_1, dossierIds_1, tagIds_1, total, start, paged, body, workspaceId, ids, idSet_1, items, body, workspaceId, nif, identification, durationMonths, salaryNumber, position, assignment, status_2, timestamp, requestedFiscalYear, _a, id, fiscalYearLabel, fiscalYear, operator, history_2, createdRow, body, workspaceId, contractIds, timestamp, dossierId, operator, statement, updatedCount, _i, contractIds_1, contractId, current, previousDossierId, history_3, result, body, workspaceId, contractIds, status_3, timestamp, operator, statement, updatedCount, _b, contractIds_2, contractId, current, previousStatus, history_4, result, body, workspaceId, contractIds, durationMonths, timestamp, operator, statement, updatedCount, _c, contractIds_3, contractId, current, previousDuration, history_5, changes, status_4, result, body, id, workspaceId, timestamp, current, history_6, operator, body, id, workspaceId, contract, duplicate, timestamp, history_7, body, id, workspaceId, result, contractByIdMatch, id, row, id, body, current, nextNif, linkedIdentification, nextStatus, nextDuration, nextSalaryNumber, nextTitle, nextAssignment, nextDossierId, previousIdentifiers, nextIdentifiers, previousAlerts, nextAlerts, nextComment, nextCreatedAt, timestamp, operator, history_8, changes_1, addChange, nextFiscalYear, action, updatedRow, body, workspaceId, contractIds, timestamp, id, actor, body, workspaceId, id, result, actor, body, workspaceId, entry, rows, previous, label, prefix, timestamp, version, order, contracts, update, _d, contracts_1, contract, history_9, keywords, searchParams, workspaceId, rows, result_1, body, workspaceId_1, data, now_1, insertAuto_2, searchParams, nifParam, rawNif, nifFormatted, msppUrl, formData, msppRes, html, injectedStyle, err_1;
        var _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q, _r, _s, _t, _u, _v, _w, _x, _y, _z, _0, _1, _2, _3, _4, _5, _6, _7, _8, _9, _10, _11, _12, _13, _14;
        return __generator(this, function (_15) {
            switch (_15.label) {
                case 0:
                    db = getDb();
                    method = ((_e = req.method) !== null && _e !== void 0 ? _e : "GET").toUpperCase();
                    url = new URL((_f = req.url) !== null && _f !== void 0 ? _f : "/", "http://localhost");
                    pathname = url.pathname;
                    if (method === "OPTIONS") {
                        sendJson(res, 200, { ok: true });
                        return [2 /*return*/];
                    }
                    if (pathname === "".concat(API_PREFIX, "/health") && method === "GET") {
                        sendJson(res, 200, { ok: true, provider: "sqlite", path: getDbFilePath() });
                        return [2 /*return*/];
                    }
                    if (!(pathname === "".concat(API_PREFIX, "/drafts"))) return [3 /*break*/, 2];
                    if (method === "GET") {
                        sendJson(res, 200, readDrafts(db));
                        return [2 /*return*/];
                    }
                    if (!(method === "POST")) return [3 /*break*/, 2];
                    return [4 /*yield*/, parseBody(req)];
                case 1:
                    input = _15.sent();
                    sendJson(res, 200, manageDrafts(db, input, operatorFromRequest(req).role));
                    return [2 /*return*/];
                case 2:
                    if (pathname === "".concat(API_PREFIX, "/restrictions")) {
                        return [2 /*return*/, handleRestrictions(req, res, db, url, method)];
                    }
                    if (pathname === "".concat(API_PREFIX, "/spelling") && method === "POST") {
                        return [2 /*return*/, handleSpellingCorrection(req, res, db)];
                    }
                    if (!(pathname === "".concat(API_PREFIX, "/ministers"))) return [3 /*break*/, 4];
                    if (method === "GET") {
                        sendJson(res, 200, readMinisters(db));
                        return [2 /*return*/];
                    }
                    if (!(method === "POST")) return [3 /*break*/, 4];
                    return [4 /*yield*/, parseBody(req)];
                case 3:
                    input = _15.sent();
                    sendJson(res, 200, manageMinisters(db, input, operatorFromRequest(req).role));
                    return [2 /*return*/];
                case 4:
                    if (pathname === "".concat(API_PREFIX, "/backup/sql") && method === "GET") {
                        dump = buildSqlBackupDump(db);
                        timestamp = new Date().toISOString().replace(/[:.]/g, "-");
                        filename = "contribution-backup-".concat(timestamp, ".sql");
                        res.statusCode = 200;
                        res.setHeader("Content-Type", "application/sql; charset=utf-8");
                        res.setHeader("Content-Disposition", "attachment; filename=\"".concat(filename, "\""));
                        res.setHeader("Cache-Control", "no-store");
                        res.end(dump);
                        return [2 /*return*/];
                    }
                    if (pathname === "".concat(API_PREFIX, "/workspaces") && method === "GET") {
                        rows = db
                            .prepare("\n        SELECT id, name, created_at, updated_at, deleted_at\n        FROM workspaces\n        WHERE deleted_at IS NULL\n        ORDER BY created_at ASC\n      ")
                            .all();
                        sendJson(res, 200, rows.map(function (row) { return ({
                            id: asString(row.id),
                            name: asString(row.name),
                            createdAt: asString(row.created_at),
                            updatedAt: asString(row.updated_at),
                            deletedAt: asNullableString(row.deleted_at)
                        }); }));
                        return [2 /*return*/];
                    }
                    if (pathname === "".concat(API_PREFIX, "/lot-magnets") && (method === "GET" || method === "POST")) {
                        return [2 /*return*/, handleLotMagnets(req, res, db, url, method)];
                    }
                    if (pathname === "".concat(API_PREFIX, "/lists") && method === "GET") {
                        sendJson(res, 200, readContractLists(db, (_g = url.searchParams.get("workspaceId")) !== null && _g !== void 0 ? _g : ""));
                        return [2 /*return*/];
                    }
                    if (!(pathname === "".concat(API_PREFIX, "/lists") && method === "POST")) return [3 /*break*/, 6];
                    return [4 /*yield*/, parseBody(req)];
                case 5:
                    body = _15.sent();
                    id = mutateContractList(db, asString(body.workspaceId), body, operatorFromRequest(req));
                    sendJson(res, 200, id);
                    return [2 /*return*/];
                case 6:
                    if (pathname === "".concat(API_PREFIX, "/tags") && method === "GET") {
                        workspaceId = ((_h = url.searchParams.get("workspaceId")) === null || _h === void 0 ? void 0 : _h.trim()) || "";
                        if (!workspaceId) {
                            throw new HttpError(400, "workspaceId est obligatoire.");
                        }
                        rows = db
                            .prepare("\n        SELECT *\n        FROM tags\n        WHERE workspace_id = :workspace_id\n          AND deleted_at IS NULL\n        ORDER BY name COLLATE NOCASE ASC\n      ")
                            .all({ workspace_id: workspaceId });
                        sendJson(res, 200, rows.map(mapTag));
                        return [2 /*return*/];
                    }
                    if (!(pathname === "".concat(API_PREFIX, "/tags") && method === "POST")) return [3 /*break*/, 8];
                    return [4 /*yield*/, parseBody(req)];
                case 7:
                    body = _15.sent();
                    workspaceId = asString(body.workspaceId);
                    name_2 = normalizeTagName(asString(body.name));
                    color = asString(body.color).trim() || tagColor(name_2);
                    if (!workspaceId || !name_2) {
                        throw new HttpError(400, "workspaceId et nom du Post-it sont obligatoires.");
                    }
                    existing = db
                        .prepare("\n        SELECT *\n        FROM tags\n        WHERE workspace_id = :workspace_id\n          AND name = :name COLLATE NOCASE\n          AND deleted_at IS NULL\n        LIMIT 1\n      ")
                        .get({ workspace_id: workspaceId, name: name_2 });
                    if (existing) {
                        sendJson(res, 200, mapTag(existing));
                        return [2 /*return*/];
                    }
                    timestamp = nowIso();
                    id = randomUUID();
                    db.prepare("\n      INSERT INTO tags (\n        id,\n        workspace_id,\n        name,\n        color,\n        created_at,\n        updated_at,\n        deleted_at,\n        created_by\n      ) VALUES (\n        :id,\n        :workspace_id,\n        :name,\n        :color,\n        :created_at,\n        :updated_at,\n        NULL,\n        :created_by\n      )\n    ").run({
                        id: id,
                        workspace_id: workspaceId,
                        name: name_2,
                        color: color,
                        created_at: timestamp,
                        updated_at: timestamp,
                        created_by: asNullableString(body.createdBy)
                    });
                    row = db.prepare("SELECT * FROM tags WHERE id = :id").get({ id: id });
                    sendJson(res, 200, mapTag(row));
                    return [2 /*return*/];
                case 8:
                    if (pathname === "".concat(API_PREFIX, "/tags/assignments") && method === "POST") {
                        return [2 /*return*/, handleTagAssignments(req, res, db)];
                    }
                    if (!(pathname === "".concat(API_PREFIX, "/tags/assign") && method === "POST")) return [3 /*break*/, 10];
                    return [4 /*yield*/, parseBody(req)];
                case 9:
                    body = _15.sent();
                    workspaceId = asString(body.workspaceId);
                    contractId = asString(body.contractId);
                    tagId = asString(body.tagId);
                    if (!workspaceId || !contractId || !tagId) {
                        throw new HttpError(400, "workspaceId, contractId et tagId sont obligatoires.");
                    }
                    contract = db
                        .prepare("\n        SELECT id_contrat\n        FROM contrat\n        WHERE id_contrat = :contract_id\n          AND workspace_id = :workspace_id\n          AND deleted_at IS NULL\n        LIMIT 1\n      ")
                        .get({ contract_id: contractId, workspace_id: workspaceId });
                    tag = db
                        .prepare("\n        SELECT id\n        FROM tags\n        WHERE id = :tag_id\n          AND workspace_id = :workspace_id\n          AND deleted_at IS NULL\n        LIMIT 1\n      ")
                        .get({ tag_id: tagId, workspace_id: workspaceId });
                    if (!contract || !tag) {
                        throw new HttpError(404, "Contrat ou Post-it introuvable.");
                    }
                    db.prepare("\n      INSERT OR IGNORE INTO contract_tags (contract_id, tag_id, created_at)\n      VALUES (:contract_id, :tag_id, :created_at)\n    ").run({
                        contract_id: contractId,
                        tag_id: tagId,
                        created_at: nowIso()
                    });
                    sendJson(res, 200, { ok: true });
                    return [2 /*return*/];
                case 10:
                    if (!(pathname === "".concat(API_PREFIX, "/tags/remove") && method === "POST")) return [3 /*break*/, 12];
                    return [4 /*yield*/, parseBody(req)];
                case 11:
                    body = _15.sent();
                    workspaceId = asString(body.workspaceId);
                    contractId = asString(body.contractId);
                    tagId = asString(body.tagId);
                    if (!workspaceId || !contractId || !tagId) {
                        throw new HttpError(400, "workspaceId, contractId et tagId sont obligatoires.");
                    }
                    db.prepare("\n      DELETE FROM contract_tags\n      WHERE contract_id = :contract_id\n        AND tag_id = :tag_id\n        AND EXISTS (\n          SELECT 1\n          FROM contrat c\n          WHERE c.id_contrat = contract_tags.contract_id\n            AND c.workspace_id = :workspace_id\n        )\n    ").run({
                        contract_id: contractId,
                        tag_id: tagId,
                        workspace_id: workspaceId
                    });
                    sendJson(res, 200, { ok: true });
                    return [2 /*return*/];
                case 12:
                    if (pathname === "".concat(API_PREFIX, "/applicants") && method === "GET") {
                        workspaceId = asString(url.searchParams.get("workspaceId"));
                        if (!workspaceId) {
                            throw new HttpError(400, "workspaceId est obligatoire.");
                        }
                        rows = db
                            .prepare("\n        SELECT *\n        FROM identification\n        WHERE workspace_id = :workspace_id\n          AND deleted_at IS NULL\n        ORDER BY created_at DESC\n      ")
                            .all({ workspace_id: workspaceId });
                        sendJson(res, 200, rows.map(mapApplicant));
                        return [2 /*return*/];
                    }
                    if (!(pathname === "".concat(API_PREFIX, "/applicants/find-many") && method === "POST")) return [3 /*break*/, 14];
                    return [4 /*yield*/, parseBody(req)];
                case 13:
                    body = _15.sent();
                    workspaceId = asString(body.workspaceId);
                    nifs = Array.isArray(body.nifs)
                        ? Array.from(new Set(body.nifs.map(asString).map(function (value) { return value.trim(); }).filter(Boolean)))
                        : [];
                    ninus = Array.isArray(body.ninus)
                        ? Array.from(new Set(body.ninus.map(asString).map(function (value) { return value.trim(); }).filter(Boolean)))
                        : [];
                    if (!workspaceId) {
                        throw new HttpError(400, "workspaceId est obligatoire.");
                    }
                    if (nifs.length === 0 && ninus.length === 0) {
                        sendJson(res, 200, []);
                        return [2 /*return*/];
                    }
                    params_1 = { workspace_id: workspaceId };
                    filters = [];
                    if (nifs.length > 0) {
                        placeholders = nifs.map(function (nif, index) {
                            var key = "nif_".concat(index);
                            params_1[key] = nif;
                            return ":".concat(key);
                        });
                        filters.push("nif IN (".concat(placeholders.join(", "), ")"));
                    }
                    if (ninus.length > 0) {
                        placeholders = ninus.map(function (ninu, index) {
                            var key = "ninu_".concat(index);
                            params_1[key] = ninu;
                            return ":".concat(key);
                        });
                        filters.push("ninu IN (".concat(placeholders.join(", "), ")"));
                    }
                    rows = db
                        .prepare("\n        SELECT *\n        FROM identification\n        WHERE workspace_id = :workspace_id\n          AND (".concat(filters.join(" OR "), ")\n      "))
                        .all(params_1);
                    sendJson(res, 200, rows.map(mapApplicant));
                    return [2 /*return*/];
                case 14:
                    if (!(pathname === "".concat(API_PREFIX, "/applicants/upsert") && method === "POST")) return [3 /*break*/, 16];
                    return [4 /*yield*/, parseBody(req)];
                case 15:
                    body = _15.sent();
                    workspaceId = asString(body.workspaceId) || "workspace_default";
                    existingId = asNullableString(body.id);
                    nif = asNullableString(body.nif);
                    ninu = asNullableString(body.ninu);
                    hasPhone = Object.prototype.hasOwnProperty.call(body, "phone");
                    phone = asNullableString(body.phone);
                    gender = asString(body.gender);
                    firstName = asString(body.firstName).trim();
                    lastName = asString(body.lastName).trim();
                    address = asString(body.address).trim();
                    if (!nif) {
                        throw new HttpError(400, "Le NIF est obligatoire pour la table identification.");
                    }
                    if (!gender || (gender !== "Homme" && gender !== "Femme")) {
                        throw new HttpError(400, "Le sexe est invalide.");
                    }
                    if (!firstName || !lastName || !address) {
                        throw new HttpError(400, "Nom, prénom et adresse sont obligatoires.");
                    }
                    timestamp = nowIso();
                    byNif = db
                        .prepare("\n        SELECT *\n        FROM identification\n        WHERE nif = :nif\n          AND deleted_at IS NULL\n        LIMIT 1\n      ")
                        .get({ nif: nif });
                    byNinu = ninu
                        ? ((_j = db
                            .prepare("\n            SELECT *\n            FROM identification\n            WHERE ninu = :ninu\n              AND deleted_at IS NULL\n            LIMIT 1\n          ")
                            .get({ ninu: ninu })) !== null && _j !== void 0 ? _j : undefined)
                        : undefined;
                    if (byNif && byNinu && asString(byNif.nif) !== asString(byNinu.nif)) {
                        throw new HttpError(400, "Conflit: ce NIF et ce NINU appartiennent à deux enregistrements différents.");
                    }
                    byExistingId = existingId
                        ? db
                            .prepare("\n            SELECT *\n            FROM identification\n            WHERE nif = :nif\n              AND deleted_at IS NULL\n            LIMIT 1\n          ")
                            .get({ nif: existingId })
                        : undefined;
                    target = (_k = byExistingId !== null && byExistingId !== void 0 ? byExistingId : byNif) !== null && _k !== void 0 ? _k : byNinu;
                    if (body.expectedUpdatedAt !== undefined && (!target || target.workspace_id !== workspaceId || (target.updated_at || target.created_at) !== body.expectedUpdatedAt))
                        throw new HttpError(409, "La fiche d’identification a changé.");
                    if (target) {
                        previousNif = asString(target.nif);
                        if (previousNif !== nif) {
                            nifOwner = db
                                .prepare("\n            SELECT nif\n            FROM identification\n            WHERE nif = :nif\n              AND deleted_at IS NULL\n            LIMIT 1\n          ")
                                .get({ nif: nif });
                            if (nifOwner && asString(nifOwner.nif) !== previousNif) {
                                throw new HttpError(400, "Ce NIF existe déjà.");
                            }
                        }
                        db.prepare("\n        UPDATE identification\n        SET nif = :new_nif,\n            nom = :nom,\n            prenom = :prenom,\n            sexe = :sexe,\n            ninu = :ninu,\n            telephone = :telephone,\n            adresse = :adresse,\n            workspace_id = :workspace_id,\n            updated_at = :updated_at,\n            deleted_at = NULL\n        WHERE nif = :old_nif\n      ").run({
                            new_nif: nif,
                            nom: lastName,
                            prenom: firstName,
                            sexe: gender,
                            ninu: ninu,
                            telephone: hasPhone ? phone : asNullableString(target.telephone),
                            adresse: address,
                            workspace_id: workspaceId,
                            updated_at: timestamp,
                            old_nif: previousNif
                        });
                    }
                    else {
                        db.prepare("\n        INSERT INTO identification (\n          nif,\n          nom,\n          prenom,\n          sexe,\n          ninu,\n          telephone,\n          adresse,\n          workspace_id,\n          created_at,\n          updated_at\n        ) VALUES (\n          :nif,\n          :nom,\n          :prenom,\n          :sexe,\n          :ninu,\n          :telephone,\n          :adresse,\n          :workspace_id,\n          :created_at,\n          :updated_at\n        )\n      ").run({
                            nif: nif,
                            nom: lastName,
                            prenom: firstName,
                            sexe: gender,
                            ninu: ninu,
                            telephone: phone,
                            adresse: address,
                            workspace_id: workspaceId,
                            created_at: timestamp,
                            updated_at: timestamp
                        });
                    }
                    saved = db
                        .prepare("SELECT * FROM identification WHERE nif = :nif LIMIT 1")
                        .get({ nif: nif });
                    sendJson(res, 200, mapApplicant(saved));
                    return [2 /*return*/];
                case 16:
                    if (!(pathname === "".concat(API_PREFIX, "/applicants/soft-delete") && method === "POST")) return [3 /*break*/, 18];
                    return [4 /*yield*/, parseBody(req)];
                case 17:
                    body = _15.sent();
                    id = asString(body.id);
                    workspaceId = asString(body.workspaceId);
                    if (!id || !workspaceId) {
                        throw new HttpError(400, "id et workspaceId sont obligatoires.");
                    }
                    db.prepare("\n      UPDATE identification\n      SET deleted_at = :deleted_at,\n          updated_at = :updated_at\n      WHERE nif = :nif\n        AND workspace_id = :workspace_id\n    ").run({
                        deleted_at: nowIso(),
                        updated_at: nowIso(),
                        nif: id,
                        workspace_id: workspaceId
                    });
                    sendJson(res, 200, { ok: true });
                    return [2 /*return*/];
                case 18:
                    if (pathname === "".concat(API_PREFIX, "/applicants/find") && method === "GET") {
                        workspaceId = asString(url.searchParams.get("workspaceId"));
                        nif = asNullableString(url.searchParams.get("nif"));
                        ninu = asNullableString(url.searchParams.get("ninu"));
                        if (!workspaceId) {
                            throw new HttpError(400, "workspaceId est obligatoire.");
                        }
                        if (!nif && !ninu) {
                            sendJson(res, 200, null);
                            return [2 /*return*/];
                        }
                        row = db
                            .prepare("\n        SELECT *\n        FROM identification\n        WHERE workspace_id = :workspace_id\n          AND deleted_at IS NULL\n          AND (\n            (:nif IS NOT NULL AND nif = :nif)\n            OR (:ninu IS NOT NULL AND ninu = :ninu)\n          )\n        LIMIT 1\n      ")
                            .get({ workspace_id: workspaceId, nif: nif, ninu: ninu });
                        sendJson(res, 200, row ? mapApplicant(row) : null);
                        return [2 /*return*/];
                    }
                    applicantByIdMatch = pathname.match(/^\/api\/local\/applicants\/([^/]+)$/);
                    if (applicantByIdMatch && method === "GET") {
                        nif = decodeURIComponent(applicantByIdMatch[1]);
                        row = db
                            .prepare("\n        SELECT *\n        FROM identification\n        WHERE nif = :nif\n          AND deleted_at IS NULL\n        LIMIT 1\n      ")
                            .get({ nif: nif });
                        sendJson(res, 200, row ? mapApplicant(row) : null);
                        return [2 /*return*/];
                    }
                    if (pathname === "".concat(API_PREFIX, "/dossiers/roadmaps/pages") || pathname === "".concat(API_PREFIX, "/contracts/roadmaps/pages")) {
                        return [2 /*return*/, handleRoadmapPages(req, res, db, url, method)];
                    }
                    if (pathname === "".concat(API_PREFIX, "/dossiers") && method === "GET") {
                        workspaceId = asString(url.searchParams.get("workspaceId"));
                        if (!workspaceId) {
                            throw new HttpError(400, "workspaceId est obligatoire.");
                        }
                        rows = db
                            .prepare("\n        SELECT *\n        FROM dossiers\n        WHERE workspace_id = :workspace_id\n          AND deleted_at IS NULL\n        ORDER BY created_at DESC\n      ")
                            .all({ workspace_id: workspaceId });
                        sendJson(res, 200, rows.map(mapDossier));
                        return [2 /*return*/];
                    }
                    if (!(pathname === "".concat(API_PREFIX, "/dossiers") && method === "POST")) return [3 /*break*/, 20];
                    return [4 /*yield*/, parseBody(req)];
                case 19:
                    body = _15.sent();
                    workspaceId = asString(body.workspaceId) || "workspace_default";
                    name_3 = asString(body.name).trim();
                    if (!name_3) {
                        throw new HttpError(400, "Le nom du dossier est obligatoire.");
                    }
                    parentId = asNullableString(body.parentId);
                    if (body.parentId != null && (!parentId || !db.prepare("SELECT 1 FROM dossiers WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL").get(parentId, workspaceId))) {
                        throw new HttpError(400, "Dossier parent introuvable.");
                    }
                    existing = db
                        .prepare("\n        SELECT *\n        FROM dossiers\n        WHERE workspace_id = :workspace_id\n          AND deleted_at IS NULL\n          AND lower(name) = lower(:name)\n        LIMIT 1\n      ")
                        .get({ workspace_id: workspaceId, name: name_3 });
                    if (existing) {
                        if (asNullableString(existing.parent_id) !== parentId) {
                            throw new HttpError(409, "Un dossier avec ce nom existe déjà dans cet espace.");
                        }
                        sendJson(res, 200, mapDossier(existing));
                        return [2 /*return*/];
                    }
                    timestamp = nowIso();
                    id = asString(body.id) || randomUUID();
                    db.prepare("\n      INSERT INTO dossiers (\n        id,\n        workspace_id,\n        parent_id,\n        color,\n        id_contrat,\n        name,\n        status,\n        is_ephemeral,\n        priority,\n        contract_target_count,\n        comment,\n        deadline_date,\n        focal_point,\n        roadmap_sheet_number,\n        default_duration_months,\n        created_at,\n        updated_at,\n        created_by\n      ) VALUES (\n        :id,\n        :workspace_id,\n        :parent_id,\n        :color,\n        NULL,\n        :name,\n        :status,\n        :is_ephemeral,\n        :priority,\n        :contract_target_count,\n        :comment,\n        :deadline_date,\n        :focal_point,\n        :roadmap_sheet_number,\n        :default_duration_months,\n        :created_at,\n        :updated_at,\n        :created_by\n      )\n    ").run({
                        id: id,
                        workspace_id: workspaceId,
                        parent_id: parentId,
                        color: dossierColor(body.color),
                        name: name_3,
                        status: asString(body.status) === "classified" ? "classified" : "active",
                        is_ephemeral: body.isEphemeral ? 1 : 0,
                        priority: asString(body.priority) === "urgence" ? "urgence" : "normal",
                        contract_target_count: Math.max(0, asInteger(body.contractTargetCount, 0)),
                        comment: asNullableString(body.comment),
                        deadline_date: asNullableString(body.deadlineDate),
                        focal_point: asNullableString(body.focalPoint),
                        roadmap_sheet_number: asNullableString(body.roadmapSheetNumber),
                        default_duration_months: body.defaultDurationMonths === null || body.defaultDurationMonths === undefined
                            ? null
                            : Math.max(1, asInteger(body.defaultDurationMonths, 0)) || null,
                        created_at: timestamp,
                        updated_at: timestamp,
                        created_by: asNullableString(body.createdBy)
                    });
                    created = db
                        .prepare("SELECT * FROM dossiers WHERE id = :id LIMIT 1")
                        .get({ id: id });
                    sendJson(res, 200, mapDossier(created));
                    return [2 /*return*/];
                case 20:
                    if (!(pathname === "".concat(API_PREFIX, "/dossiers/delete") && method === "POST")) return [3 /*break*/, 22];
                    return [4 /*yield*/, parseBody(req)];
                case 21:
                    body = _15.sent();
                    id = asString(body.id);
                    workspaceId = asString(body.workspaceId);
                    if (!id || !workspaceId) {
                        throw new HttpError(400, "id et workspaceId sont obligatoires.");
                    }
                    if (db.prepare("SELECT 1 FROM dossiers WHERE parent_id = ? AND workspace_id = ? AND deleted_at IS NULL")
                        .get(id, workspaceId)) {
                        throw new HttpError(409, "Ce dossier contient des sous-dossiers.");
                    }
                    timestamp = nowIso();
                    dossierDeletion = db
                        .prepare("\n        UPDATE dossiers\n        SET deleted_at = :timestamp,\n            updated_at = :timestamp\n        WHERE id = :id\n          AND workspace_id = :workspace_id\n          AND deleted_at IS NULL\n      ")
                        .run({
                        timestamp: timestamp,
                        id: id,
                        workspace_id: workspaceId
                    });
                    if (((_l = dossierDeletion.changes) !== null && _l !== void 0 ? _l : 0) === 0) {
                        sendJson(res, 200, 0);
                        return [2 /*return*/];
                    }
                    unassigned = db
                        .prepare("\n        UPDATE contrat\n        SET dossier_id = NULL,\n            historique_saisie = CASE WHEN ".concat(needsInitialEditTime, "\n              THEN json_insert(historique_saisie, '$.initialModifiedAt', updated_at) ELSE historique_saisie END,\n            updated_at = :timestamp\n        WHERE workspace_id = :workspace_id\n          AND deleted_at IS NULL\n          AND dossier_id = :dossier_id\n      "))
                        .run({
                        timestamp: timestamp,
                        workspace_id: workspaceId,
                        dossier_id: id
                    });
                    sendJson(res, 200, (_m = unassigned.changes) !== null && _m !== void 0 ? _m : 0);
                    return [2 /*return*/];
                case 22:
                    dossierByIdMatch = pathname.match(/^\/api\/local\/dossiers\/([^/]+)$/);
                    if (dossierByIdMatch && method === "GET") {
                        id = decodeURIComponent(dossierByIdMatch[1]);
                        row = db
                            .prepare("\n        SELECT *\n        FROM dossiers\n        WHERE id = :id\n          AND deleted_at IS NULL\n        LIMIT 1\n      ")
                            .get({ id: id });
                        sendJson(res, 200, row ? mapDossier(row) : null);
                        return [2 /*return*/];
                    }
                    if (!(dossierByIdMatch && method === "PATCH")) return [3 /*break*/, 24];
                    id = decodeURIComponent(dossierByIdMatch[1]);
                    return [4 /*yield*/, parseBody(req)];
                case 23:
                    body = _15.sent();
                    workspaceId = asString(body.workspaceId);
                    current = db
                        .prepare("\n        SELECT *\n        FROM dossiers\n        WHERE id = :id\n          AND workspace_id = :workspace_id\n          AND deleted_at IS NULL\n        LIMIT 1\n      ")
                        .get({ id: id, workspace_id: workspaceId });
                    if (!current) {
                        throw new HttpError(404, "Dossier introuvable.");
                    }
                    if (body.parentId !== undefined && body.parentId !== current.parent_id) {
                        throw new HttpError(400, "Le dossier parent ne peut pas être modifié.");
                    }
                    nextNameRaw = asNullableString(body.name);
                    nextName = nextNameRaw !== null && nextNameRaw !== void 0 ? nextNameRaw : asString(current.name);
                    if (!nextName) {
                        throw new HttpError(400, "Le nom du dossier est obligatoire.");
                    }
                    duplicate = db
                        .prepare("\n        SELECT id\n        FROM dossiers\n        WHERE workspace_id = :workspace_id\n          AND id <> :id\n          AND deleted_at IS NULL\n          AND lower(name) = lower(:name)\n        LIMIT 1\n      ")
                        .get({
                        workspace_id: workspaceId,
                        id: id,
                        name: nextName
                    });
                    if (duplicate) {
                        throw new HttpError(400, "Un dossier avec ce nom existe déjà.");
                    }
                    timestamp = nowIso();
                    db.prepare("\n      UPDATE dossiers\n      SET name = :name,\n          color = :color,\n          status = :status,\n          is_ephemeral = :is_ephemeral,\n          priority = :priority,\n          contract_target_count = :contract_target_count,\n          comment = :comment,\n          deadline_date = :deadline_date,\n          focal_point = :focal_point,\n          roadmap_sheet_number = :roadmap_sheet_number,\n          default_duration_months = :default_duration_months,\n          updated_at = :updated_at\n      WHERE id = :id\n    ").run({
                        id: id,
                        name: nextName,
                        color: body.color === undefined ? asNullableString(current.color) : dossierColor(body.color),
                        status: body.status !== undefined
                            ? asString(body.status) === "classified"
                                ? "classified"
                                : "active"
                            : asString(current.status) === "classified"
                                ? "classified"
                                : "active",
                        is_ephemeral: body.isEphemeral !== undefined
                            ? (body.isEphemeral ? 1 : 0)
                            : Number(current.is_ephemeral) === 1
                                ? 1
                                : 0,
                        priority: body.priority !== undefined
                            ? asString(body.priority) === "urgence"
                                ? "urgence"
                                : "normal"
                            : asString(current.priority) === "urgence"
                                ? "urgence"
                                : "normal",
                        contract_target_count: body.contractTargetCount !== undefined
                            ? Math.max(0, asInteger(body.contractTargetCount, 0))
                            : Math.max(0, asInteger(current.contract_target_count, 0)),
                        comment: body.comment !== undefined
                            ? asNullableString(body.comment)
                            : asNullableString(current.comment),
                        deadline_date: body.deadlineDate !== undefined
                            ? asNullableString(body.deadlineDate)
                            : asNullableString(current.deadline_date),
                        focal_point: body.focalPoint !== undefined
                            ? asNullableString(body.focalPoint)
                            : asNullableString(current.focal_point),
                        roadmap_sheet_number: body.roadmapSheetNumber !== undefined
                            ? asNullableString(body.roadmapSheetNumber)
                            : asNullableString(current.roadmap_sheet_number),
                        default_duration_months: body.defaultDurationMonths !== undefined
                            ? body.defaultDurationMonths === null
                                ? null
                                : Math.max(1, asInteger(body.defaultDurationMonths, 0)) || null
                            : asInteger(current.default_duration_months, 0) || null,
                        updated_at: timestamp
                    });
                    updated = db
                        .prepare("SELECT * FROM dossiers WHERE id = :id LIMIT 1")
                        .get({ id: id });
                    sendJson(res, 200, mapDossier(updated));
                    return [2 /*return*/];
                case 24:
                    if (!(pathname === "".concat(API_PREFIX, "/contracts/list") && method === "POST")) return [3 /*break*/, 26];
                    return [4 /*yield*/, parseBody(req)];
                case 25:
                    body = _15.sent();
                    payload_1 = body;
                    workspaceId = asString(payload_1.workspaceId);
                    if (!workspaceId) {
                        throw new HttpError(400, "workspaceId est obligatoire.");
                    }
                    page = Math.max(1, asInteger(payload_1.page, 1));
                    pageSize = Math.max(1, asInteger(payload_1.pageSize, 10));
                    items = buildContractRows(workspaceId, payload_1.deletionState === "deleted" ? "deleted" : "active").map(mapContract);
                    if (payload_1.includeIds) {
                        included_1 = new Set(payload_1.includeIds);
                        items = items.filter(function (item) { return included_1.has(item.id); });
                    }
                    if ((_o = payload_1.excludeIds) === null || _o === void 0 ? void 0 : _o.length) {
                        excluded_1 = new Set(payload_1.excludeIds);
                        items = items.filter(function (item) { return !excluded_1.has(item.id); });
                    }
                    if (payload_1.onlyMine && payload_1.userId) {
                        items = items.filter(function (item) { return item.createdBy === payload_1.userId; });
                    }
                    if ((_p = payload_1.createdByIds) === null || _p === void 0 ? void 0 : _p.length) {
                        creators_1 = new Set(payload_1.createdByIds);
                        items = items.filter(function (item) { return Boolean(item.createdBy && creators_1.has(item.createdBy)); });
                    }
                    if ((_q = payload_1.query) === null || _q === void 0 ? void 0 : _q.trim()) {
                        q_1 = payload_1.query.trim();
                        items = items.filter(function (item) { return contractMatchesQuery(item, q_1); });
                    }
                    if (payload_1.status && payload_1.status.length) {
                        statuses_1 = new Set(Array.isArray(payload_1.status) ? payload_1.status : [payload_1.status]);
                        items = items.filter(function (item) { return statuses_1.has(item.status); });
                    }
                    if (payload_1.dossierId !== undefined) {
                        targetDossier_1 = (_r = payload_1.dossierId) !== null && _r !== void 0 ? _r : null;
                        items = items.filter(function (item) { var _a; return ((_a = item.dossierId) !== null && _a !== void 0 ? _a : null) === targetDossier_1; });
                    }
                    if (payload_1.dossierIds === "any") {
                        items = items.filter(function (item) { return item.dossierId != null; });
                    }
                    else if (payload_1.dossierIds) {
                        dossierIds_1 = new Set(payload_1.dossierIds);
                        items = items.filter(function (item) { return item.dossierId != null && dossierIds_1.has(item.dossierId); });
                    }
                    tagIds_1 = new Set(payload_1.tagId ? [payload_1.tagId] : payload_1.tagIds);
                    if (tagIds_1.size) {
                        items = items.filter(function (item) { return item.tags.some(function (tag) { return tagIds_1.has(tag.id); }); });
                    }
                    if (payload_1.assignments && payload_1.assignments.length > 0) {
                        items = items.filter(function (item) { return payload_1.assignments.includes(item.assignment); });
                    }
                    if (payload_1.positions && payload_1.positions.length > 0) {
                        items = items.filter(function (item) { return payload_1.positions.includes(item.position); });
                    }
                    if ((_s = payload_1.durations) === null || _s === void 0 ? void 0 : _s.length) {
                        items = items.filter(function (item) { return payload_1.durations.includes(item.durationMonths); });
                    }
                    if (payload_1.fiscalYear) {
                        items = items.filter(function (contract) {
                            var _a, _b, _c;
                            var createdAt = (_a = toValidDate(contract.createdAt)) !== null && _a !== void 0 ? _a : new Date();
                            var startYear = createdAt.getMonth() >= 9 ? createdAt.getFullYear() : createdAt.getFullYear() - 1;
                            var match = /^(\d{4})-(\d{4})$/.exec((_c = (_b = contract.annee_fiscale) === null || _b === void 0 ? void 0 : _b.trim()) !== null && _c !== void 0 ? _c : "");
                            var year = match && Number(match[2]) === Number(match[1]) + 1
                                ? contract.annee_fiscale.trim() : "".concat(startYear, "-").concat(startYear + 1);
                            return year === payload_1.fiscalYear;
                        });
                    }
                    if (payload_1.dateFilterMode && payload_1.dateFilterMode !== "all") {
                        items = items.filter(function (contract) {
                            return matchesContractDateFilter({
                                createdAt: contract.createdAt,
                                updatedAt: contract.updatedAt,
                                durationMonths: contract.durationMonths,
                                annee_fiscale: contract.annee_fiscale
                            }, payload_1.dateFilterMode, {
                                dayDateInput: payload_1.dateFilterDate,
                                rangeStartInput: payload_1.dateFilterStart,
                                rangeEndInput: payload_1.dateFilterEnd
                            });
                        });
                    }
                    total = items.length;
                    items = sortContracts(items, payload_1.sort);
                    start = (_t = payload_1.offset) !== null && _t !== void 0 ? _t : (page - 1) * pageSize;
                    paged = payload_1.all ? items : items.slice(start, start + pageSize);
                    sendJson(res, 200, {
                        items: paged,
                        total: total,
                        page: page,
                        pageSize: pageSize
                    });
                    return [2 /*return*/];
                case 26:
                    if (!(pathname === "".concat(API_PREFIX, "/contracts/by-ids") && method === "POST")) return [3 /*break*/, 28];
                    return [4 /*yield*/, parseBody(req)];
                case 27:
                    body = _15.sent();
                    workspaceId = asString(body.workspaceId);
                    ids = Array.isArray(body.ids) ? body.ids.map(function (item) { return asString(item); }).filter(Boolean) : [];
                    if (!workspaceId) {
                        throw new HttpError(400, "workspaceId est obligatoire.");
                    }
                    if (ids.length === 0) {
                        sendJson(res, 200, []);
                        return [2 /*return*/];
                    }
                    idSet_1 = new Set(ids);
                    items = buildContractRows(workspaceId)
                        .map(mapContract)
                        .filter(function (item) { return idSet_1.has(item.id); });
                    sendJson(res, 200, items);
                    return [2 /*return*/];
                case 28:
                    if (!(pathname === "".concat(API_PREFIX, "/contracts") && method === "POST")) return [3 /*break*/, 30];
                    return [4 /*yield*/, parseBody(req)];
                case 29:
                    body = _15.sent();
                    workspaceId = asString(body.workspaceId) || "workspace_default";
                    nif = asNullableString(body.nif);
                    if (!nif) {
                        throw new HttpError(400, "Le NIF est obligatoire pour créer un contrat.");
                    }
                    identification = db
                        .prepare("\n        SELECT *\n        FROM identification\n        WHERE nif = :nif\n          AND deleted_at IS NULL\n        LIMIT 1\n      ")
                        .get({ nif: nif });
                    if (!identification) {
                        throw new HttpError(400, "Aucune fiche identification trouvée pour ce NIF.");
                    }
                    durationMonths = readContractDuration(body.durationMonths === undefined ? 12 : body.durationMonths);
                    salaryNumber = asNumber(body.salaryNumber, 0);
                    position = asString(body.position).trim();
                    assignment = asString(body.assignment).trim();
                    status_2 = asString(body.status).trim() || "saisie";
                    if (!position || !assignment) {
                        throw new HttpError(400, "Titre et lieu d'affectation sont obligatoires.");
                    }
                    if (!ALLOWED_STATUSES.has(status_2)) {
                        throw new HttpError(400, "Statut de contrat invalide.");
                    }
                    timestamp = nowIso();
                    requestedFiscalYear = asString(body.annee_fiscale).trim();
                    _a = buildContractId(db, new Date(), requestedFiscalYear), id = _a.id, fiscalYearLabel = _a.fiscalYearLabel;
                    fiscalYear = fiscalYearLabel;
                    operator = operatorFromRequest(req);
                    history_2 = {
                        version: 2,
                        createdAt: timestamp,
                        createdBy: operator,
                        entries: []
                    };
                    db.prepare("\n      INSERT INTO contrat (\n        id_contrat,\n        ministre_id,\n        draft_id,\n        nif,\n        duree_contrat,\n        annee_fiscale,\n        salaire_en_chiffre,\n        titre,\n        lieu_affectation,\n        historique_saisie,\n        identifier_alerts,\n        document_alerts,\n        commentaire,\n        created_by,\n        workspace_id,\n        dossier_id,\n        status,\n        created_at,\n        updated_at,\n        deleted_at\n      ) VALUES (\n        :id_contrat,\n        :ministre_id,\n        :draft_id,\n        :nif,\n        :duree_contrat,\n        :annee_fiscale,\n        :salaire_en_chiffre,\n        :titre,\n        :lieu_affectation,\n        :historique_saisie,\n        :identifier_alerts,\n        :document_alerts,\n        :commentaire,\n        :created_by,\n        :workspace_id,\n        :dossier_id,\n        :status,\n        :created_at,\n        :updated_at,\n        NULL\n      )\n    ").run({
                        id_contrat: id,
                        ministre_id: selectContractMinister(db, asNullableString(body.ministerId)),
                        draft_id: selectContractDraft(db, asNullableString(body.draftId)),
                        nif: nif,
                        duree_contrat: durationMonths,
                        annee_fiscale: fiscalYear,
                        salaire_en_chiffre: salaryNumber,
                        titre: position,
                        lieu_affectation: assignment,
                        historique_saisie: JSON.stringify(history_2),
                        identifier_alerts: JSON.stringify(readIdentifierAlerts((_u = body.identifierAlerts) !== null && _u !== void 0 ? _u : [])),
                        document_alerts: JSON.stringify(readDocumentAlerts((_v = body.documentAlerts) !== null && _v !== void 0 ? _v : [])),
                        commentaire: asNullableString(body.commentaire),
                        created_by: (_x = (_w = asNullableString(body.createdBy)) !== null && _w !== void 0 ? _w : operator.id) !== null && _x !== void 0 ? _x : null,
                        workspace_id: workspaceId,
                        dossier_id: asNullableString(body.dossierId),
                        status: status_2,
                        created_at: timestamp,
                        updated_at: timestamp
                    });
                    createdRow = db
                        .prepare("\n        SELECT\n          c.id_contrat, c.ministre_id, c.draft_id,\n          c.workspace_id,\n          c.dossier_id,\n          c.nif,\n          c.status,\n          c.duree_contrat,\n          c.salaire_en_chiffre,\n          c.titre,\n          c.lieu_affectation,\n          c.annee_fiscale,\n          c.created_at,\n          c.updated_at,\n          c.deleted_at,\n          c.historique_saisie,\n          c.identifier_alerts,\n          c.document_alerts,\n          c.commentaire,\n          c.created_by,\n          i.nom,\n          i.prenom,\n          i.sexe,\n          i.ninu,\n          i.adresse\n        FROM contrat c\n        INNER JOIN identification i ON i.nif = c.nif\n        WHERE c.id_contrat = :id\n        LIMIT 1\n      ")
                        .get({ id: id });
                    sendJson(res, 200, mapContract(createdRow));
                    return [2 /*return*/];
                case 30:
                    if (!(pathname === "".concat(API_PREFIX, "/contracts/assign-dossier") && method === "POST")) return [3 /*break*/, 32];
                    return [4 /*yield*/, parseBody(req)];
                case 31:
                    body = _15.sent();
                    workspaceId = asString(body.workspaceId);
                    contractIds = Array.isArray(body.contractIds)
                        ? body.contractIds.map(function (item) { return asString(item); }).filter(Boolean)
                        : [];
                    if (!workspaceId) {
                        throw new HttpError(400, "workspaceId est obligatoire.");
                    }
                    if (contractIds.length === 0) {
                        sendJson(res, 200, 0);
                        return [2 /*return*/];
                    }
                    timestamp = nowIso();
                    dossierId = asNullableString(body.dossierId);
                    operator = operatorFromRequest(req);
                    statement = db.prepare("\n      UPDATE contrat\n      SET dossier_id = :dossier_id,\n          historique_saisie = :historique_saisie,\n          updated_at = :updated_at\n      WHERE id_contrat = :id_contrat\n        AND workspace_id = :workspace_id\n        AND deleted_at IS NULL\n    ");
                    updatedCount = 0;
                    for (_i = 0, contractIds_1 = contractIds; _i < contractIds_1.length; _i++) {
                        contractId = contractIds_1[_i];
                        current = db.prepare("\n        SELECT dossier_id, historique_saisie, updated_at\n        FROM contrat\n        WHERE id_contrat = :id_contrat\n          AND workspace_id = :workspace_id\n          AND deleted_at IS NULL\n      ").get({
                            id_contrat: contractId,
                            workspace_id: workspaceId
                        });
                        if (!current)
                            continue;
                        previousDossierId = asNullableString(current.dossier_id);
                        if (previousDossierId === dossierId)
                            continue;
                        history_3 = parseHistory(asNullableString(current.historique_saisie));
                        appendHistoryEntry(history_3, operator, "dossier", [{
                                field: "dossierId",
                                previousValue: previousDossierId,
                                newValue: dossierId
                            }], timestamp, asString(current.updated_at));
                        result = statement.run({
                            dossier_id: dossierId,
                            historique_saisie: JSON.stringify(history_3),
                            updated_at: timestamp,
                            id_contrat: contractId,
                            workspace_id: workspaceId
                        });
                        updatedCount += Number((_y = result.changes) !== null && _y !== void 0 ? _y : 0);
                    }
                    sendJson(res, 200, updatedCount);
                    return [2 /*return*/];
                case 32:
                    if (!(pathname === "".concat(API_PREFIX, "/contracts/update-status") && method === "POST")) return [3 /*break*/, 34];
                    return [4 /*yield*/, parseBody(req)];
                case 33:
                    body = _15.sent();
                    workspaceId = asString(body.workspaceId);
                    contractIds = Array.isArray(body.contractIds)
                        ? body.contractIds.map(function (item) { return asString(item); }).filter(Boolean)
                        : [];
                    status_3 = asString(body.status);
                    if (!workspaceId) {
                        throw new HttpError(400, "workspaceId est obligatoire.");
                    }
                    if (contractIds.length === 0) {
                        sendJson(res, 200, 0);
                        return [2 /*return*/];
                    }
                    if (!ALLOWED_STATUSES.has(status_3)) {
                        throw new HttpError(400, "Statut invalide.");
                    }
                    timestamp = nowIso();
                    operator = operatorFromRequest(req);
                    statement = db.prepare("\n      UPDATE contrat\n      SET status = :status,\n          historique_saisie = :historique_saisie,\n          updated_at = :updated_at\n      WHERE id_contrat = :id_contrat\n        AND workspace_id = :workspace_id\n        AND deleted_at IS NULL\n    ");
                    updatedCount = 0;
                    for (_b = 0, contractIds_2 = contractIds; _b < contractIds_2.length; _b++) {
                        contractId = contractIds_2[_b];
                        current = db.prepare("\n        SELECT status, historique_saisie, updated_at\n        FROM contrat\n        WHERE id_contrat = :id_contrat\n          AND workspace_id = :workspace_id\n          AND deleted_at IS NULL\n      ").get({
                            id_contrat: contractId,
                            workspace_id: workspaceId
                        });
                        if (!current)
                            continue;
                        previousStatus = asString(current.status);
                        if (previousStatus === status_3)
                            continue;
                        history_4 = parseHistory(asNullableString(current.historique_saisie));
                        appendHistoryEntry(history_4, operator, "status", [{
                                field: "status",
                                previousValue: previousStatus,
                                newValue: status_3
                            }], timestamp, asString(current.updated_at));
                        result = statement.run({
                            status: status_3,
                            historique_saisie: JSON.stringify(history_4),
                            updated_at: timestamp,
                            id_contrat: contractId,
                            workspace_id: workspaceId
                        });
                        updatedCount += Number((_z = result.changes) !== null && _z !== void 0 ? _z : 0);
                    }
                    sendJson(res, 200, updatedCount);
                    return [2 /*return*/];
                case 34:
                    if (!(pathname === "".concat(API_PREFIX, "/contracts/update-duration") && method === "POST")) return [3 /*break*/, 36];
                    return [4 /*yield*/, parseBody(req)];
                case 35:
                    body = _15.sent();
                    workspaceId = asString(body.workspaceId);
                    contractIds = Array.isArray(body.contractIds)
                        ? body.contractIds.map(function (item) { return asString(item); }).filter(Boolean)
                        : [];
                    durationMonths = readContractDuration(body.durationMonths === undefined ? 12 : body.durationMonths);
                    if (!workspaceId) {
                        throw new HttpError(400, "workspaceId est obligatoire.");
                    }
                    if (contractIds.length === 0) {
                        sendJson(res, 200, 0);
                        return [2 /*return*/];
                    }
                    timestamp = nowIso();
                    operator = operatorFromRequest(req);
                    statement = db.prepare("\n      UPDATE contrat\n      SET duree_contrat = :duree_contrat,\n          status = :status,\n          historique_saisie = :historique_saisie,\n          updated_at = :updated_at\n      WHERE id_contrat = :id_contrat\n        AND workspace_id = :workspace_id\n        AND deleted_at IS NULL\n    ");
                    updatedCount = 0;
                    for (_c = 0, contractIds_3 = contractIds; _c < contractIds_3.length; _c++) {
                        contractId = contractIds_3[_c];
                        current = db.prepare("\n        SELECT duree_contrat, status, historique_saisie\n        FROM contrat\n        WHERE id_contrat = :id_contrat\n          AND workspace_id = :workspace_id\n          AND deleted_at IS NULL\n      ").get({
                            id_contrat: contractId,
                            workspace_id: workspaceId
                        });
                        if (!current)
                            continue;
                        previousDuration = asInteger(current.duree_contrat, 12);
                        if (previousDuration === durationMonths)
                            continue;
                        history_5 = parseHistory(asNullableString(current.historique_saisie));
                        changes = [{
                                field: "durationMonths",
                                previousValue: previousDuration,
                                newValue: durationMonths
                            }];
                        status_4 = current.status === "imprime" ? "correction" : asString(current.status);
                        if (status_4 !== current.status)
                            changes.push({ field: "status", previousValue: "imprime", newValue: status_4 });
                        appendHistoryEntry(history_5, operator, "duration", changes, timestamp);
                        result = statement.run({
                            duree_contrat: durationMonths,
                            status: status_4,
                            historique_saisie: JSON.stringify(history_5),
                            updated_at: timestamp,
                            id_contrat: contractId,
                            workspace_id: workspaceId
                        });
                        updatedCount += Number((_0 = result.changes) !== null && _0 !== void 0 ? _0 : 0);
                    }
                    sendJson(res, 200, updatedCount);
                    return [2 /*return*/];
                case 36:
                    if (!(pathname === "".concat(API_PREFIX, "/contracts/soft-delete") && method === "POST")) return [3 /*break*/, 38];
                    return [4 /*yield*/, parseBody(req)];
                case 37:
                    body = _15.sent();
                    id = asString(body.id);
                    workspaceId = asString(body.workspaceId);
                    if (!id || !workspaceId) {
                        throw new HttpError(400, "id et workspaceId sont obligatoires.");
                    }
                    timestamp = nowIso();
                    current = db.prepare("\n      SELECT historique_saisie, updated_at, created_at\n      FROM contrat\n      WHERE id_contrat = :id_contrat\n        AND workspace_id = :workspace_id\n        AND deleted_at IS NULL\n    ").get({
                        id_contrat: id,
                        workspace_id: workspaceId
                    });
                    if (body.expectedUpdatedAt !== undefined && (!current || (current.updated_at || current.created_at) !== body.expectedUpdatedAt))
                        throw new HttpError(409, "Le contrat a changé.");
                    history_6 = parseHistory(asNullableString(current === null || current === void 0 ? void 0 : current.historique_saisie));
                    appendHistoryEntry(history_6, operatorFromRequest(req), "deletion", [], timestamp);
                    db.prepare("\n      UPDATE contrat\n      SET deleted_at = :deleted_at,\n          historique_saisie = :historique_saisie,\n          updated_at = :updated_at\n      WHERE id_contrat = :id_contrat\n        AND workspace_id = :workspace_id\n        AND deleted_at IS NULL\n    ").run({
                        deleted_at: timestamp,
                        historique_saisie: JSON.stringify(history_6),
                        updated_at: timestamp,
                        id_contrat: id,
                        workspace_id: workspaceId
                    });
                    sendJson(res, 200, { ok: true });
                    return [2 /*return*/];
                case 38:
                    if (!(pathname === "".concat(API_PREFIX, "/contracts/restore") && method === "POST")) return [3 /*break*/, 40];
                    operator = operatorFromRequest(req);
                    if (operator.role !== "admin")
                        throw new HttpError(403, "Restauration réservée aux administrateurs.");
                    return [4 /*yield*/, parseBody(req)];
                case 39:
                    body = _15.sent();
                    id = asString(body.id);
                    workspaceId = asString(body.workspaceId);
                    if (!id || !workspaceId)
                        throw new HttpError(400, "id et workspaceId sont obligatoires.");
                    db.exec("BEGIN IMMEDIATE");
                    try {
                        contract = db.prepare("\n        SELECT nif, annee_fiscale, deleted_at, historique_saisie FROM contrat\n        WHERE id_contrat = ? AND workspace_id = ? AND deleted_at IS NOT NULL\n      ").get(id, workspaceId);
                        if (!contract)
                            throw new HttpError(409, "Ce contrat n’est plus dans la corbeille. Actualisez la page.");
                        duplicate = db.prepare("\n        SELECT id_contrat FROM contrat WHERE workspace_id = ? AND nif = ? AND annee_fiscale = ? AND deleted_at IS NULL\n      ").get(workspaceId, contract.nif, contract.annee_fiscale);
                        if (duplicate)
                            throw new HttpError(409, "Le contrat ".concat(duplicate.id_contrat, " est d\u00E9j\u00E0 actif pour ce NIF et cette ann\u00E9e fiscale."));
                        timestamp = nowIso();
                        history_7 = parseHistory(asNullableString(contract.historique_saisie));
                        appendHistoryEntry(history_7, operator, "restoration", [{
                                field: "deletedAt", previousValue: asString(contract.deleted_at), newValue: null
                            }], timestamp);
                        db.prepare("\n        UPDATE contrat SET deleted_at = NULL, historique_saisie = ?, updated_at = ?\n        WHERE id_contrat = ? AND workspace_id = ? AND deleted_at IS NOT NULL\n      ").run(JSON.stringify(history_7), timestamp, id, workspaceId);
                        db.exec("COMMIT");
                    }
                    catch (error) {
                        db.exec("ROLLBACK");
                        throw error;
                    }
                    sendJson(res, 200, { ok: true });
                    return [2 /*return*/];
                case 40:
                    if (!(pathname === "".concat(API_PREFIX, "/contracts/permanent-delete") && method === "POST")) return [3 /*break*/, 42];
                    if (operatorFromRequest(req).role !== "admin") {
                        throw new HttpError(403, "Suppression définitive réservée aux administrateurs.");
                    }
                    return [4 /*yield*/, parseBody(req)];
                case 41:
                    body = _15.sent();
                    id = asString(body.id);
                    workspaceId = asString(body.workspaceId);
                    if (!id || !workspaceId)
                        throw new HttpError(400, "id et workspaceId sont obligatoires.");
                    result = db.prepare("\n      DELETE FROM contrat\n      WHERE id_contrat = :id\n        AND workspace_id = :workspace_id\n        AND deleted_at IS NOT NULL\n    ").run({ id: id, workspace_id: workspaceId });
                    if (result.changes === 0) {
                        throw new HttpError(409, "Ce contrat n’est plus dans la corbeille. Actualisez la page.");
                    }
                    sendJson(res, 200, { ok: true });
                    return [2 /*return*/];
                case 42:
                    contractByIdMatch = pathname.match(/^\/api\/local\/contracts\/([^/]+)$/);
                    if (contractByIdMatch && method === "GET") {
                        id = decodeURIComponent(contractByIdMatch[1]);
                        row = db
                            .prepare("\n        SELECT\n          c.id_contrat, c.ministre_id, c.draft_id,\n          c.workspace_id,\n          c.dossier_id,\n          c.nif,\n          c.status,\n          c.duree_contrat,\n          c.salaire_en_chiffre,\n          c.titre,\n          c.lieu_affectation,\n          c.annee_fiscale,\n          c.created_at,\n          c.updated_at,\n          c.deleted_at,\n          c.historique_saisie,\n          c.identifier_alerts,\n          c.document_alerts,\n          c.commentaire,\n          c.created_by,\n          i.nom,\n          i.prenom,\n          i.sexe,\n          i.ninu,\n          i.adresse\n        FROM contrat c\n        INNER JOIN identification i ON i.nif = c.nif\n        WHERE c.id_contrat = :id\n          AND c.deleted_at IS NULL\n        LIMIT 1\n      ")
                            .get({ id: id });
                        sendJson(res, 200, row ? mapContract(row) : null);
                        return [2 /*return*/];
                    }
                    if (!(contractByIdMatch && method === "PATCH")) return [3 /*break*/, 44];
                    id = decodeURIComponent(contractByIdMatch[1]);
                    return [4 /*yield*/, parseBody(req)];
                case 43:
                    body = _15.sent();
                    current = db
                        .prepare("\n        SELECT *\n        FROM contrat\n        WHERE id_contrat = :id\n          AND deleted_at IS NULL\n        LIMIT 1\n      ")
                        .get({ id: id });
                    if (!current) {
                        throw new HttpError(404, "Contrat introuvable.");
                    }
                    if (body.expectedUpdatedAt !== undefined && (current.updated_at || current.created_at) !== body.expectedUpdatedAt)
                        throw new HttpError(409, "Le contrat a changé.");
                    if (body.draftId !== undefined && body.draftId !== current.draft_id)
                        throw new HttpError(400, "Le draft d’un contrat existant ne peut pas être remplacé.");
                    nextNif = (_1 = asNullableString(body.nif)) !== null && _1 !== void 0 ? _1 : asString(current.nif);
                    if (!nextNif) {
                        throw new HttpError(400, "Le NIF est obligatoire.");
                    }
                    linkedIdentification = db
                        .prepare("\n        SELECT nif\n        FROM identification\n        WHERE nif = :nif\n          AND deleted_at IS NULL\n        LIMIT 1\n      ")
                        .get({ nif: body.cardIdentity ? asString(current.nif) : nextNif });
                    if (!linkedIdentification) {
                        throw new HttpError(400, "Aucune fiche identification trouvée pour ce NIF.");
                    }
                    nextStatus = body.status !== undefined ? asString(body.status) : asString(current.status);
                    if (!ALLOWED_STATUSES.has(nextStatus)) {
                        throw new HttpError(400, "Statut de contrat invalide.");
                    }
                    nextDuration = body.durationMonths !== undefined
                        ? readContractDuration(body.durationMonths)
                        : asInteger(current.duree_contrat, 12);
                    nextSalaryNumber = body.salaryNumber !== undefined
                        ? asNumber(body.salaryNumber, 0)
                        : asNumber(current.salaire_en_chiffre, 0);
                    nextTitle = body.position !== undefined
                        ? asString(body.position).trim()
                        : asString(current.titre);
                    nextAssignment = body.assignment !== undefined
                        ? asString(body.assignment).trim()
                        : asString(current.lieu_affectation);
                    if (!nextTitle || !nextAssignment) {
                        throw new HttpError(400, "Titre et lieu d'affectation sont obligatoires.");
                    }
                    nextDossierId = body.dossierId !== undefined
                        ? asNullableString(body.dossierId)
                        : asNullableString(current.dossier_id);
                    previousIdentifiers = JSON.parse(asString(current.identifier_alerts));
                    nextIdentifiers = body.identifierAlerts === undefined ? previousIdentifiers : readIdentifierAlerts(body.identifierAlerts);
                    previousAlerts = JSON.parse(asString(current.document_alerts));
                    nextAlerts = body.documentAlerts === undefined ? previousAlerts : readDocumentAlerts(body.documentAlerts);
                    nextComment = body.commentaire !== undefined
                        ? asNullableString(body.commentaire)
                        : asNullableString(current.commentaire);
                    nextCreatedAt = body.createdAt === undefined ? asString(current.created_at) : (_2 = toValidDate(asString(body.createdAt))) === null || _2 === void 0 ? void 0 : _2.toISOString();
                    if (!nextCreatedAt)
                        throw new HttpError(400, "Date de création invalide.");
                    timestamp = nowIso();
                    operator = operatorFromRequest(req);
                    history_8 = parseHistory(asNullableString(current.historique_saisie));
                    changes_1 = [];
                    addChange = function (field, previousValue, newValue) {
                        if (previousValue !== newValue) {
                            changes_1.push({ field: field, previousValue: previousValue, newValue: newValue });
                        }
                    };
                    addChange("identifierAlerts", describeIdentifierAlerts(previousIdentifiers), describeIdentifierAlerts(nextIdentifiers));
                    addChange("documentAlerts", describeDocumentAlerts(previousAlerts), describeDocumentAlerts(nextAlerts));
                    addChange("createdAt", asString(current.created_at), nextCreatedAt);
                    if (!body.cardIdentity)
                        addChange("nif", asString(current.nif), nextNif);
                    addChange("durationMonths", asInteger(current.duree_contrat, 12), nextDuration);
                    addChange("salaryNumber", asNumber(current.salaire_en_chiffre, 0), nextSalaryNumber);
                    addChange("position", asString(current.titre), nextTitle);
                    addChange("assignment", asString(current.lieu_affectation), nextAssignment);
                    nextFiscalYear = body.annee_fiscale !== undefined ? asNullableString(body.annee_fiscale) : asNullableString(current.annee_fiscale);
                    if (body.cardIdentity)
                        db.exec("BEGIN IMMEDIATE");
                    try {
                        if (body.cardIdentity)
                            changes_1.push.apply(changes_1, saveCardIdentity(db, body, current, operator, timestamp));
                        if (current.status === "imprime" && (nextFiscalYear !== asNullableString(current.annee_fiscale) ||
                            changes_1.some(function (change) { return change.field !== "identifierAlerts" && change.field !== "documentAlerts"; }))) {
                            nextStatus = "correction";
                        }
                        addChange("status", asString(current.status), nextStatus);
                        addChange("dossierId", asNullableString(current.dossier_id), nextDossierId);
                        addChange("commentaire", asNullableString(current.commentaire), nextComment);
                        action = changes_1.length === 1 && changes_1[0].field === "status"
                            ? "status"
                            : changes_1.length === 1 && changes_1[0].field === "dossierId"
                                ? "dossier"
                                : changes_1.length === 1 && changes_1[0].field === "durationMonths"
                                    ? "duration"
                                    : changes_1.length === 1 && changes_1[0].field === "commentaire"
                                        ? "comment"
                                        : "modification";
                        appendHistoryEntry(history_8, operator, action, changes_1, timestamp, asString(current.updated_at));
                        db.prepare("\n        UPDATE contrat\n        SET nif = :nif,\n            duree_contrat = :duree_contrat,\n            salaire_en_chiffre = :salaire_en_chiffre,\n            titre = :titre,\n            lieu_affectation = :lieu_affectation,\n            historique_saisie = :historique_saisie,\n            identifier_alerts = :identifier_alerts,\n            document_alerts = :document_alerts,\n            commentaire = :commentaire,\n            dossier_id = :dossier_id,\n            status = :status,\n            annee_fiscale = :annee_fiscale,\n            created_at = :created_at,\n            updated_at = :updated_at\n        WHERE id_contrat = :id_contrat\n      ").run({
                            id_contrat: id,
                            nif: nextNif,
                            duree_contrat: nextDuration,
                            salaire_en_chiffre: nextSalaryNumber,
                            titre: nextTitle,
                            lieu_affectation: nextAssignment,
                            historique_saisie: JSON.stringify(history_8),
                            identifier_alerts: JSON.stringify(nextIdentifiers),
                            document_alerts: JSON.stringify(nextAlerts),
                            commentaire: nextComment,
                            dossier_id: nextDossierId,
                            status: nextStatus,
                            annee_fiscale: nextFiscalYear,
                            created_at: nextCreatedAt,
                            updated_at: timestamp
                        });
                        if (body.cardIdentity)
                            db.exec("COMMIT");
                    }
                    catch (error) {
                        if (body.cardIdentity)
                            db.exec("ROLLBACK");
                        throw error;
                    }
                    updatedRow = db
                        .prepare("\n        SELECT\n          c.id_contrat, c.ministre_id, c.draft_id,\n          c.workspace_id,\n          c.dossier_id,\n          c.nif,\n          c.status,\n          c.duree_contrat,\n          c.salaire_en_chiffre,\n          c.titre,\n          c.lieu_affectation,\n          c.annee_fiscale,\n          c.created_at,\n          c.updated_at,\n          c.deleted_at,\n          c.historique_saisie,\n          c.identifier_alerts,\n          c.document_alerts,\n          c.commentaire,\n          c.created_by,\n          i.nom,\n          i.prenom,\n          i.sexe,\n          i.ninu,\n          i.adresse\n        FROM contrat c\n        INNER JOIN identification i ON i.nif = c.nif\n        WHERE c.id_contrat = :id\n        LIMIT 1\n      ")
                        .get({ id: id });
                    sendJson(res, 200, mapContract(updatedRow));
                    return [2 /*return*/];
                case 44:
                    if (!(pathname === "".concat(API_PREFIX, "/print-jobs") && method === "POST")) return [3 /*break*/, 46];
                    return [4 /*yield*/, parseBody(req)];
                case 45:
                    body = _15.sent();
                    workspaceId = asString(body.workspaceId);
                    contractIds = Array.isArray(body.contractIds)
                        ? body.contractIds.map(function (item) { return asString(item); }).filter(Boolean)
                        : [];
                    if (!workspaceId) {
                        throw new HttpError(400, "workspaceId est obligatoire.");
                    }
                    timestamp = nowIso();
                    id = randomUUID();
                    db.prepare("\n      INSERT INTO contract_print_jobs (\n        id,\n        workspace_id,\n        contract_ids_json,\n        created_at,\n        printed_at\n      ) VALUES (\n        :id,\n        :workspace_id,\n        :contract_ids_json,\n        :created_at,\n        :printed_at\n      )\n    ").run({
                        id: id,
                        workspace_id: workspaceId,
                        contract_ids_json: JSON.stringify(contractIds),
                        created_at: timestamp,
                        printed_at: timestamp
                    });
                    sendJson(res, 200, {
                        id: id,
                        workspaceId: workspaceId,
                        contractIds: contractIds,
                        createdAt: timestamp,
                        printedAt: timestamp
                    });
                    return [2 /*return*/];
                case 46:
                    if (!(pathname === "".concat(API_PREFIX, "/institutions") && method === "DELETE")) return [3 /*break*/, 48];
                    actor = operatorFromRequest(req);
                    if (actor.role !== 'admin')
                        throw new HttpError(403, 'Suppression réservée aux administrateurs.');
                    return [4 /*yield*/, parseBody(req)];
                case 47:
                    body = _15.sent();
                    workspaceId = asString(body.workspaceId);
                    id = asString(body.id);
                    if (!workspaceId || !id || !Number.isInteger(body.version))
                        throw new HttpError(400, 'Données invalides.');
                    result = db.prepare("DELETE FROM autocompletion WHERE id=? AND workspace_id=? AND type='institution' AND version=?")
                        .run(id, workspaceId, Number(body.version));
                    if (Number(result.changes) !== 1)
                        throw new HttpError(409, 'Cette institution a changé. Rechargez la liste.');
                    sendJson(res, 200, { id: id });
                    return [2 /*return*/];
                case 48:
                    if (!(pathname === "".concat(API_PREFIX, "/institutions") && method === "POST")) return [3 /*break*/, 50];
                    actor = operatorFromRequest(req);
                    if (actor.role !== 'admin')
                        throw new HttpError(403, 'Modification réservée aux administrateurs.');
                    return [4 /*yield*/, parseBody(req)];
                case 49:
                    body = _15.sent();
                    workspaceId = asString(body.workspaceId);
                    entry = body.entry;
                    if (!workspaceId || !entry || typeof entry.id !== 'string' || typeof entry.label !== 'string')
                        throw new HttpError(400, 'Données invalides.');
                    rows = db.prepare("SELECT * FROM autocompletion WHERE workspace_id=? AND type='institution'").all(workspaceId);
                    try {
                        validateInstitution(entry, rows.map(function (r) { return ({ id: asString(r.id), label: asString(r.label), addressKeywords: [], order: 0 }); }));
                    }
                    catch (e) {
                        throw new HttpError(400, e instanceof Error ? e.message : 'Données invalides.');
                    }
                    previous = db.prepare('SELECT * FROM autocompletion WHERE id=?').get(entry.id);
                    if (previous && (previous.workspace_id !== workspaceId || previous.type !== 'institution'))
                        throw new HttpError(403, 'Institution inaccessible.');
                    if (Number((_3 = previous === null || previous === void 0 ? void 0 : previous.version) !== null && _3 !== void 0 ? _3 : 0) !== entry.version)
                        throw new HttpError(409, 'Cette institution a changé. Rechargez la liste.');
                    label = entry.label.trim();
                    prefix = entry.prefix === undefined ? asNullableString(previous === null || previous === void 0 ? void 0 : previous.prefix) : ((_4 = entry.prefix) === null || _4 === void 0 ? void 0 : _4.trim()) || null;
                    timestamp = nowIso();
                    version = ((_5 = entry.version) !== null && _5 !== void 0 ? _5 : 0) + 1;
                    order = previous ? Number(previous.order_index) : rows.reduce(function (m, r) { return Math.max(m, Number(r.order_index)); }, -1) + 1;
                    db.exec('BEGIN TRANSACTION');
                    try {
                        if (previous) {
                            db.prepare('UPDATE autocompletion SET label=?,prefix=?,department=?,commune=?,institution_type=?,source_url=?,version=?,updated_at=? WHERE id=?').run(label, prefix, (_6 = entry.department) !== null && _6 !== void 0 ? _6 : null, (_7 = entry.commune) !== null && _7 !== void 0 ? _7 : null, (_8 = entry.institutionType) !== null && _8 !== void 0 ? _8 : null, (_9 = entry.source) !== null && _9 !== void 0 ? _9 : null, version, timestamp, entry.id);
                            if (previous.label !== label) {
                                contracts = db.prepare('SELECT id_contrat,historique_saisie FROM contrat WHERE workspace_id=? AND lieu_affectation=?').all(workspaceId, asString(previous.label));
                                update = db.prepare('UPDATE contrat SET lieu_affectation=?,historique_saisie=?,updated_at=? WHERE id_contrat=?');
                                for (_d = 0, contracts_1 = contracts; _d < contracts_1.length; _d++) {
                                    contract = contracts_1[_d];
                                    history_9 = parseHistory(asNullableString(contract.historique_saisie));
                                    appendHistoryEntry(history_9, actor, 'modification', [{ field: 'assignment', previousValue: asString(previous.label), newValue: label }], timestamp);
                                    update.run(label, JSON.stringify(history_9), timestamp, asString(contract.id_contrat));
                                }
                            }
                        }
                        else {
                            db.prepare("INSERT INTO autocompletion(id,type,label,prefix,department,commune,institution_type,source_url,version,address_keywords,order_index,workspace_id,created_at,updated_at) VALUES (?,'institution',?,?,?,?,?,?,?,?,?,?,?,?)").run(entry.id, label, prefix, (_10 = entry.department) !== null && _10 !== void 0 ? _10 : null, (_11 = entry.commune) !== null && _11 !== void 0 ? _11 : null, (_12 = entry.institutionType) !== null && _12 !== void 0 ? _12 : null, (_13 = entry.source) !== null && _13 !== void 0 ? _13 : null, version, JSON.stringify((_14 = entry.addressKeywords) !== null && _14 !== void 0 ? _14 : []), order, workspaceId, timestamp, timestamp);
                        }
                        db.exec('COMMIT');
                    }
                    catch (e) {
                        db.exec('ROLLBACK');
                        throw e;
                    }
                    keywords = [];
                    try {
                        keywords = previous ? JSON.parse(asString(previous.address_keywords) || '[]') : entry.addressKeywords;
                    }
                    catch (_16) { }
                    sendJson(res, 200, __assign(__assign({}, entry), { label: label, prefix: prefix, addressKeywords: keywords, order: order, version: version }));
                    return [2 /*return*/];
                case 50:
                    if (pathname === "".concat(API_PREFIX, "/autocompletion") && method === "GET") {
                        searchParams = url.searchParams;
                        workspaceId = searchParams.get("workspaceId") || "workspace_default";
                        rows = db.prepare("SELECT * FROM autocompletion WHERE workspace_id = :workspaceId ORDER BY order_index ASC").all({ workspaceId: workspaceId });
                        result_1 = {
                            addresses: [],
                            positions: [],
                            institutions: []
                        };
                        rows.forEach(function (row) {
                            var _a;
                            if (row.type === "address") {
                                result_1.addresses.push({ id: row.id, label: row.label, order: row.order_index });
                            }
                            else if (row.type === "position") {
                                var salaries = [];
                                try {
                                    if (row.salaries) {
                                        salaries = JSON.parse(asString(row.salaries));
                                    }
                                    else if (row.salaries_json) {
                                        // Backward compatibility during migration
                                        salaries = JSON.parse(asString(row.salaries_json));
                                    }
                                    else if (row.default_salary) {
                                        salaries = [asNumber(row.default_salary)];
                                    }
                                }
                                catch (_b) { }
                                result_1.positions.push({
                                    id: row.id,
                                    label: row.label,
                                    salaries: salaries,
                                    order: row.order_index
                                });
                            }
                            else if (row.type === "institution") {
                                var kw = [];
                                try {
                                    kw = JSON.parse(asString(row.address_keywords) || "[]");
                                }
                                catch (_c) { }
                                result_1.institutions.push({
                                    id: row.id,
                                    label: row.label,
                                    prefix: row.prefix || null,
                                    department: row.department || null,
                                    commune: row.commune || null,
                                    institutionType: row.institution_type || null,
                                    source: row.source_url || null,
                                    version: Number((_a = row.version) !== null && _a !== void 0 ? _a : 1),
                                    addressKeywords: kw,
                                    order: row.order_index
                                });
                            }
                        });
                        sendJson(res, 200, result_1);
                        return [2 /*return*/];
                    }
                    if (!(pathname === "".concat(API_PREFIX, "/autocompletion/sync") && method === "POST")) return [3 /*break*/, 52];
                    return [4 /*yield*/, parseBody(req)];
                case 51:
                    body = _15.sent();
                    workspaceId_1 = asString(body.workspaceId) || "workspace_default";
                    data = body.data;
                    if (!data || !workspaceId_1)
                        throw new HttpError(400, "Données invalides.");
                    now_1 = nowIso();
                    db.exec("BEGIN TRANSACTION;");
                    try {
                        db.prepare("DELETE FROM autocompletion WHERE workspace_id = :workspaceId").run({ workspaceId: workspaceId_1 });
                        insertAuto_2 = db.prepare("\n        INSERT INTO autocompletion (id, type, label, salaries, address_keywords, department, commune, order_index, workspace_id, created_at, updated_at)\n        VALUES (:id, :type, :label, :salaries, :address_keywords, :department, :commune, :order_index, :workspace_id, :created_at, :updated_at)\n      ");
                        if (Array.isArray(data.addresses)) {
                            data.addresses.forEach(function (a, idx) {
                                insertAuto_2.run({ id: a.id || randomUUID(), type: "address", label: a.label, salaries: null, address_keywords: null, department: null, commune: null, order_index: typeof a.order === 'number' ? a.order : idx, workspace_id: workspaceId_1, created_at: now_1, updated_at: now_1 });
                            });
                        }
                        if (Array.isArray(data.positions)) {
                            data.positions.forEach(function (p, idx) {
                                var salaries = Array.isArray(p.salaries) ? p.salaries : (p.defaultSalary ? [p.defaultSalary] : []);
                                insertAuto_2.run({
                                    id: p.id || randomUUID(),
                                    type: "position",
                                    label: p.label,
                                    salaries: JSON.stringify(salaries),
                                    address_keywords: null,
                                    department: null,
                                    commune: null,
                                    order_index: typeof p.order === 'number' ? p.order : idx,
                                    workspace_id: workspaceId_1,
                                    created_at: now_1,
                                    updated_at: now_1
                                });
                            });
                        }
                        if (Array.isArray(data.institutions)) {
                            data.institutions.forEach(function (i, idx) {
                                var _a, _b;
                                insertAuto_2.run({ id: i.id || randomUUID(), type: "institution", label: i.label, salaries: null, address_keywords: JSON.stringify(i.addressKeywords || []), department: i.department || null, commune: i.commune || null, order_index: typeof i.order === 'number' ? i.order : idx, workspace_id: workspaceId_1, created_at: now_1, updated_at: now_1 });
                                db.prepare("UPDATE autocompletion SET prefix=?,institution_type=?,source_url=?,version=? WHERE workspace_id=? AND type='institution' AND label=?").run(((_a = i.prefix) === null || _a === void 0 ? void 0 : _a.trim()) || null, i.institutionType || null, i.source || null, (_b = i.version) !== null && _b !== void 0 ? _b : 1, workspaceId_1, i.label);
                            });
                        }
                        db.exec("COMMIT;");
                        sendJson(res, 200, { ok: true });
                    }
                    catch (err) {
                        db.exec("ROLLBACK;");
                        throw new HttpError(500, "Erreur de sync autocompletion." + err.message);
                    }
                    return [2 /*return*/];
                case 52:
                    if (!(pathname === "".concat(API_PREFIX, "/mspp/verify") && method === "GET")) return [3 /*break*/, 58];
                    searchParams = url.searchParams;
                    nifParam = searchParams.get("nif");
                    if (!nifParam) {
                        res.statusCode = 400;
                        res.setHeader("Content-Type", "text/html; charset=utf-8");
                        res.end("<p style='font-family:sans-serif;padding:20px;color:red'>Le NIF est obligatoire.</p>");
                        return [2 /*return*/];
                    }
                    _15.label = 53;
                case 53:
                    _15.trys.push([53, 56, , 57]);
                    rawNif = nifParam.replace(/\D/g, "");
                    nifFormatted = rawNif;
                    if (rawNif.length === 10) {
                        nifFormatted = rawNif.replace(/(\d{3})(\d{3})(\d{3})(\d{1})/, "$1-$2-$3-$4");
                    }
                    msppUrl = "https://mspp.gouv.ht/verification-permis";
                    formData = new URLSearchParams();
                    formData.append("nif", nifFormatted);
                    return [4 /*yield*/, fetch(msppUrl, {
                            method: "POST",
                            body: formData,
                            headers: {
                                "Content-Type": "application/x-www-form-urlencoded",
                                "User-Agent": "Mozilla/5.0 (compatible)"
                            }
                        })];
                case 54:
                    msppRes = _15.sent();
                    return [4 /*yield*/, msppRes.text()];
                case 55:
                    html = _15.sent();
                    // Convert relative URLs to absolute URLs so CSS and images load correctly
                    html = html.replace(/href="\/(?!\/)/g, 'href="https://mspp.gouv.ht/');
                    html = html.replace(/src="\/(?!\/)/g, 'src="https://mspp.gouv.ht/');
                    // Rewrite the form to stay inside our iframe via GET, so user can re-search and see new results
                    html = html.replace(/<form method="post" action="https:\/\/mspp\.gouv\.ht\/verification-permis"/i, '<form method="get" action="/api/local/mspp/verify"');
                    // In case the replacement above didn't catch it due to spacing
                    html = html.replace(/action="https:\/\/mspp\.gouv\.ht\/verification-permis"/i, 'action="/api/local/mspp/verify"');
                    html = html.replace(/method="post"[^>]*action="\/api\/local\/mspp\/verify"/i, 'method="get" action="/api/local/mspp/verify"');
                    // Pre-fill the input
                    html = html.replace('id="nif"', "id=\"nif\" value=\"".concat(nifFormatted, "\""));
                    injectedStyle = "\n      <style>\n        .site-header, \n        .site-footer, \n        #toolbar-administration,\n        /* Try to hide any other top navs if any */\n        header, footer {\n          display: none !important;\n        }\n        body {\n          padding-top: 0 !important;\n          margin-top: 0 !important;\n          background-color: transparent !important;\n        }\n        .main-container {\n          padding-top: 20px !important;\n        }\n      </style>\n      </head>\n      ";
                    html = html.replace('</head>', injectedStyle);
                    res.statusCode = 200;
                    res.setHeader("Content-Type", "text/html; charset=utf-8");
                    res.setHeader("Cache-Control", "no-store");
                    res.end(html);
                    return [3 /*break*/, 57];
                case 56:
                    err_1 = _15.sent();
                    res.statusCode = 500;
                    res.setHeader("Content-Type", "text/html; charset=utf-8");
                    res.end("<p style='font-family:sans-serif;padding:20px;color:red'>Erreur de connexion au site du MSPP : ".concat(err_1.message, "</p>"));
                    return [3 /*break*/, 57];
                case 57: return [2 /*return*/];
                case 58: throw new HttpError(404, "Route API locale introuvable.");
            }
        });
    });
}
function createLocalSqliteMiddleware() {
    return function (req, res, next) {
        var _a;
        var url = new URL((_a = req.url) !== null && _a !== void 0 ? _a : "/", "http://localhost");
        if (!url.pathname.startsWith(API_PREFIX)) {
            next();
            return;
        }
        void handleApiRequest(req, res).catch(function (error) {
            respondError(res, error);
        });
    };
}
export function localSqliteApiPlugin() {
    var middleware = createLocalSqliteMiddleware();
    return {
        name: "local-sqlite-api",
        configureServer: function (server) {
            server.middlewares.use(middleware);
        },
        configurePreviewServer: function (server) {
            server.middlewares.use(middleware);
        }
    };
}
