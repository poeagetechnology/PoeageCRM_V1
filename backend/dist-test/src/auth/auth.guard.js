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
exports.AuthGuard = void 0;
const common_1 = require("@nestjs/common");
const core_1 = require("@nestjs/core");
const errors_1 = require("../common/errors");
const logger_1 = require("../common/logger");
const config_1 = require("../config/config");
const firebase_1 = require("../firebase/firebase");
const membership_service_1 = require("../workspace/membership.service");
const decorators_1 = require("./decorators");
/**
 * Verifies the Firebase ID token, resolves current workspace membership from
 * server records, then enforces the route permission.
 */
let AuthGuard = class AuthGuard {
    reflector;
    auth;
    config;
    members;
    constructor(reflector, auth, config, members) {
        this.reflector = reflector;
        this.auth = auth;
        this.config = config;
        this.members = members;
    }
    async canActivate(context) {
        const targets = [context.getHandler(), context.getClass()];
        if (this.reflector.getAllAndOverride(decorators_1.IS_PUBLIC, targets))
            return true;
        const request = context.switchToHttp().getRequest();
        const match = /^Bearer ([A-Za-z0-9._-]+)$/.exec(String(request.headers.authorization ?? ''));
        if (!match)
            throw new errors_1.ApiError('UNAUTHENTICATED', 'Sign in to continue.');
        let decoded;
        try {
            decoded = await this.auth.verifyIdToken(match[1], this.config.checkRevokedTokens);
        }
        catch (error) {
            (0, logger_1.log)('warn', 'token_rejected', { requestId: request.requestId, reason: (0, logger_1.describeError)(error) });
            throw new errors_1.ApiError('UNAUTHENTICATED', 'Your session has expired or is invalid. Sign in again.');
        }
        const header = request.headers['x-workspace-id'];
        request.actor = await this.members.resolve({ uid: decoded.uid, email: decoded.email ?? '', name: decoded.name || decoded.email || decoded.uid }, typeof header === 'string' ? header : undefined);
        const permission = this.reflector.getAllAndOverride(decorators_1.REQUIRED_PERMISSION, targets);
        if (permission)
            request.actor.require(permission);
        return true;
    }
};
exports.AuthGuard = AuthGuard;
exports.AuthGuard = AuthGuard = __decorate([
    (0, common_1.Injectable)(),
    __param(1, (0, common_1.Inject)(firebase_1.FIREBASE_AUTH)),
    __param(2, (0, common_1.Inject)(config_1.APP_CONFIG)),
    __metadata("design:paramtypes", [core_1.Reflector, Function, Object, membership_service_1.MembershipService])
], AuthGuard);
//# sourceMappingURL=auth.guard.js.map