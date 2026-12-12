// Creates one account per role in the Firebase project named by FIREBASE_PROJECT_ID.
//
//   node --env-file=../.env scripts/create-role-accounts.js --email you@yourdomain.com
//
// Accounts are named you+admin@yourdomain.com, you+hr@yourdomain.com, and so on.
// Options:
//   --workspace <id>  add the accounts to an existing workspace (skips admin creation
//                     unless that address is new); otherwise a new workspace is created
//   --name <name>     name for a new workspace
//   --out <file>      where to save the passwords (default: your home folder)
//
// Existing accounts are never modified. The script stops before creating anything
// if any target address is already registered.

const { randomBytes } = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { parseArgs } = require('node:util')
const { initializeApp, applicationDefault } = require('firebase-admin/app')
const { getAuth } = require('firebase-admin/auth')
const { getFirestore, FieldValue } = require('firebase-admin/firestore')

// "admin" is first: a new workspace takes the admin's user ID as its own ID.
const ROLES = ['admin', 'super_admin', 'project_manager', 'team_lead', 'sales_user', 'developer', 'hr', 'finance']

const newPassword = () => `${randomBytes(15).toString('base64url')}aA1!`

async function main() {
  const { values } = parseArgs({
    options: {
      email: { type: 'string' },
      workspace: { type: 'string' },
      name: { type: 'string', default: 'PoeageCRM' },
      out: { type: 'string' },
    },
  })

  const projectId = process.env.FIREBASE_PROJECT_ID
  if (!projectId) throw new Error('FIREBASE_PROJECT_ID is not set. Run with --env-file=../.env')

  const [local, domain, extra] = (values.email || '').trim().toLowerCase().split('@')
  if (!local || !domain || !domain.includes('.') || extra !== undefined) {
    throw new Error('Pass --email with a real mailbox you control, for example --email you@yourdomain.com')
  }

  const emulated = Boolean(process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST)
  if (!emulated) {
    const keyFile = process.env.GOOGLE_APPLICATION_CREDENTIALS
    if (keyFile && !fs.existsSync(keyFile)) throw new Error(`Service account key not found at ${keyFile}`)
  }
  console.log(`Target: ${projectId}${emulated ? ' (LOCAL EMULATOR)' : ' (LIVE)'}`)

  const app = initializeApp(emulated ? { projectId } : { projectId, credential: applicationDefault() })
  const auth = getAuth(app)
  const db = getFirestore(app)

  if (values.workspace && !(await db.collection('workspaces').doc(values.workspace).get()).exists) {
    throw new Error(`Workspace ${values.workspace} does not exist`)
  }

  const planned = []
  const taken = []
  for (const role of ROLES) {
    const email = `${local}+${role.replace(/_/g, '')}@${domain}`
    try {
      await auth.getUserByEmail(email)
      taken.push(email)
    } catch (error) {
      if (error.code !== 'auth/user-not-found') throw error
      planned.push({ role, email })
    }
  }
  if (taken.length) throw new Error(`Nothing was created. These accounts already exist:\n  ${taken.join('\n  ')}`)

  // The password file is opened first, and filled as each account is made,
  // so a failure partway through never loses a password.
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const out = path.resolve(values.out || path.join(os.homedir(), `poeagecrm-accounts-${stamp}.csv`))
  fs.writeFileSync(out, 'role,user_id,email,password\n', { flag: 'wx', mode: 0o600 })
  console.log(`Passwords are being saved to ${out}`)

  let workspaceId = values.workspace
  for (const { role, email } of planned) {
    const password = newPassword()
    const displayName = role.split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')
    const { uid } = await auth.createUser({ email, password, displayName, emailVerified: true })
    fs.appendFileSync(out, `${role},${uid},${email},${password}\n`)

    const batch = db.batch()
    if (!workspaceId) {
      workspaceId = uid
      batch.create(db.collection('workspaces').doc(workspaceId), {
        name: values.name,
        ownerId: uid,
        planId: 'starter',
        subscriptionStatus: 'active',
        billingCycle: 'monthly',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      })
    }
    batch.create(db.collection('workspaces').doc(workspaceId).collection('members').doc(uid), {
      userId: uid,
      role,
      joinedAt: FieldValue.serverTimestamp(),
    })
    batch.create(db.collection('users').doc(uid), {
      uid,
      email,
      displayName,
      workspaceId,
      role,
      createdAt: FieldValue.serverTimestamp(),
    })
    await batch.commit()
    console.log(`Created ${role}: ${email}`)
  }

  console.log(`Done. Workspace ID: ${workspaceId}`)
}

main().catch((error) => {
  console.error(error.message || error)
  process.exitCode = 1
})
