"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var CoreModule_1;
Object.defineProperty(exports, "__esModule", { value: true });
exports.CoreModule = void 0;
const common_1 = require("@nestjs/common");
const audit_service_1 = require("./audit/audit.service");
const clock_1 = require("./common/clock");
const idempotency_service_1 = require("./common/idempotency.service");
const config_1 = require("./config/config");
const store_1 = require("./data/store");
const firebase_1 = require("./firebase/firebase");
const settings_service_1 = require("./settings/settings.service");
const membership_service_1 = require("./workspace/membership.service");
const SERVICES = [audit_service_1.AuditService, idempotency_service_1.IdempotencyService, settings_service_1.SettingsService, membership_service_1.MembershipService];
let CoreModule = CoreModule_1 = class CoreModule {
    static register(config, clock = new clock_1.Clock()) {
        const firebase = (0, firebase_1.initFirebase)(config);
        const providers = [
            { provide: config_1.APP_CONFIG, useValue: config },
            { provide: firebase_1.FIRESTORE, useValue: firebase.db },
            { provide: firebase_1.FIREBASE_AUTH, useValue: firebase.auth },
            { provide: clock_1.Clock, useValue: clock },
            { provide: store_1.Store, useFactory: (db) => new store_1.Store(db), inject: [firebase_1.FIRESTORE] },
            ...SERVICES,
        ];
        return { module: CoreModule_1, providers, exports: [config_1.APP_CONFIG, firebase_1.FIRESTORE, firebase_1.FIREBASE_AUTH, clock_1.Clock, store_1.Store, ...SERVICES] };
    }
};
exports.CoreModule = CoreModule;
exports.CoreModule = CoreModule = CoreModule_1 = __decorate([
    (0, common_1.Global)(),
    (0, common_1.Module)({})
], CoreModule);
//# sourceMappingURL=core.module.js.map