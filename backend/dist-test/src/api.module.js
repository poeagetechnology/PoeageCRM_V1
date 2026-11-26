"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var ApiModule_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.ApiModule = exports.ClientThrottlerGuard = void 0;
const common_1 = require("@nestjs/common");
const core_1 = require("@nestjs/core");
const throttler_1 = require("@nestjs/throttler");
const auth_guard_1 = require("./auth/auth.guard");
const exception_filter_1 = require("./common/exception.filter");
const core_module_1 = require("./core.module");
const health_controller_1 = require("./health/health.controller");
const intake_controller_1 = require("./intake/intake.controller");
const intake_service_1 = require("./intake/intake.service");
const leads_controller_1 = require("./leads/leads.controller");
const leads_module_1 = require("./leads/leads.module");
const settings_controller_1 = require("./settings/settings.controller");
let ClientThrottlerGuard = class ClientThrottlerGuard extends throttler_1.ThrottlerGuard {
    /** Per client address, and per public form so one form cannot exhaust another's budget. */
    async getTracker(req) {
        return `${req.ip}:${req.params?.formId ?? req.params?.integrationId ?? ''}`;
    }
};
exports.ClientThrottlerGuard = ClientThrottlerGuard;
exports.ClientThrottlerGuard = ClientThrottlerGuard = __decorate([
    (0, common_1.Injectable)()
], ClientThrottlerGuard);
let ApiModule = ApiModule_1 = class ApiModule {
    static register(config, clock) {
        return {
            module: ApiModule_1,
            imports: [
                core_module_1.CoreModule.register(config, clock),
                throttler_1.ThrottlerModule.forRoot({ throttlers: [{ ttl: 60_000, limit: config.rateLimits.defaultPerMinute }] }),
                leads_module_1.LeadsDomainModule,
            ],
            controllers: [health_controller_1.HealthController, settings_controller_1.SettingsController, leads_controller_1.LeadsController, leads_controller_1.FollowUpsController, leads_controller_1.DuplicatesController, intake_controller_1.IntakeController],
            providers: [
                intake_service_1.IntakeService,
                { provide: core_1.APP_GUARD, useClass: ClientThrottlerGuard },
                { provide: core_1.APP_GUARD, useClass: auth_guard_1.AuthGuard },
                { provide: core_1.APP_FILTER, useClass: exception_filter_1.ApiExceptionFilter },
            ],
        };
    }
};
exports.ApiModule = ApiModule;
exports.ApiModule = ApiModule = ApiModule_1 = __decorate([
    (0, common_1.Module)({})
], ApiModule);
//# sourceMappingURL=api.module.js.map