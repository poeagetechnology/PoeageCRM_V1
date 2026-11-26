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
exports.SettingsController = void 0;
const openapi = require("@nestjs/swagger");
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const decorators_1 = require("../auth/decorators");
const errors_1 = require("../common/errors");
const membership_service_1 = require("../workspace/membership.service");
const settings_dto_1 = require("./settings.dto");
const settings_service_1 = require("./settings.service");
let SettingsController = class SettingsController {
    settings;
    members;
    constructor(settings, members) {
        this.settings = settings;
        this.members = members;
    }
    async me(actor) {
        const workspace = await this.members.list(actor.workspaceId);
        return { ...actor.describe(), memberCount: workspace.length };
    }
    async get(actor) {
        if (!actor.can('lead.read') && !actor.can('settings.read'))
            throw (0, errors_1.forbidden)();
        const settings = await this.settings.get(actor.workspaceId);
        return actor.can('settings.edit') || actor.role === 'super_admin' && actor.can('settings.read')
            ? { ...settings, full: true }
            : { ...this.settings.publicView(settings), full: false };
    }
    async update(actor, dto) {
        return { ...(await this.settings.update(actor, dto.changes, dto.revision)), full: true };
    }
    async approve(actor, dto) {
        return { ...(await this.settings.approvePolicy(actor, dto.policy)), full: true };
    }
    async sources(actor) {
        return { items: await this.settings.sources(actor.workspaceId) };
    }
    async saveSources(actor, dto) {
        return { items: await this.settings.saveSources(actor, dto.sources) };
    }
    async listMembers(actor) {
        const [all, eligible] = await Promise.all([this.members.list(actor.workspaceId), this.members.eligibleOwners(actor.workspaceId)]);
        const eligibleIds = new Set(eligible.map((m) => m.uid));
        const showEmail = actor.can('settings.edit');
        return {
            items: all.map((m) => ({
                uid: m.uid, name: m.name, role: m.role, eligibleOwner: eligibleIds.has(m.uid), ...(showEmail ? { email: m.email } : {}),
            })),
        };
    }
};
exports.SettingsController = SettingsController;
__decorate([
    (0, common_1.Get)('auth/me'),
    (0, decorators_1.Endpoint)({ summary: 'Verified user, active workspace and effective permissions' }),
    openapi.ApiResponse({ status: 200 }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function]),
    __metadata("design:returntype", Promise)
], SettingsController.prototype, "me", null);
__decorate([
    (0, common_1.Get)('settings'),
    (0, decorators_1.Endpoint)({ summary: 'Lead settings (full for administrators, a safe subset otherwise)' }),
    openapi.ApiResponse({ status: 200, type: Object }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function]),
    __metadata("design:returntype", Promise)
], SettingsController.prototype, "get", null);
__decorate([
    (0, common_1.Patch)('settings'),
    (0, decorators_1.Endpoint)({ summary: 'Update settings sections', permission: 'settings.edit', errors: ['REVISION_CONFLICT'] }),
    openapi.ApiResponse({ status: 200 }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, settings_dto_1.UpdateSettingsDto]),
    __metadata("design:returntype", Promise)
], SettingsController.prototype, "update", null);
__decorate([
    (0, common_1.Post)('settings/policy-approvals'),
    (0, common_1.HttpCode)(200),
    (0, decorators_1.Endpoint)({ summary: 'Sign off a proposed policy', permission: 'settings.edit', scope: 'Workspace admins only.' }),
    openapi.ApiResponse({ status: 200 }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, settings_dto_1.ApprovePolicyDto]),
    __metadata("design:returntype", Promise)
], SettingsController.prototype, "approve", null);
__decorate([
    (0, common_1.Get)('settings/sources'),
    (0, decorators_1.Endpoint)({ summary: 'Configured lead sources', permission: 'lead.read' }),
    openapi.ApiResponse({ status: 200 }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function]),
    __metadata("design:returntype", Promise)
], SettingsController.prototype, "sources", null);
__decorate([
    (0, common_1.Put)('settings/sources'),
    (0, decorators_1.Endpoint)({ summary: 'Replace the source list (removed sources are deactivated)', permission: 'settings.edit' }),
    openapi.ApiResponse({ status: 200 }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __param(1, (0, common_1.Body)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function, settings_dto_1.SaveSourcesDto]),
    __metadata("design:returntype", Promise)
], SettingsController.prototype, "saveSources", null);
__decorate([
    (0, common_1.Get)('members'),
    (0, decorators_1.Endpoint)({ summary: 'Members and who may own leads', permission: 'lead.read' }),
    openapi.ApiResponse({ status: 200 }),
    __param(0, (0, decorators_1.CurrentActor)()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Function]),
    __metadata("design:returntype", Promise)
], SettingsController.prototype, "listMembers", null);
exports.SettingsController = SettingsController = __decorate([
    (0, swagger_1.ApiTags)('Session and settings'),
    (0, common_1.Controller)(),
    __metadata("design:paramtypes", [settings_service_1.SettingsService, membership_service_1.MembershipService])
], SettingsController);
//# sourceMappingURL=settings.controller.js.map