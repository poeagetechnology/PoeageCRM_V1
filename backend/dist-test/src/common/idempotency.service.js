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
exports.IdempotencyService = exports.IDEMPOTENCY_TTL_MS = void 0;
const common_1 = require("@nestjs/common");
const store_1 = require("../data/store");
const clock_1 = require("./clock");
const errors_1 = require("./errors");
const hash_1 = require("./hash");
const serialize_1 = require("./serialize");
const IN_PROGRESS_TIMEOUT_MS = 60_000;
exports.IDEMPOTENCY_TTL_MS = 7 * 86_400_000;
/**
 * Idempotency-Key support for retryable writes. The same key and payload return
 * the first response; the same key with a different payload is rejected.
 */
let IdempotencyService = class IdempotencyService {
    store;
    clock;
    constructor(store, clock) {
        this.store = store;
        this.clock = clock;
    }
    async run(actor, operation, key, payload, work) {
        if (!key)
            return work();
        if (!/^[A-Za-z0-9_.:-]{8,128}$/.test(key))
            throw (0, errors_1.invalid)('Idempotency-Key must be 8-128 letters, digits or _ . : - characters.');
        const ref = this.store.doc(actor.workspaceId, 'leadIdempotency', (0, hash_1.stableId)(actor.uid, operation, key));
        const requestHash = (0, hash_1.sha256)((0, hash_1.canonicalJson)(payload ?? null));
        const replay = await this.store.db.runTransaction(async (tx) => {
            const now = this.clock.now();
            const snap = await tx.get(ref);
            if (snap.exists) {
                if (snap.get('requestHash') !== requestHash) {
                    throw new errors_1.ApiError('IDEMPOTENCY_CONFLICT', 'This Idempotency-Key was already used with a different request.');
                }
                if (snap.get('state') === 'done')
                    return { response: snap.get('response') };
                if (now.getTime() - snap.get('startedAt').toMillis() < IN_PROGRESS_TIMEOUT_MS) {
                    throw new errors_1.ApiError('REQUEST_IN_PROGRESS', 'The original request is still being processed. Retry shortly.');
                }
            }
            tx.set(ref, {
                workspaceId: actor.workspaceId, operation, requestHash, state: 'in_progress',
                startedAt: (0, serialize_1.ts)(now), expiresAt: (0, serialize_1.ts)(new Date(now.getTime() + exports.IDEMPOTENCY_TTL_MS)),
            });
            return null;
        });
        if (replay)
            return JSON.parse(replay.response);
        let result;
        try {
            result = await work();
        }
        catch (error) {
            // A failed attempt releases the key so the caller can correct and retry.
            await ref.delete().catch(() => undefined);
            throw error;
        }
        await ref.update({ state: 'done', response: JSON.stringify(result ?? null) });
        return result;
    }
};
exports.IdempotencyService = IdempotencyService;
exports.IdempotencyService = IdempotencyService = __decorate([
    (0, common_1.Injectable)(),
    __metadata("design:paramtypes", [store_1.Store, clock_1.Clock])
], IdempotencyService);
//# sourceMappingURL=idempotency.service.js.map