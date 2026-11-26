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
Object.defineProperty(exports, "__esModule", { value: true });
exports.ConversionDecisionDto = exports.ConversionRequestDto = exports.ConvertLeadDto = exports.ClientDetailsDto = exports.TouchDto = exports.ConsentDto = exports.FollowUpListDto = exports.UpdateFollowUpDto = exports.LogActivityDto = exports.ArchiveLeadDto = exports.ReopenLeadDto = exports.ChangeStatusDto = exports.StageEvidenceDto = exports.NegotiationDto = exports.ProposalDto = exports.NewFollowUpDto = exports.ContactAttemptDto = exports.AssignLeadDto = exports.RevisionDto = exports.UpdateLeadDto = exports.CreateLeadDto = exports.QualificationDto = exports.LeadFilterDto = exports.LIST_SORTS = exports.PageQueryDto = exports.emptyToNull = exports.trim = void 0;
const openapi = require("@nestjs/swagger");
const class_transformer_1 = require("class-transformer");
const class_validator_1 = require("class-validator");
const lead_types_1 = require("./lead.types");
const trim = ({ value }) => (typeof value === 'string' ? value.trim() : value);
exports.trim = trim;
/** Empty text from a form means "not provided" (null clears the field on update). */
const emptyToNull = ({ value }) => (typeof value === 'string' ? value.trim() || null : value);
exports.emptyToNull = emptyToNull;
class PageQueryDto {
    cursor;
    pageSize;
    static _OPENAPI_METADATA_FACTORY() {
        return { cursor: { required: false, type: () => String, maxLength: 600 }, pageSize: { required: false, type: () => Number, minimum: 1, maximum: 100 } };
    }
}
exports.PageQueryDto = PageQueryDto;
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(600),
    __metadata("design:type", String)
], PageQueryDto.prototype, "cursor", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Type)(() => Number),
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(1),
    (0, class_validator_1.Max)(100),
    __metadata("design:type", Number)
], PageQueryDto.prototype, "pageSize", void 0);
exports.LIST_SORTS = ['updatedAt', 'createdAt', 'score', 'nextFollowUpAt'];
class LeadFilterDto extends PageQueryDto {
    /** Email or phone: exact normalized match. Otherwise: prefix of the contact or company name. */
    search;
    status;
    /** A user ID, "me" or "unassigned". */
    owner;
    source;
    priority;
    due;
    archived;
    sort;
    order;
    static _OPENAPI_METADATA_FACTORY() {
        return { search: { required: false, type: () => String, maxLength: 100 }, status: { required: false, enum: ["open", "new", "contacted", "qualified", "proposal", "negotiation", "won", "lost", "nurture"], enum: [...lead_types_1.STAGES, 'open'] }, owner: { required: false, type: () => String, maxLength: 128 }, source: { required: false, type: () => String, maxLength: 40 }, priority: { required: false, enum: ["low", "medium", "high"], enum: lead_types_1.PRIORITIES }, due: { required: false, enum: ["none", "overdue", "today", "week"], enum: ['overdue', 'today', 'week', 'none'] }, archived: { required: false, enum: ["true", "false"], enum: ['true', 'false'] }, sort: { required: false, enum: ["score", "nextFollowUpAt", "createdAt", "updatedAt"], enum: exports.LIST_SORTS }, order: { required: false, enum: ["desc", "asc"], enum: ['asc', 'desc'] } };
    }
}
exports.LeadFilterDto = LeadFilterDto;
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(exports.trim),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(100),
    __metadata("design:type", String)
], LeadFilterDto.prototype, "search", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)([...lead_types_1.STAGES, 'open']),
    __metadata("design:type", String)
], LeadFilterDto.prototype, "status", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(128),
    __metadata("design:type", String)
], LeadFilterDto.prototype, "owner", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(40),
    __metadata("design:type", String)
], LeadFilterDto.prototype, "source", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(lead_types_1.PRIORITIES),
    __metadata("design:type", String)
], LeadFilterDto.prototype, "priority", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(['overdue', 'today', 'week', 'none']),
    __metadata("design:type", String)
], LeadFilterDto.prototype, "due", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(['true', 'false']),
    __metadata("design:type", String)
], LeadFilterDto.prototype, "archived", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(exports.LIST_SORTS),
    __metadata("design:type", Object)
], LeadFilterDto.prototype, "sort", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(['asc', 'desc']),
    __metadata("design:type", String)
], LeadFilterDto.prototype, "order", void 0);
class QualificationDto {
    need;
    fit;
    authority;
    decisionMaker;
    budget;
    decisionProcess;
    timing;
    nextStep;
    static _OPENAPI_METADATA_FACTORY() {
        return { need: { required: false, type: () => String, maxLength: 1000 }, fit: { required: false, type: () => String, maxLength: 1000 }, authority: { required: false, type: () => String, maxLength: 500 }, decisionMaker: { required: false, type: () => Boolean }, budget: { required: false, type: () => String, maxLength: 500 }, decisionProcess: { required: false, type: () => String, maxLength: 500 }, timing: { required: false, type: () => String, maxLength: 500 }, nextStep: { required: false, type: () => String, maxLength: 500 } };
    }
}
exports.QualificationDto = QualificationDto;
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(1000),
    __metadata("design:type", String)
], QualificationDto.prototype, "need", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(1000),
    __metadata("design:type", String)
], QualificationDto.prototype, "fit", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(500),
    __metadata("design:type", String)
], QualificationDto.prototype, "authority", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], QualificationDto.prototype, "decisionMaker", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(500),
    __metadata("design:type", String)
], QualificationDto.prototype, "budget", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(500),
    __metadata("design:type", String)
], QualificationDto.prototype, "decisionProcess", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(500),
    __metadata("design:type", String)
], QualificationDto.prototype, "timing", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(500),
    __metadata("design:type", String)
], QualificationDto.prototype, "nextStep", void 0);
class LeadFieldsDto {
    contactRole;
    email;
    phone;
    website;
    industry;
    region;
    serviceInterest;
    sourceDetail;
    priority;
    estimatedValue;
    currency;
    preferredChannel;
    notes;
    qualification;
    intentSignals;
    noFollowUpReason;
    isTest;
    static _OPENAPI_METADATA_FACTORY() {
        return { contactRole: { required: false, type: () => String, nullable: true, maxLength: 100 }, email: { required: false, type: () => String, nullable: true, maxLength: 254, format: "email" }, phone: { required: false, type: () => String, nullable: true, pattern: "^\\+?[0-9()\\s.-]{6,30}$" }, website: { required: false, type: () => String, nullable: true, maxLength: 300, format: "uri" }, industry: { required: false, type: () => String, nullable: true, maxLength: 100 }, region: { required: false, type: () => String, nullable: true, maxLength: 100 }, serviceInterest: { required: false, type: () => String, nullable: true, maxLength: 100 }, sourceDetail: { required: false, type: () => String, nullable: true, maxLength: 200 }, priority: { required: false, enum: ["low", "medium", "high"], enum: lead_types_1.PRIORITIES }, estimatedValue: { required: false, type: () => Number, nullable: true, minimum: 0, maximum: 1000000000000 }, currency: { required: false, type: () => String, nullable: true, pattern: "^[A-Z]{3}$" }, preferredChannel: { required: false, nullable: true, enum: ["email", "phone", "whatsapp"], enum: lead_types_1.CHANNELS }, notes: { required: false, type: () => String, nullable: true, maxLength: 5000 }, qualification: { required: false, type: () => require("./lead.dto").QualificationDto }, intentSignals: { required: false, type: () => [Object], enum: ["explicit_enquiry", "demo_request", "quote_request"], isArray: true, enum: lead_types_1.INTENT_SIGNALS, isArray: true, maxItems: 3 }, noFollowUpReason: { required: false, type: () => String, nullable: true, maxLength: 500 }, isTest: { required: false, type: () => Boolean } };
    }
}
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(exports.emptyToNull),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(100),
    __metadata("design:type", Object)
], LeadFieldsDto.prototype, "contactRole", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(exports.emptyToNull),
    (0, class_validator_1.IsEmail)(),
    (0, class_validator_1.MaxLength)(254),
    __metadata("design:type", Object)
], LeadFieldsDto.prototype, "email", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(exports.emptyToNull),
    (0, class_validator_1.Matches)(/^\+?[0-9()\s.-]{6,30}$/, { message: 'phone must be a phone number' }),
    __metadata("design:type", Object)
], LeadFieldsDto.prototype, "phone", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(exports.emptyToNull),
    (0, class_validator_1.IsUrl)({ require_protocol: false, protocols: ['http', 'https'] }),
    (0, class_validator_1.MaxLength)(300),
    __metadata("design:type", Object)
], LeadFieldsDto.prototype, "website", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(exports.emptyToNull),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(100),
    __metadata("design:type", Object)
], LeadFieldsDto.prototype, "industry", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(exports.emptyToNull),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(100),
    __metadata("design:type", Object)
], LeadFieldsDto.prototype, "region", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(exports.emptyToNull),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(100),
    __metadata("design:type", Object)
], LeadFieldsDto.prototype, "serviceInterest", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(exports.emptyToNull),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(200),
    __metadata("design:type", Object)
], LeadFieldsDto.prototype, "sourceDetail", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(lead_types_1.PRIORITIES),
    __metadata("design:type", String)
], LeadFieldsDto.prototype, "priority", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.ValidateIf)((_, v) => v !== null),
    (0, class_validator_1.IsNumber)({ allowNaN: false, allowInfinity: false }),
    (0, class_validator_1.Min)(0),
    (0, class_validator_1.Max)(1e12),
    __metadata("design:type", Object)
], LeadFieldsDto.prototype, "estimatedValue", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(exports.emptyToNull),
    (0, class_validator_1.Matches)(/^[A-Z]{3}$/, { message: 'currency must be a 3-letter code such as INR' }),
    __metadata("design:type", Object)
], LeadFieldsDto.prototype, "currency", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.ValidateIf)((_, v) => v !== null),
    (0, class_validator_1.IsIn)(lead_types_1.CHANNELS),
    __metadata("design:type", Object)
], LeadFieldsDto.prototype, "preferredChannel", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(exports.emptyToNull),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(5000),
    __metadata("design:type", Object)
], LeadFieldsDto.prototype, "notes", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.ValidateNested)(),
    (0, class_transformer_1.Type)(() => QualificationDto),
    __metadata("design:type", QualificationDto)
], LeadFieldsDto.prototype, "qualification", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.ArrayMaxSize)(3),
    (0, class_validator_1.IsIn)(lead_types_1.INTENT_SIGNALS, { each: true }),
    __metadata("design:type", Array)
], LeadFieldsDto.prototype, "intentSignals", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(exports.emptyToNull),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(500),
    __metadata("design:type", Object)
], LeadFieldsDto.prototype, "noFollowUpReason", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], LeadFieldsDto.prototype, "isTest", void 0);
class CreateLeadDto extends LeadFieldsDto {
    name;
    company;
    source;
    campaignId;
    /** New leads always start in "new"; the field is accepted for API compatibility. */
    status;
    assignedTo;
    /** Required to proceed when matching records exist. */
    acknowledgeDuplicates;
    static _OPENAPI_METADATA_FACTORY() {
        return { name: { required: true, type: () => String, maxLength: 150 }, company: { required: true, type: () => String, maxLength: 150 }, source: { required: false, type: () => String, maxLength: 40 }, campaignId: { required: false, type: () => String, nullable: true, maxLength: 100 }, status: { required: false, type: () => String, enum: ['new'] }, assignedTo: { required: false, type: () => String, nullable: true, maxLength: 128 }, acknowledgeDuplicates: { required: false, type: () => Boolean } };
    }
}
exports.CreateLeadDto = CreateLeadDto;
__decorate([
    (0, class_transformer_1.Transform)(exports.trim),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(150),
    __metadata("design:type", String)
], CreateLeadDto.prototype, "name", void 0);
__decorate([
    (0, class_transformer_1.Transform)(exports.trim),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(150),
    __metadata("design:type", String)
], CreateLeadDto.prototype, "company", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(exports.trim),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(40),
    __metadata("design:type", String)
], CreateLeadDto.prototype, "source", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(exports.emptyToNull),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(100),
    __metadata("design:type", Object)
], CreateLeadDto.prototype, "campaignId", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(['new'], { message: 'new leads start in the "new" stage' }),
    __metadata("design:type", String)
], CreateLeadDto.prototype, "status", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(128),
    __metadata("design:type", Object)
], CreateLeadDto.prototype, "assignedTo", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], CreateLeadDto.prototype, "acknowledgeDuplicates", void 0);
class UpdateLeadDto extends LeadFieldsDto {
    revision;
    name;
    company;
    static _OPENAPI_METADATA_FACTORY() {
        return { revision: { required: true, type: () => Number, minimum: 0 }, name: { required: false, type: () => String, maxLength: 150 }, company: { required: false, type: () => String, maxLength: 150 } };
    }
}
exports.UpdateLeadDto = UpdateLeadDto;
__decorate([
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(0),
    __metadata("design:type", Number)
], UpdateLeadDto.prototype, "revision", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(exports.trim),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(150),
    __metadata("design:type", String)
], UpdateLeadDto.prototype, "name", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(exports.trim),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(150),
    __metadata("design:type", String)
], UpdateLeadDto.prototype, "company", void 0);
class RevisionDto {
    revision;
    static _OPENAPI_METADATA_FACTORY() {
        return { revision: { required: true, type: () => Number, minimum: 0 } };
    }
}
exports.RevisionDto = RevisionDto;
__decorate([
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(0),
    __metadata("design:type", Number)
], RevisionDto.prototype, "revision", void 0);
class AssignLeadDto extends RevisionDto {
    /** null returns the lead to the unassigned queue. */
    assigneeId;
    reason;
    static _OPENAPI_METADATA_FACTORY() {
        return { assigneeId: { required: true, type: () => String, nullable: true, maxLength: 128 }, reason: { required: false, type: () => String, maxLength: 500 } };
    }
}
exports.AssignLeadDto = AssignLeadDto;
__decorate([
    (0, class_validator_1.ValidateIf)((_, v) => v !== null),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(128),
    __metadata("design:type", Object)
], AssignLeadDto.prototype, "assigneeId", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(500),
    __metadata("design:type", String)
], AssignLeadDto.prototype, "reason", void 0);
class ContactAttemptDto {
    type;
    summary;
    outcome;
    occurredAt;
    static _OPENAPI_METADATA_FACTORY() {
        return { type: { required: true, enum: ["email", "whatsapp", "call", "meeting"], enum: ['call', 'email', 'whatsapp', 'meeting'] }, summary: { required: true, type: () => String, maxLength: 500 }, outcome: { required: false, type: () => String, enum: lead_types_1.CALL_OUTCOMES }, occurredAt: { required: false, type: () => String } };
    }
}
exports.ContactAttemptDto = ContactAttemptDto;
__decorate([
    (0, class_validator_1.IsIn)(['call', 'email', 'whatsapp', 'meeting']),
    __metadata("design:type", String)
], ContactAttemptDto.prototype, "type", void 0);
__decorate([
    (0, class_transformer_1.Transform)(exports.trim),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(500),
    __metadata("design:type", String)
], ContactAttemptDto.prototype, "summary", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(lead_types_1.CALL_OUTCOMES),
    __metadata("design:type", String)
], ContactAttemptDto.prototype, "outcome", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsISO8601)(),
    __metadata("design:type", String)
], ContactAttemptDto.prototype, "occurredAt", void 0);
class NewFollowUpDto {
    type;
    title;
    dueAt;
    notes;
    ownerId;
    static _OPENAPI_METADATA_FACTORY() {
        return { type: { required: true, enum: ["proposal", "email", "whatsapp", "call", "meeting", "task", "first_response", "review", "onboarding"], enum: lead_types_1.FOLLOW_UP_TYPES }, title: { required: true, type: () => String, maxLength: 200 }, dueAt: { required: true, type: () => String }, notes: { required: false, type: () => String, maxLength: 2000 }, ownerId: { required: false, type: () => String, maxLength: 128 } };
    }
}
exports.NewFollowUpDto = NewFollowUpDto;
__decorate([
    (0, class_validator_1.IsIn)(lead_types_1.FOLLOW_UP_TYPES),
    __metadata("design:type", String)
], NewFollowUpDto.prototype, "type", void 0);
__decorate([
    (0, class_transformer_1.Transform)(exports.trim),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(200),
    __metadata("design:type", String)
], NewFollowUpDto.prototype, "title", void 0);
__decorate([
    (0, class_validator_1.IsISO8601)(),
    __metadata("design:type", String)
], NewFollowUpDto.prototype, "dueAt", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(2000),
    __metadata("design:type", String)
], NewFollowUpDto.prototype, "notes", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(128),
    __metadata("design:type", String)
], NewFollowUpDto.prototype, "ownerId", void 0);
class ProposalDto {
    summary;
    decisionDate;
    static _OPENAPI_METADATA_FACTORY() {
        return { summary: { required: true, type: () => String, maxLength: 2000 }, decisionDate: { required: false, type: () => String } };
    }
}
exports.ProposalDto = ProposalDto;
__decorate([
    (0, class_transformer_1.Transform)(exports.trim),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(2000),
    __metadata("design:type", String)
], ProposalDto.prototype, "summary", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsISO8601)(),
    __metadata("design:type", String)
], ProposalDto.prototype, "decisionDate", void 0);
class NegotiationDto {
    objections;
    decisionDate;
    commitment;
    static _OPENAPI_METADATA_FACTORY() {
        return { objections: { required: true, type: () => String, maxLength: 2000 }, decisionDate: { required: false, type: () => String }, commitment: { required: false, type: () => String, maxLength: 1000 } };
    }
}
exports.NegotiationDto = NegotiationDto;
__decorate([
    (0, class_transformer_1.Transform)(exports.trim),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(2000),
    __metadata("design:type", String)
], NegotiationDto.prototype, "objections", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsISO8601)(),
    __metadata("design:type", String)
], NegotiationDto.prototype, "decisionDate", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(1000),
    __metadata("design:type", String)
], NegotiationDto.prototype, "commitment", void 0);
class StageEvidenceDto extends RevisionDto {
    contactAttempt;
    qualification;
    proposal;
    negotiation;
    followUp;
    noFollowUpReason;
    lossReason;
    lossNote;
    static _OPENAPI_METADATA_FACTORY() {
        return { contactAttempt: { required: false, type: () => require("./lead.dto").ContactAttemptDto }, qualification: { required: false, type: () => require("./lead.dto").QualificationDto }, proposal: { required: false, type: () => require("./lead.dto").ProposalDto }, negotiation: { required: false, type: () => require("./lead.dto").NegotiationDto }, followUp: { required: false, type: () => require("./lead.dto").NewFollowUpDto }, noFollowUpReason: { required: false, type: () => String, nullable: true, maxLength: 500 }, lossReason: { required: false, enum: ["no_response", "budget", "timing", "competitor", "not_a_fit", "invalid_enquiry"], enum: lead_types_1.LOSS_REASONS }, lossNote: { required: false, type: () => String, maxLength: 1000 } };
    }
}
exports.StageEvidenceDto = StageEvidenceDto;
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.ValidateNested)(),
    (0, class_transformer_1.Type)(() => ContactAttemptDto),
    __metadata("design:type", ContactAttemptDto)
], StageEvidenceDto.prototype, "contactAttempt", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.ValidateNested)(),
    (0, class_transformer_1.Type)(() => QualificationDto),
    __metadata("design:type", QualificationDto)
], StageEvidenceDto.prototype, "qualification", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.ValidateNested)(),
    (0, class_transformer_1.Type)(() => ProposalDto),
    __metadata("design:type", ProposalDto)
], StageEvidenceDto.prototype, "proposal", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.ValidateNested)(),
    (0, class_transformer_1.Type)(() => NegotiationDto),
    __metadata("design:type", NegotiationDto)
], StageEvidenceDto.prototype, "negotiation", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.ValidateNested)(),
    (0, class_transformer_1.Type)(() => NewFollowUpDto),
    __metadata("design:type", NewFollowUpDto)
], StageEvidenceDto.prototype, "followUp", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(exports.emptyToNull),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(500),
    __metadata("design:type", Object)
], StageEvidenceDto.prototype, "noFollowUpReason", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(lead_types_1.LOSS_REASONS),
    __metadata("design:type", String)
], StageEvidenceDto.prototype, "lossReason", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(1000),
    __metadata("design:type", String)
], StageEvidenceDto.prototype, "lossNote", void 0);
class ChangeStatusDto extends StageEvidenceDto {
    status;
    reason;
    static _OPENAPI_METADATA_FACTORY() {
        return { status: { required: true, enum: ["new", "contacted", "qualified", "proposal", "negotiation", "won", "lost", "nurture"], enum: lead_types_1.STAGES }, reason: { required: false, type: () => String, maxLength: 500 } };
    }
}
exports.ChangeStatusDto = ChangeStatusDto;
__decorate([
    (0, class_validator_1.IsIn)(lead_types_1.STAGES),
    __metadata("design:type", String)
], ChangeStatusDto.prototype, "status", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(500),
    __metadata("design:type", String)
], ChangeStatusDto.prototype, "reason", void 0);
class ReopenLeadDto extends StageEvidenceDto {
    status;
    reason;
    static _OPENAPI_METADATA_FACTORY() {
        return { status: { required: true, enum: ["new", "contacted", "qualified", "proposal", "negotiation", "won", "lost", "nurture"], enum: ['new', 'contacted', 'qualified', 'nurture'] }, reason: { required: true, type: () => String, maxLength: 500 } };
    }
}
exports.ReopenLeadDto = ReopenLeadDto;
__decorate([
    (0, class_validator_1.IsIn)(['new', 'contacted', 'qualified', 'nurture']),
    __metadata("design:type", String)
], ReopenLeadDto.prototype, "status", void 0);
__decorate([
    (0, class_transformer_1.Transform)(exports.trim),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(500),
    __metadata("design:type", String)
], ReopenLeadDto.prototype, "reason", void 0);
class ArchiveLeadDto extends RevisionDto {
    reason;
    static _OPENAPI_METADATA_FACTORY() {
        return { reason: { required: true, type: () => String, maxLength: 500 } };
    }
}
exports.ArchiveLeadDto = ArchiveLeadDto;
__decorate([
    (0, class_transformer_1.Transform)(exports.trim),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(500),
    __metadata("design:type", String)
], ArchiveLeadDto.prototype, "reason", void 0);
class LogActivityDto {
    type;
    summary;
    direction;
    outcome;
    details;
    durationMinutes;
    occurredAt;
    static _OPENAPI_METADATA_FACTORY() {
        return { type: { required: true, enum: ["email", "whatsapp", "note", "call", "meeting", "reply"], enum: lead_types_1.LOGGABLE_ACTIVITY_TYPES }, summary: { required: true, type: () => String, maxLength: 500 }, direction: { required: false, enum: ["outbound", "inbound"], enum: ['outbound', 'inbound'] }, outcome: { required: false, type: () => String, enum: lead_types_1.CALL_OUTCOMES }, details: { required: false, type: () => String, maxLength: 5000 }, durationMinutes: { required: false, type: () => Number, minimum: 0, maximum: 1440 }, occurredAt: { required: false, type: () => String } };
    }
}
exports.LogActivityDto = LogActivityDto;
__decorate([
    (0, class_validator_1.IsIn)(lead_types_1.LOGGABLE_ACTIVITY_TYPES),
    __metadata("design:type", String)
], LogActivityDto.prototype, "type", void 0);
__decorate([
    (0, class_transformer_1.Transform)(exports.trim),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(500),
    __metadata("design:type", String)
], LogActivityDto.prototype, "summary", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(['outbound', 'inbound']),
    __metadata("design:type", String)
], LogActivityDto.prototype, "direction", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(lead_types_1.CALL_OUTCOMES),
    __metadata("design:type", String)
], LogActivityDto.prototype, "outcome", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(5000),
    __metadata("design:type", String)
], LogActivityDto.prototype, "details", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(0),
    (0, class_validator_1.Max)(1440),
    __metadata("design:type", Number)
], LogActivityDto.prototype, "durationMinutes", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsISO8601)(),
    __metadata("design:type", String)
], LogActivityDto.prototype, "occurredAt", void 0);
class UpdateFollowUpDto {
    action;
    dueAt;
    outcome;
    reason;
    static _OPENAPI_METADATA_FACTORY() {
        return { action: { required: true, enum: ["reschedule", "complete", "cancel"], enum: ['reschedule', 'complete', 'cancel'] }, dueAt: { required: false, type: () => String }, outcome: { required: false, type: () => String, maxLength: 1000 }, reason: { required: false, type: () => String, maxLength: 500 } };
    }
}
exports.UpdateFollowUpDto = UpdateFollowUpDto;
__decorate([
    (0, class_validator_1.IsIn)(['reschedule', 'complete', 'cancel']),
    __metadata("design:type", String)
], UpdateFollowUpDto.prototype, "action", void 0);
__decorate([
    (0, class_validator_1.ValidateIf)((o) => o.action === 'reschedule'),
    (0, class_validator_1.IsISO8601)(),
    __metadata("design:type", String)
], UpdateFollowUpDto.prototype, "dueAt", void 0);
__decorate([
    (0, class_validator_1.ValidateIf)((o) => o.action === 'complete'),
    (0, class_transformer_1.Transform)(exports.trim),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(1000),
    __metadata("design:type", String)
], UpdateFollowUpDto.prototype, "outcome", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(500),
    __metadata("design:type", String)
], UpdateFollowUpDto.prototype, "reason", void 0);
class FollowUpListDto extends PageQueryDto {
    status;
    owner;
    /** Day boundaries use the workspace time zone. */
    due;
    from;
    to;
    static _OPENAPI_METADATA_FACTORY() {
        return { status: { required: false, enum: ["pending", "completed", "cancelled"], enum: ['pending', 'completed', 'cancelled'] }, owner: { required: false, type: () => String, maxLength: 128 }, due: { required: false, enum: ["overdue", "today", "week"], enum: ['overdue', 'today', 'week'] }, from: { required: false, type: () => String }, to: { required: false, type: () => String } };
    }
}
exports.FollowUpListDto = FollowUpListDto;
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(['pending', 'completed', 'cancelled']),
    __metadata("design:type", String)
], FollowUpListDto.prototype, "status", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(128),
    __metadata("design:type", String)
], FollowUpListDto.prototype, "owner", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(['overdue', 'today', 'week']),
    __metadata("design:type", String)
], FollowUpListDto.prototype, "due", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsISO8601)(),
    __metadata("design:type", String)
], FollowUpListDto.prototype, "from", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsISO8601)(),
    __metadata("design:type", String)
], FollowUpListDto.prototype, "to", void 0);
class ConsentDto extends RevisionDto {
    channel;
    status;
    /** How the preference was obtained, e.g. "web form checkbox" or "verbal on call". */
    source;
    static _OPENAPI_METADATA_FACTORY() {
        return { channel: { required: true, enum: ["email", "phone", "whatsapp"], enum: lead_types_1.CHANNELS }, status: { required: true, enum: ["unknown", "granted", "opted_out"], enum: lead_types_1.CONSENT_STATUSES }, source: { required: true, type: () => String, maxLength: 200 } };
    }
}
exports.ConsentDto = ConsentDto;
__decorate([
    (0, class_validator_1.IsIn)(lead_types_1.CHANNELS),
    __metadata("design:type", String)
], ConsentDto.prototype, "channel", void 0);
__decorate([
    (0, class_validator_1.IsIn)(lead_types_1.CONSENT_STATUSES),
    __metadata("design:type", String)
], ConsentDto.prototype, "status", void 0);
__decorate([
    (0, class_transformer_1.Transform)(exports.trim),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(200),
    __metadata("design:type", String)
], ConsentDto.prototype, "source", void 0);
class TouchDto {
    source;
    sourceDetail;
    campaignId;
    occurredAt;
    static _OPENAPI_METADATA_FACTORY() {
        return { source: { required: true, type: () => String, maxLength: 40 }, sourceDetail: { required: false, type: () => String, maxLength: 200 }, campaignId: { required: false, type: () => String, maxLength: 100 }, occurredAt: { required: false, type: () => String } };
    }
}
exports.TouchDto = TouchDto;
__decorate([
    (0, class_transformer_1.Transform)(exports.trim),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(40),
    __metadata("design:type", String)
], TouchDto.prototype, "source", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(200),
    __metadata("design:type", String)
], TouchDto.prototype, "sourceDetail", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(100),
    __metadata("design:type", String)
], TouchDto.prototype, "campaignId", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsISO8601)(),
    __metadata("design:type", String)
], TouchDto.prototype, "occurredAt", void 0);
class ClientDetailsDto {
    name;
    company;
    email;
    phone;
    industry;
    address;
    /** Delivery owner for the Client; validated separately from sales ownership. */
    assignedPM;
    /** Only set when business policy supplies a confirmed value. */
    confirmedTotalValue;
    static _OPENAPI_METADATA_FACTORY() {
        return { name: { required: false, type: () => String, maxLength: 150 }, company: { required: false, type: () => String, maxLength: 150 }, email: { required: false, type: () => String, maxLength: 254, format: "email" }, phone: { required: false, type: () => String, maxLength: 30 }, industry: { required: false, type: () => String, maxLength: 100 }, address: { required: false, type: () => String, maxLength: 300 }, assignedPM: { required: false, type: () => String, maxLength: 128 }, confirmedTotalValue: { required: false, type: () => Number, minimum: 0, maximum: 1000000000000 } };
    }
}
exports.ClientDetailsDto = ClientDetailsDto;
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(exports.trim),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(150),
    __metadata("design:type", String)
], ClientDetailsDto.prototype, "name", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(exports.trim),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(150),
    __metadata("design:type", String)
], ClientDetailsDto.prototype, "company", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(exports.trim),
    (0, class_validator_1.IsEmail)(),
    (0, class_validator_1.MaxLength)(254),
    __metadata("design:type", String)
], ClientDetailsDto.prototype, "email", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(exports.trim),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(30),
    __metadata("design:type", String)
], ClientDetailsDto.prototype, "phone", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(exports.trim),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(100),
    __metadata("design:type", String)
], ClientDetailsDto.prototype, "industry", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(300),
    __metadata("design:type", String)
], ClientDetailsDto.prototype, "address", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(128),
    __metadata("design:type", String)
], ClientDetailsDto.prototype, "assignedPM", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsNumber)({ allowNaN: false, allowInfinity: false }),
    (0, class_validator_1.Min)(0),
    (0, class_validator_1.Max)(1e12),
    __metadata("design:type", Number)
], ClientDetailsDto.prototype, "confirmedTotalValue", void 0);
class ConvertLeadDto {
    revision;
    /** Record Won and convert in one transaction (authorized converters only). */
    markWon;
    existingClientId;
    client;
    static _OPENAPI_METADATA_FACTORY() {
        return { revision: { required: false, type: () => Number, minimum: 0 }, markWon: { required: false, type: () => Boolean }, existingClientId: { required: false, type: () => String, maxLength: 128 }, client: { required: false, type: () => require("./lead.dto").ClientDetailsDto } };
    }
}
exports.ConvertLeadDto = ConvertLeadDto;
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(0),
    __metadata("design:type", Number)
], ConvertLeadDto.prototype, "revision", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], ConvertLeadDto.prototype, "markWon", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(128),
    __metadata("design:type", String)
], ConvertLeadDto.prototype, "existingClientId", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.ValidateNested)(),
    (0, class_transformer_1.Type)(() => ClientDetailsDto),
    __metadata("design:type", ClientDetailsDto)
], ConvertLeadDto.prototype, "client", void 0);
class ConversionRequestDto extends ConvertLeadDto {
    note;
    static _OPENAPI_METADATA_FACTORY() {
        return { note: { required: false, type: () => String, maxLength: 1000 } };
    }
}
exports.ConversionRequestDto = ConversionRequestDto;
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(1000),
    __metadata("design:type", String)
], ConversionRequestDto.prototype, "note", void 0);
class ConversionDecisionDto {
    decision;
    reason;
    existingClientId;
    client;
    static _OPENAPI_METADATA_FACTORY() {
        return { decision: { required: true, enum: ["approve", "reject"], enum: ['approve', 'reject'] }, reason: { required: false, type: () => String, maxLength: 500 }, existingClientId: { required: false, type: () => String, maxLength: 128 }, client: { required: false, type: () => require("./lead.dto").ClientDetailsDto } };
    }
}
exports.ConversionDecisionDto = ConversionDecisionDto;
__decorate([
    (0, class_validator_1.IsIn)(['approve', 'reject']),
    __metadata("design:type", String)
], ConversionDecisionDto.prototype, "decision", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(500),
    __metadata("design:type", String)
], ConversionDecisionDto.prototype, "reason", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(128),
    __metadata("design:type", String)
], ConversionDecisionDto.prototype, "existingClientId", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.ValidateNested)(),
    (0, class_transformer_1.Type)(() => ClientDetailsDto),
    __metadata("design:type", ClientDetailsDto)
], ConversionDecisionDto.prototype, "client", void 0);
//# sourceMappingURL=lead.dto.js.map