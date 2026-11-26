"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const bootstrap_1 = require("./bootstrap");
const logger_1 = require("./common/logger");
const config_1 = require("./config/config");
async function main() {
    const config = (0, config_1.loadConfig)();
    const app = await (0, bootstrap_1.createApp)(config);
    await app.listen(config.port);
    (0, logger_1.log)('info', 'api_listening', { port: config.port, emulators: config.usingEmulators });
}
main().catch((error) => {
    (0, logger_1.log)('error', 'api_start_failed', { error: (0, logger_1.describeError)(error) });
    process.exit(1);
});
//# sourceMappingURL=main.js.map