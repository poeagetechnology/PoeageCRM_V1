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
exports.IntakeController = void 0;
const openapi = require("@nestjs/swagger");
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const decorators_1 = require("../auth/decorators");
const intake_dto_1 = require("./intake.dto");
const intake_service_1 = require("./intake.service");
let IntakeController = class IntakeController {
    intake;
    constructor(intake) {
        this.intake = intake;
    }
    submit(formId, dto, req, origin, timestamp, signature) {
        return this.intake.submit(formId, dto, { origin, timestamp, signature, rawBody: req.rawBody });
    }
    list(actor) {
        return this.intake.listForms(actor);
    }
    create(actor, dto) {
        return this.intake.createForm(actor, dto);
    }
    update(actor, id, dto) {
        return this.intake.updateForm(actor, id, dto);
    }
};
exports.IntakeController = IntakeController;
__decorate([
    (0, common_1.Post)('intake/forms/:formId'),
    (0, common_1.HttpCode)(202),
    (0, decorators_1.RateLimit)('intakePerMinute'),
    (0, decorators_1.PublicEndpoint)({
        summary: 'Website, partner or signed-webhook submission',
        errors: ['NOT_FOUND', 'UNAUTHENTICATED', 'FORBIDDEN', 'PAYLOAD_TOO_LARGE'],
        response: '{received: true}. Signed forms send X-Poeage-Timestamp (unix seconds) and X-Poeage-Signature = hex HMAC-SHA256 of "<timestamp>.<raw body>". Redelivery of the same submission creates one lead.',
    }),
    (0, swagger_1.ApiHeader)({ name: 'X-Poeage-Timestamp', required: false }),
    (0, swagger_1.ApiHeader)({ name: 'X-Poeage-Signature', required: false }),
    openapi.ApiResponse({ status: 202 }),
    __param(0, (0, common_1.Param)('formId')),
    __param(1, (0, common_1.Body)()),
    __param(2, (0, common_1.Req)()),
    __param(3, (0, common_1.Headers)('origin')),
    __param(4, (0, common_1.Headers)('x-poeage-timestamp')),
    __param(5, (0, common_1.Headers)('x-poeage-signature')),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [String, intake_dto_1.IntakeSubmissionDto, Object, String, String, String]),
    __metadata("design:returntype", void 0)
], IntakeController.prototype, "submit", null);
__decorate([
    (0, common_1.Get)('intake-forms'),
    (0, decorators_1.Endpoint)({ summary: 'List intake forms', permission: 'intake.manage' }),
    openapi.ApiResponse({ status: 200 }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function]),
    __metadata("design:returntype", void 0)
], IntakeController.prototype, "list", null);
__decorate([
    (0, common_1.Post)('intake-forms'),
    (0, decorators_1.Endpoint)({ summary: 'Create a public or signed intake form (secret returned once)', permission: 'intake.manage' }),
    openapi.ApiResponse({ status: 201, type: Object }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, intake_dto_1.CreateIntakeFormDto]),
    __metadata("design:returntype", void 0)
], IntakeController.prototype, "create", null);
__decorate([
    (0, common_1.Patch)('intake-forms/:id'),
    (0, decorators_1.Endpoint)({ summary: 'Update, disable or rotate the secret of a form', permission: 'intake.manage', errors: ['NOT_FOUND'] }),
    openapi.ApiResponse({ status: 200, type: Object }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Param)('id')),
    __param(2, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, String, intake_dto_1.UpdateIntakeFormDto]),
    __metadata("design:returntype", void 0)
], IntakeController.prototype, "update", null);
exports.IntakeController = IntakeController = __decorate([
    (0, swagger_1.ApiTags)('Intake'),
    (0, common_1.Controller)(),
    __metadata("design:paramtypes", [intake_service_1.IntakeService])
], IntakeController);
//# sourceMappingURL=intake.controller.js.map