import { DynamicModule, Global, Module, Provider } from '@nestjs/common'
import type { Firestore } from 'firebase-admin/firestore'
import { AI_PROVIDER, createAiProvider } from './ai/ai.provider'
import { AuditService } from './audit/audit.service'
import { CHANNEL_ADAPTERS, defaultAdapters } from './comms/channel.adapter'
import { Clock } from './common/clock'
import { IdempotencyService } from './common/idempotency.service'
import { APP_CONFIG, AppConfig } from './config/config'
import { Store } from './data/store'
import { FIREBASE_AUTH, FIRESTORE, initFirebase } from './firebase/firebase'
import { SettingsService } from './settings/settings.service'
import { MembershipService } from './workspace/membership.service'

const SERVICES = [AuditService, IdempotencyService, SettingsService, MembershipService]

@Global()
@Module({})
export class CoreModule {
  static register(config: AppConfig, clock: Clock = new Clock()): DynamicModule {
    const firebase = initFirebase(config)
    const providers: Provider[] = [
      { provide: APP_CONFIG, useValue: config },
      { provide: FIRESTORE, useValue: firebase.db },
      { provide: FIREBASE_AUTH, useValue: firebase.auth },
      { provide: Clock, useValue: clock },
      { provide: Store, useFactory: (db: Firestore) => new Store(db), inject: [FIRESTORE] },
      { provide: AI_PROVIDER, useValue: createAiProvider(config) },
      // Register the approved email / WhatsApp provider adapters here.
      { provide: CHANNEL_ADAPTERS, useValue: defaultAdapters() },
      ...SERVICES,
    ]
    return { module: CoreModule, providers, exports: [APP_CONFIG, FIRESTORE, FIREBASE_AUTH, Clock, Store, AI_PROVIDER, CHANNEL_ADAPTERS, ...SERVICES] }
  }
}
