"use strict";
var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.LeadsDomainModule = exports.LEAD_PROVIDERS = void 0;
const common_1 = require("@nestjs/common");
const assignment_service_1 = require("./assignment.service");
const conversion_service_1 = require("./conversion.service");
const duplicates_service_1 = require("./duplicates.service");
const engagement_service_1 = require("./engagement.service");
const leads_service_1 = require("./leads.service");
exports.LEAD_PROVIDERS = [leads_service_1.LeadsService, engagement_service_1.EngagementService, conversion_service_1.ConversionService, duplicates_service_1.DuplicatesService, assignment_service_1.AssignmentService];
let LeadsDomainModule = class LeadsDomainModule {
};
exports.LeadsDomainModule = LeadsDomainModule;
exports.LeadsDomainModule = LeadsDomainModule = __decorate([
    (0, common_1.Module)({
        providers: exports.LEAD_PROVIDERS,
        exports: exports.LEAD_PROVIDERS,
    })
], LeadsDomainModule);
//# sourceMappingURL=leads.module.js.map