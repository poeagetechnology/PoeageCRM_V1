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
exports.UpdateIntakeFormDto = exports.CreateIntakeFormDto = exports.IntakeSubmissionDto = exports.IntakeConsentDto = void 0;
const openapi = require("@nestjs/swagger");
const class_transformer_1 = require("class-transformer");
const class_validator_1 = require("class-validator");
const lead_dto_1 = require("../leads/lead.dto");
const lead_types_1 = require("../leads/lead.types");
class IntakeConsentDto {
    accepted;
    channels;
    static _OPENAPI_METADATA_FACTORY() {
        return { accepted: { required: true, type: () => Boolean }, channels: { required: false, type: () => [Object], enum: ["email", "phone", "whatsapp"], isArray: true, enum: lead_types_1.CHANNELS, isArray: true, maxItems: 3 } };
    }
}
exports.IntakeConsentDto = IntakeConsentDto;
__decorate([
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], IntakeConsentDto.prototype, "accepted", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.ArrayMaxSize)(3),
    (0, class_validator_1.IsIn)(lead_types_1.CHANNELS, { each: true }),
    __metadata("design:type", Array)
], IntakeConsentDto.prototype, "channels", void 0);
/**
 * Public submission. Ownership, stage, score and workspace are deliberately not
 * accepted: unknown fields are rejected.
 */
class IntakeSubmissionDto {
    name;
    company;
    email;
    phone;
    website;
    industry;
    contactRole;
    serviceInterest;
    region;
    message;
    requestType;
    consent;
    /** Required by referral and partner forms. */
    permissionNoticeAcknowledged;
    /** Client-generated ID that makes redelivery safe. */
    submissionId;
    utm;
    /** Honeypot: humans never see or fill this field. */
    faxNumber;
    static _OPENAPI_METADATA_FACTORY() {
        return { name: { required: true, type: () => String, maxLength: 150 }, company: { required: true, type: () => String, maxLength: 150 }, email: { required: false, type: () => String, nullable: true, maxLength: 254, format: "email" }, phone: { required: false, type: () => String, nullable: true, pattern: "^\\+?[0-9()\\s.-]{6,30}$" }, website: { required: false, type: () => String, nullable: true, maxLength: 300 }, industry: { required: false, type: () => String, nullable: true, maxLength: 100 }, contactRole: { required: false, type: () => String, nullable: true, maxLength: 100 }, serviceInterest: { required: false, type: () => String, nullable: true, maxLength: 100 }, region: { required: false, type: () => String, nullable: true, maxLength: 100 }, message: { required: false, type: () => String, maxLength: 3000 }, requestType: { required: false, enum: ["enquiry", "demo", "quote"], enum: ['enquiry', 'demo', 'quote'] }, consent: { required: false, type: () => require("./intake.dto").IntakeConsentDto }, permissionNoticeAcknowledged: { required: false, type: () => Boolean }, submissionId: { required: false, type: () => String, pattern: "^[A-Za-z0-9_-]{8,100}$" }, utm: { required: false, type: "object", additionalProperties: { type: "string" } }, faxNumber: { required: false, type: () => String, maxLength: 200 } };
    }
}
exports.IntakeSubmissionDto = IntakeSubmissionDto;
__decorate([
    (0, class_transformer_1.Transform)(lead_dto_1.trim),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(150),
    __metadata("design:type", String)
], IntakeSubmissionDto.prototype, "name", void 0);
__decorate([
    (0, class_transformer_1.Transform)(lead_dto_1.trim),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(150),
    __metadata("design:type", String)
], IntakeSubmissionDto.prototype, "company", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(lead_dto_1.emptyToNull),
    (0, class_validator_1.IsEmail)(),
    (0, class_validator_1.MaxLength)(254),
    __metadata("design:type", Object)
], IntakeSubmissionDto.prototype, "email", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(lead_dto_1.emptyToNull),
    (0, class_validator_1.Matches)(/^\+?[0-9()\s.-]{6,30}$/, { message: 'phone must be a phone number' }),
    __metadata("design:type", Object)
], IntakeSubmissionDto.prototype, "phone", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(lead_dto_1.emptyToNull),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(300),
    __metadata("design:type", Object)
], IntakeSubmissionDto.prototype, "website", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(lead_dto_1.emptyToNull),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(100),
    __metadata("design:type", Object)
], IntakeSubmissionDto.prototype, "industry", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(lead_dto_1.emptyToNull),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(100),
    __metadata("design:type", Object)
], IntakeSubmissionDto.prototype, "contactRole", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(lead_dto_1.emptyToNull),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(100),
    __metadata("design:type", Object)
], IntakeSubmissionDto.prototype, "serviceInterest", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(lead_dto_1.emptyToNull),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(100),
    __metadata("design:type", Object)
], IntakeSubmissionDto.prototype, "region", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(3000),
    __metadata("design:type", String)
], IntakeSubmissionDto.prototype, "message", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(['enquiry', 'demo', 'quote']),
    __metadata("design:type", String)
], IntakeSubmissionDto.prototype, "requestType", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.ValidateNested)(),
    (0, class_transformer_1.Type)(() => IntakeConsentDto),
    __metadata("design:type", IntakeConsentDto
    /** Required by referral and partner forms. */
    )
], IntakeSubmissionDto.prototype, "consent", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], IntakeSubmissionDto.prototype, "permissionNoticeAcknowledged", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.Matches)(/^[A-Za-z0-9_-]{8,100}$/),
    __metadata("design:type", String)
], IntakeSubmissionDto.prototype, "submissionId", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsObject)(),
    __metadata("design:type", Object)
], IntakeSubmissionDto.prototype, "utm", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(200),
    __metadata("design:type", String)
], IntakeSubmissionDto.prototype, "faxNumber", void 0);
class CreateIntakeFormDto {
    name;
    mode;
    source;
    sourceDetail;
    campaignId;
    allowedOrigins;
    consentText;
    requireConsent;
    static _OPENAPI_METADATA_FACTORY() {
        return { name: { required: true, type: () => String, maxLength: 100 }, mode: { required: true, enum: ["public", "signed"], enum: ['public', 'signed'] }, source: { required: true, type: () => String, maxLength: 40 }, sourceDetail: { required: false, type: () => String, maxLength: 200 }, campaignId: { required: false, type: () => String, maxLength: 100 }, allowedOrigins: { required: false, type: () => [String], maxItems: 20 }, consentText: { required: false, type: () => String, maxLength: 1000 }, requireConsent: { required: false, type: () => Boolean } };
    }
}
exports.CreateIntakeFormDto = CreateIntakeFormDto;
__decorate([
    (0, class_transformer_1.Transform)(lead_dto_1.trim),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(100),
    __metadata("design:type", String)
], CreateIntakeFormDto.prototype, "name", void 0);
__decorate([
    (0, class_validator_1.IsIn)(['public', 'signed']),
    __metadata("design:type", String)
], CreateIntakeFormDto.prototype, "mode", void 0);
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(40),
    __metadata("design:type", String)
], CreateIntakeFormDto.prototype, "source", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(200),
    __metadata("design:type", String)
], CreateIntakeFormDto.prototype, "sourceDetail", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(100),
    __metadata("design:type", String)
], CreateIntakeFormDto.prototype, "campaignId", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.ArrayMaxSize)(20),
    (0, class_validator_1.IsString)({ each: true }),
    __metadata("design:type", Array)
], CreateIntakeFormDto.prototype, "allowedOrigins", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(1000),
    __metadata("design:type", String)
], CreateIntakeFormDto.prototype, "consentText", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], CreateIntakeFormDto.prototype, "requireConsent", void 0);
class UpdateIntakeFormDto {
    enabled;
    name;
    campaignId;
    allowedOrigins;
    consentText;
    requireConsent;
    rotateSecret;
    static _OPENAPI_METADATA_FACTORY() {
        return { enabled: { required: false, type: () => Boolean }, name: { required: false, type: () => String, maxLength: 100 }, campaignId: { required: false, type: () => String, maxLength: 100 }, allowedOrigins: { required: false, type: () => [String], maxItems: 20 }, consentText: { required: false, type: () => String, maxLength: 1000 }, requireConsent: { required: false, type: () => Boolean }, rotateSecret: { required: false, type: () => Boolean } };
    }
}
exports.UpdateIntakeFormDto = UpdateIntakeFormDto;
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], UpdateIntakeFormDto.prototype, "enabled", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_transformer_1.Transform)(lead_dto_1.trim),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(100),
    __metadata("design:type", String)
], UpdateIntakeFormDto.prototype, "name", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(100),
    __metadata("design:type", String)
], UpdateIntakeFormDto.prototype, "campaignId", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.ArrayMaxSize)(20),
    (0, class_validator_1.IsString)({ each: true }),
    __metadata("design:type", Array)
], UpdateIntakeFormDto.prototype, "allowedOrigins", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.MaxLength)(1000),
    __metadata("design:type", String)
], UpdateIntakeFormDto.prototype, "consentText", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], UpdateIntakeFormDto.prototype, "requireConsent", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], UpdateIntakeFormDto.prototype, "rotateSecret", void 0);
//# sourceMappingURL=intake.dto.js.map