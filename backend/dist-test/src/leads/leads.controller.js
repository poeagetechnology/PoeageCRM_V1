"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.DuplicatesController = exports.FollowUpsController = exports.LeadsController = void 0;
const openapi = require("@nestjs/swagger");
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const decorators_1 = require("../auth/decorators");
const idempotency_service_1 = require("../common/idempotency.service");
const conversion_service_1 = require("./conversion.service");
const duplicates_dto_1 = require("./duplicates.dto");
const duplicates_service_1 = require("./duplicates.service");
const engagement_service_1 = require("./engagement.service");
const lead_dto_1 = require("./lead.dto");
const leads_service_1 = require("./leads.service");
const LEAD_SCOPE = 'Limited to leads the caller may see; others return NOT_FOUND.';
let LeadsController = class LeadsController {
    leads;
    engagement;
    conversion;
    duplicates;
    idempotency;
    constructor(leads, engagement, conversion, duplicates, idempotency) {
        this.leads = leads;
        this.engagement = engagement;
        this.conversion = conversion;
        this.duplicates = duplicates;
        this.idempotency = idempotency;
    }
    list(actor, query) {
        return this.leads.list(actor, query);
    }
    create(actor, dto, key) {
        return this.idempotency.run(actor, 'lead.create', key, dto, () => this.leads.create(actor, dto));
    }
    get(actor, id) {
        return this.leads.get(actor, id);
    }
    update(actor, id, dto) {
        return this.leads.update(actor, id, dto);
    }
    assign(actor, id, dto) {
        return this.leads.assign(actor, id, dto);
    }
    claim(actor, id) {
        return this.leads.claim(actor, id);
    }
    status(actor, id, dto) {
        return this.leads.changeStatus(actor, id, dto);
    }
    reopen(actor, id, dto) {
        return this.leads.reopen(actor, id, dto);
    }
    archive(actor, id, dto) {
        return this.leads.archive(actor, id, dto);
    }
    restore(actor, id, dto) {
        return this.leads.restore(actor, id, dto.revision);
    }
    consent(actor, id, dto) {
        return this.leads.setConsent(actor, id, dto);
    }
    touches(actor, id) {
        return this.leads.touches(actor, id);
    }
    addTouch(actor, id, dto) {
        return this.leads.addTouch(actor, id, dto);
    }
    activities(actor, id, query) {
        return this.engagement.listActivities(actor, id, query);
    }
    logActivity(actor, id, dto, key) {
        return this.idempotency.run(actor, `activity:${id}`, key, dto, () => this.engagement.logActivity(actor, id, dto));
    }
    followUps(actor, id) {
        return this.engagement.followUpsForLead(actor, id);
    }
    createFollowUp(actor, id, dto, key) {
        return this.idempotency.run(actor, `follow-up:${id}`, key, dto, () => this.engagement.createFollowUp(actor, id, dto));
    }
    leadDuplicates(actor, id) {
        return this.duplicates.forLead(actor, id);
    }
    convert(actor, id, dto, key) {
        return this.idempotency.run(actor, `convert:${id}`, key, dto, () => this.conversion.convert(actor, id, dto));
    }
    candidates(actor, id) {
        return this.conversion.candidates(actor, id);
    }
    requestConversion(actor, id, dto, key) {
        return this.idempotency.run(actor, `convert-request:${id}`, key, dto, () => this.conversion.requestConversion(actor, id, dto));
    }
    decide(actor, id, dto, key) {
        return this.idempotency.run(actor, `convert-decision:${id}`, key, dto, () => this.conversion.decide(actor, id, dto));
    }
};
exports.LeadsController = LeadsController;
__decorate([
    (0, common_1.Get)(),
    (0, decorators_1.Endpoint)({
        summary: 'List leads with search, stage, owner, source, priority and due filters',
        permission: 'lead.read', scope: LEAD_SCOPE,
        cursor: 'the chosen sort (updatedAt desc by default; nextFollowUpAt when a due range is used)',
        response: 'search: an email or phone is an exact normalized match; any other text is a case- and accent-insensitive prefix of the full contact name or full company name.',
    }),
    openapi.ApiResponse({ status: 200 }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, lead_dto_1.LeadFilterDto]),
    __metadata("design:returntype", void 0)
], LeadsController.prototype, "list", null);
__decorate([
    (0, common_1.Post)(),
    (0, decorators_1.Endpoint)({
        summary: 'Create a lead', permission: 'lead.create', idempotent: true,
        errors: ['DUPLICATE_REVIEW_REQUIRED', 'IDEMPOTENCY_CONFLICT'],
    }),
    openapi.ApiResponse({ status: 201 }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Headers)('idempotency-key')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, lead_dto_1.CreateLeadDto, String]),
    __metadata("design:returntype", void 0)
], LeadsController.prototype, "create", null);
__decorate([
    (0, common_1.Get)(':id'),
    (0, decorators_1.Endpoint)({ summary: 'Read one lead', permission: 'lead.read', scope: LEAD_SCOPE, errors: ['NOT_FOUND'] }),
    openapi.ApiResponse({ status: 200 }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, String]),
    __metadata("design:returntype", void 0)
], LeadsController.prototype, "get", null);
__decorate([
    (0, common_1.Patch)(':id'),
    (0, decorators_1.Endpoint)({ summary: 'Update lead fields and record the change', permission: 'lead.edit', scope: LEAD_SCOPE, errors: ['NOT_FOUND', 'REVISION_CONFLICT', 'CONFLICT'] }),
    openapi.ApiResponse({ status: 200 }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, String, lead_dto_1.UpdateLeadDto]),
    __metadata("design:returntype", void 0)
], LeadsController.prototype, "update", null);
__decorate([
    (0, common_1.Post)(':id/assign'),
    (0, common_1.HttpCode)(200),
    (0, decorators_1.Endpoint)({ summary: 'Assign or reassign the owner', permission: 'lead.assign', scope: 'Team scope may assign only to team members.', errors: ['NOT_FOUND', 'REVISION_CONFLICT'] }),
    openapi.ApiResponse({ status: 200, type: Object }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, String, lead_dto_1.AssignLeadDto]),
    __metadata("design:returntype", void 0)
], LeadsController.prototype, "assign", null);
__decorate([
    (0, common_1.Post)(':id/claim'),
    (0, common_1.HttpCode)(200),
    (0, decorators_1.Endpoint)({ summary: 'Claim an unassigned lead', permission: 'lead.claim', errors: ['NOT_FOUND', 'CONFLICT'] }),
    openapi.ApiResponse({ status: 200 }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, String]),
    __metadata("design:returntype", void 0)
], LeadsController.prototype, "claim", null);
__decorate([
    (0, common_1.Post)(':id/status'),
    (0, common_1.HttpCode)(200),
    (0, decorators_1.Endpoint)({ summary: 'Change stage with transition and evidence validation', permission: 'lead.transition', scope: LEAD_SCOPE, errors: ['NOT_FOUND', 'INVALID_TRANSITION', 'REVISION_CONFLICT'] }),
    openapi.ApiResponse({ status: 200 }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, String, lead_dto_1.ChangeStatusDto]),
    __metadata("design:returntype", void 0)
], LeadsController.prototype, "status", null);
__decorate([
    (0, common_1.Post)(':id/reopen'),
    (0, common_1.HttpCode)(200),
    (0, decorators_1.Endpoint)({ summary: 'Reopen a lost lead, keeping its loss history', permission: 'lead.transition', scope: LEAD_SCOPE, errors: ['NOT_FOUND', 'INVALID_TRANSITION', 'REVISION_CONFLICT'] }),
    openapi.ApiResponse({ status: 200 }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, String, lead_dto_1.ReopenLeadDto]),
    __metadata("design:returntype", void 0)
], LeadsController.prototype, "reopen", null);
__decorate([
    (0, common_1.Post)(':id/archive'),
    (0, common_1.HttpCode)(200),
    (0, decorators_1.Endpoint)({ summary: 'Archive a lead and void pending reminders', permission: 'lead.archive', scope: LEAD_SCOPE, errors: ['NOT_FOUND', 'REVISION_CONFLICT'] }),
    openapi.ApiResponse({ status: 200 }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, String, lead_dto_1.ArchiveLeadDto]),
    __metadata("design:returntype", void 0)
], LeadsController.prototype, "archive", null);
__decorate([
    (0, common_1.Post)(':id/restore'),
    (0, common_1.HttpCode)(200),
    (0, decorators_1.Endpoint)({ summary: 'Restore an archived lead', permission: 'lead.archive', scope: LEAD_SCOPE, errors: ['NOT_FOUND', 'REVISION_CONFLICT', 'CONFLICT'] }),
    openapi.ApiResponse({ status: 200 }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, String, lead_dto_1.RevisionDto]),
    __metadata("design:returntype", void 0)
], LeadsController.prototype, "restore", null);
__decorate([
    (0, common_1.Post)(':id/consent'),
    (0, common_1.HttpCode)(200),
    (0, decorators_1.Endpoint)({ summary: 'Record channel permission or opt-out', permission: 'lead.edit', scope: LEAD_SCOPE, errors: ['NOT_FOUND', 'SUPPRESSED', 'REVISION_CONFLICT'] }),
    openapi.ApiResponse({ status: 200 }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, String, lead_dto_1.ConsentDto]),
    __metadata("design:returntype", void 0)
], LeadsController.prototype, "consent", null);
__decorate([
    (0, common_1.Get)(':id/touches'),
    (0, decorators_1.Endpoint)({ summary: 'Ordered attribution touchpoints', permission: 'lead.read', scope: LEAD_SCOPE, errors: ['NOT_FOUND'] }),
    openapi.ApiResponse({ status: 200 }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, String]),
    __metadata("design:returntype", void 0)
], LeadsController.prototype, "touches", null);
__decorate([
    (0, common_1.Post)(':id/touches'),
    (0, decorators_1.Endpoint)({ summary: 'Record a later touch (original attribution is kept)', permission: 'lead.edit', scope: LEAD_SCOPE, errors: ['NOT_FOUND'] }),
    openapi.ApiResponse({ status: 201 }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, String, lead_dto_1.TouchDto]),
    __metadata("design:returntype", void 0)
], LeadsController.prototype, "addTouch", null);
__decorate([
    (0, common_1.Get)(':id/activities'),
    (0, decorators_1.Endpoint)({ summary: 'Activity timeline', permission: 'lead.read', scope: LEAD_SCOPE, cursor: 'occurrence time, newest first', errors: ['NOT_FOUND'] }),
    openapi.ApiResponse({ status: 200 }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, String, lead_dto_1.PageQueryDto]),
    __metadata("design:returntype", void 0)
], LeadsController.prototype, "activities", null);
__decorate([
    (0, common_1.Post)(':id/activities'),
    (0, decorators_1.Endpoint)({ summary: 'Log a call, meeting, email, message, reply or note', permission: 'lead.activity', scope: LEAD_SCOPE, idempotent: true, errors: ['NOT_FOUND', 'CONFLICT'] }),
    openapi.ApiResponse({ status: 201 }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __param(3, (0, common_1.Headers)('idempotency-key')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, String, lead_dto_1.LogActivityDto, String]),
    __metadata("design:returntype", void 0)
], LeadsController.prototype, "logActivity", null);
__decorate([
    (0, common_1.Get)(':id/follow-ups'),
    (0, decorators_1.Endpoint)({ summary: 'Follow-ups for a lead', permission: 'lead.read', scope: LEAD_SCOPE, errors: ['NOT_FOUND'] }),
    openapi.ApiResponse({ status: 200 }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, String]),
    __metadata("design:returntype", void 0)
], LeadsController.prototype, "followUps", null);
__decorate([
    (0, common_1.Post)(':id/follow-ups'),
    (0, decorators_1.Endpoint)({ summary: 'Schedule a follow-up', permission: 'lead.followup', scope: LEAD_SCOPE, idempotent: true, errors: ['NOT_FOUND', 'CONFLICT'] }),
    openapi.ApiResponse({ status: 201, type: Object }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __param(3, (0, common_1.Headers)('idempotency-key')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, String, lead_dto_1.NewFollowUpDto, String]),
    __metadata("design:returntype", void 0)
], LeadsController.prototype, "createFollowUp", null);
__decorate([
    (0, common_1.Get)(':id/duplicates'),
    (0, decorators_1.Endpoint)({ summary: 'Duplicate candidates for a lead', permission: 'lead.read', scope: LEAD_SCOPE, errors: ['NOT_FOUND'] }),
    openapi.ApiResponse({ status: 200 }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, String]),
    __metadata("design:returntype", void 0)
], LeadsController.prototype, "leadDuplicates", null);
__decorate([
    (0, common_1.Post)(':id/convert'),
    (0, common_1.HttpCode)(200),
    (0, decorators_1.Endpoint)({
        summary: 'Convert a Won lead to a Client (or record Won and convert)', permission: 'lead.convert', scope: LEAD_SCOPE, idempotent: true,
        errors: ['NOT_FOUND', 'INVALID_TRANSITION', 'REVISION_CONFLICT', 'CONFLICT', 'IDEMPOTENCY_CONFLICT'],
        response: '{leadId, clientId, alreadyConverted, linkedExisting}. A repeat returns the original Client.',
    }),
    openapi.ApiResponse({ status: 200, type: Object }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __param(3, (0, common_1.Headers)('idempotency-key')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, String, lead_dto_1.ConvertLeadDto, String]),
    __metadata("design:returntype", void 0)
], LeadsController.prototype, "convert", null);
__decorate([
    (0, common_1.Get)(':id/convert/candidates'),
    (0, decorators_1.Endpoint)({ summary: 'Possible existing Clients and missing Client fields', permission: 'lead.read', scope: 'Requires conversion or conversion-request rights on the lead.', errors: ['NOT_FOUND'] }),
    openapi.ApiResponse({ status: 200 }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Param)('id')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, String]),
    __metadata("design:returntype", void 0)
], LeadsController.prototype, "candidates", null);
__decorate([
    (0, common_1.Post)(':id/convert/request'),
    (0, common_1.HttpCode)(200),
    (0, decorators_1.Endpoint)({ summary: 'Request conversion approval', permission: 'lead.convert.request', scope: LEAD_SCOPE, idempotent: true, errors: ['NOT_FOUND', 'INVALID_TRANSITION', 'REVISION_CONFLICT'] }),
    openapi.ApiResponse({ status: 200, type: Object }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __param(3, (0, common_1.Headers)('idempotency-key')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, String, lead_dto_1.ConversionRequestDto, String]),
    __metadata("design:returntype", void 0)
], LeadsController.prototype, "requestConversion", null);
__decorate([
    (0, common_1.Post)(':id/convert/decision'),
    (0, common_1.HttpCode)(200),
    (0, decorators_1.Endpoint)({ summary: 'Approve or reject a conversion request', permission: 'lead.convert', scope: LEAD_SCOPE, idempotent: true, errors: ['NOT_FOUND', 'CONFLICT'] }),
    openapi.ApiResponse({ status: 200, type: Object }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __param(3, (0, common_1.Headers)('idempotency-key')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, String, lead_dto_1.ConversionDecisionDto, String]),
    __metadata("design:returntype", void 0)
], LeadsController.prototype, "decide", null);
exports.LeadsController = LeadsController = __decorate([
    (0, swagger_1.ApiTags)('Leads'),
    (0, common_1.Controller)('leads'),
    __metadata("design:paramtypes", [leads_service_1.LeadsService,
        engagement_service_1.EngagementService,
        conversion_service_1.ConversionService,
        duplicates_service_1.DuplicatesService,
        idempotency_service_1.IdempotencyService])
], LeadsController);
let FollowUpsController = class FollowUpsController {
    engagement;
    constructor(engagement) {
        this.engagement = engagement;
    }
    list(actor, query) {
        return this.engagement.listFollowUps(actor, query);
    }
    update(actor, id, dto) {
        return this.engagement.updateFollowUp(actor, id, dto);
    }
};
exports.FollowUpsController = FollowUpsController;
__decorate([
    (0, common_1.Get)(),
    (0, decorators_1.Endpoint)({ summary: 'Follow-ups across visible leads (due filters use the workspace time zone)', permission: 'lead.read', scope: LEAD_SCOPE, cursor: 'due time, soonest first' }),
    openapi.ApiResponse({ status: 200 }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, lead_dto_1.FollowUpListDto]),
    __metadata("design:returntype", void 0)
], FollowUpsController.prototype, "list", null);
__decorate([
    (0, common_1.Patch)(':id'),
    (0, decorators_1.Endpoint)({ summary: 'Reschedule, complete or cancel a follow-up', permission: 'lead.followup', scope: LEAD_SCOPE, errors: ['NOT_FOUND', 'CONFLICT'] }),
    openapi.ApiResponse({ status: 200, type: Object }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, String, lead_dto_1.UpdateFollowUpDto]),
    __metadata("design:returntype", void 0)
], FollowUpsController.prototype, "update", null);
exports.FollowUpsController = FollowUpsController = __decorate([
    (0, swagger_1.ApiTags)('Follow-ups'),
    (0, common_1.Controller)('follow-ups'),
    __metadata("design:paramtypes", [engagement_service_1.EngagementService])
], FollowUpsController);
let DuplicatesController = class DuplicatesController {
    duplicates;
    constructor(duplicates) {
        this.duplicates = duplicates;
    }
    list(actor, query) {
        return this.duplicates.list(actor, query.status ?? 'pending', query.cursor, query.pageSize);
    }
    resolve(actor, id, dto) {
        return this.duplicates.dismiss(actor, id, dto.reason);
    }
    merge(actor, id, dto) {
        return this.duplicates.merge(actor, id, dto);
    }
};
exports.DuplicatesController = DuplicatesController;
__decorate([
    (0, common_1.Get)(),
    (0, decorators_1.Endpoint)({ summary: 'Duplicate review queue', permission: 'lead.duplicate.review', scope: 'Only pairs where both records are visible.', cursor: 'detection time, newest first' }),
    openapi.ApiResponse({ status: 200 }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Query)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, duplicates_dto_1.DuplicateListDto]),
    __metadata("design:returntype", void 0)
], DuplicatesController.prototype, "list", null);
__decorate([
    (0, common_1.Post)(':id/resolve'),
    (0, common_1.HttpCode)(200),
    (0, decorators_1.Endpoint)({ summary: 'Dismiss a candidate (the decision persists)', permission: 'lead.duplicate.review', errors: ['NOT_FOUND', 'CONFLICT'] }),
    openapi.ApiResponse({ status: 200 }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, String, duplicates_dto_1.DismissDuplicateDto]),
    __metadata("design:returntype", void 0)
], DuplicatesController.prototype, "resolve", null);
__decorate([
    (0, common_1.Post)(':id/merge'),
    (0, common_1.HttpCode)(200),
    (0, decorators_1.Endpoint)({ summary: 'Reviewed merge into a surviving lead', permission: 'lead.merge', errors: ['NOT_FOUND', 'CONFLICT', 'REVISION_CONFLICT'] }),
    openapi.ApiResponse({ status: 200, type: Object }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, String, duplicates_dto_1.MergeDto]),
    __metadata("design:returntype", void 0)
], DuplicatesController.prototype, "merge", null);
exports.DuplicatesController = DuplicatesController = __decorate([
    (0, swagger_1.ApiTags)('Duplicates'),
    (0, common_1.Controller)('duplicates'),
    __metadata("design:paramtypes", [duplicates_service_1.DuplicatesService])
], DuplicatesController);
//# sourceMappingURL=leads.controller.js.map