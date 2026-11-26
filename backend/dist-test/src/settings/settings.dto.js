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
exports.SaveSourcesDto = exports.SourceDto = exports.ApprovePolicyDto = exports.UpdateSettingsDto = void 0;
const openapi = require("@nestjs/swagger");
const class_transformer_1 = require("class-transformer");
const class_validator_1 = require("class-validator");
const settings_types_1 = require("./settings.types");
class UpdateSettingsDto {
    revision;
    /** Settings sections to change; each is validated against the settings schema. */
    changes;
    static _OPENAPI_METADATA_FACTORY() {
        return { revision: { required: true, type: () => Number, minimum: 0 }, changes: { required: true, type: () => Object } };
    }
}
exports.UpdateSettingsDto = UpdateSettingsDto;
__decorate([
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(0),
    __metadata("design:type", Number)
], UpdateSettingsDto.prototype, "revision", void 0);
__decorate([
    (0, class_validator_1.IsObject)(),
    __metadata("design:type", Object)
], UpdateSettingsDto.prototype, "changes", void 0);
class ApprovePolicyDto {
    policy;
    static _OPENAPI_METADATA_FACTORY() {
        return { policy: { required: true, enum: ["conversionAuthority", "onboardingDefaults", "teamVisibility", "slaCalendar", "retention", "supportAccess"], enum: settings_types_1.POLICY_KEYS } };
    }
}
exports.ApprovePolicyDto = ApprovePolicyDto;
__decorate([
    (0, class_validator_1.IsIn)(settings_types_1.POLICY_KEYS),
    __metadata("design:type", String)
], ApprovePolicyDto.prototype, "policy", void 0);
class SourceDto {
    id;
    label;
    type;
    active;
    static _OPENAPI_METADATA_FACTORY() {
        return { id: { required: true, type: () => String, maxLength: 40 }, label: { required: true, type: () => String, maxLength: 60 }, type: { required: true, type: () => String, maxLength: 40 }, active: { required: true, type: () => Boolean } };
    }
}
exports.SourceDto = SourceDto;
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(40),
    __metadata("design:type", String)
], SourceDto.prototype, "id", void 0);
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(60),
    __metadata("design:type", String)
], SourceDto.prototype, "label", void 0);
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(40),
    __metadata("design:type", String)
], SourceDto.prototype, "type", void 0);
__decorate([
    (0, class_validator_1.IsBoolean)(),
    __metadata("design:type", Boolean)
], SourceDto.prototype, "active", void 0);
class SaveSourcesDto {
    sources;
    static _OPENAPI_METADATA_FACTORY() {
        return { sources: { required: true, type: () => [require("./settings.dto").SourceDto], maxItems: 100 } };
    }
}
exports.SaveSourcesDto = SaveSourcesDto;
__decorate([
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.ArrayMaxSize)(100),
    (0, class_validator_1.ValidateNested)({ each: true }),
    (0, class_transformer_1.Type)(() => SourceDto),
    __metadata("design:type", Array)
], SaveSourcesDto.prototype, "sources", void 0);
//# sourceMappingURL=settings.dto.js.map