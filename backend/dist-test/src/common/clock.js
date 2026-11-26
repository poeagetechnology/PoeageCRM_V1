"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.Clock = void 0;
/** Injectable clock so due-time behaviour can be tested deterministically. */
class Clock {
    now() {
        return new Date();
    }
}
exports.Clock = Clock;
//# sourceMappingURL=clock.js.map