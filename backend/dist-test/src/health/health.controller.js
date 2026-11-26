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
exports.HealthController = void 0;
const openapi = require("@nestjs/swagger");
const common_1 = require("@nestjs/common");
const swagger_1 = require("@nestjs/swagger");
const throttler_1 = require("@nestjs/throttler");
const decorators_1 = require("../auth/decorators");
const errors_1 = require("../common/errors");
const logger_1 = require("../common/logger");
const store_1 = require("../data/store");
let HealthController = class HealthController {
    store;
    constructor(store) {
        this.store = store;
    }
    live() {
        return { status: 'ok' };
    }
    async ready() {
        try {
            await this.store.db.collection('_health').limit(1).get();
        }
        catch (error) {
            (0, logger_1.log)('error', 'readiness_failed', { error: (0, logger_1.describeError)(error) });
            throw new errors_1.ApiError('PROVIDER_UNAVAILABLE', 'The database is not reachable.');
        }
        return { status: 'ready' };
    }
};
exports.HealthController = HealthController;
__decorate([
    (0, common_1.Get)(),
    (0, decorators_1.PublicEndpoint)({ summary: 'Liveness' }),
    openapi.ApiResponse({ status: 200 }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", void 0)
], HealthController.prototype, "live", null);
__decorate([
    (0, common_1.Get)('ready'),
    (0, decorators_1.PublicEndpoint)({ summary: 'Readiness (checks the database)' }),
    openapi.ApiResponse({ status: 200 }),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Promise)
], HealthController.prototype, "ready", null);
exports.HealthController = HealthController = __decorate([
    (0, swagger_1.ApiTags)('Health'),
    (0, common_1.Controller)('health'),
    (0, throttler_1.SkipThrottle)(),
    __metadata("design:paramtypes", [store_1.Store])
], HealthController);
//# sourceMappingURL=health.controller.js.map