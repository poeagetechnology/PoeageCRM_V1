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
exports.MergeDto = exports.DismissDuplicateDto = exports.DuplicateListDto = void 0;
const openapi = require("@nestjs/swagger");
const class_validator_1 = require("class-validator");
const lead_dto_1 = require("./lead.dto");
class DuplicateListDto extends lead_dto_1.PageQueryDto {
    status;
    static _OPENAPI_METADATA_FACTORY() {
        return { status: { required: false, enum: ["merged", "pending", "dismissed"], enum: ['pending', 'dismissed', 'merged'] } };
    }
}
exports.DuplicateListDto = DuplicateListDto;
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsIn)(['pending', 'dismissed', 'merged']),
    __metadata("design:type", String)
], DuplicateListDto.prototype, "status", void 0);
class DismissDuplicateDto {
    reason;
    static _OPENAPI_METADATA_FACTORY() {
        return { reason: { required: true, type: () => String, maxLength: 500 } };
    }
}
exports.DismissDuplicateDto = DismissDuplicateDto;
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(500),
    __metadata("design:type", String)
], DismissDuplicateDto.prototype, "reason", void 0);
class MergeDto {
    survivorId;
    survivorRevision;
    otherRevision;
    /** Fields whose value should come from the record being merged away. */
    useOtherFor;
    reason;
    static _OPENAPI_METADATA_FACTORY() {
        return { survivorId: { required: true, type: () => String, maxLength: 128 }, survivorRevision: { required: true, type: () => Number, minimum: 0 }, otherRevision: { required: true, type: () => Number, minimum: 0 }, useOtherFor: { required: false, type: () => [String], maxItems: 20 }, reason: { required: true, type: () => String, maxLength: 500 } };
    }
}
exports.MergeDto = MergeDto;
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(128),
    __metadata("design:type", String)
], MergeDto.prototype, "survivorId", void 0);
__decorate([
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(0),
    __metadata("design:type", Number)
], MergeDto.prototype, "survivorRevision", void 0);
__decorate([
    (0, class_validator_1.IsInt)(),
    (0, class_validator_1.Min)(0),
    __metadata("design:type", Number)
], MergeDto.prototype, "otherRevision", void 0);
__decorate([
    (0, class_validator_1.IsOptional)(),
    (0, class_validator_1.IsArray)(),
    (0, class_validator_1.ArrayMaxSize)(20),
    (0, class_validator_1.IsString)({ each: true }),
    __metadata("design:type", Array)
], MergeDto.prototype, "useOtherFor", void 0);
__decorate([
    (0, class_validator_1.IsString)(),
    (0, class_validator_1.IsNotEmpty)(),
    (0, class_validator_1.MaxLength)(500),
    __metadata("design:type", String)
], MergeDto.prototype, "reason", void 0);
//# sourceMappingURL=duplicates.dto.js.map