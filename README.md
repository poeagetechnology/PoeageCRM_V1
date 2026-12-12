# PoeageCRM

A full-scale, dark-themed CRM built with **React 18 + TypeScript + Tailwind CSS + Firebase**.

---

## Features

| Module | Features |
|--------|----------|
| **Auth** | Email/password sign-in & sign-up, Firebase Auth, protected routes |
| **Dashboard** | KPI stats, revenue chart, task breakdown pie, recent projects & tasks |
| **Clients** | Full CRUD, status/stage badges, search/filter, detail page with contacts & linked projects |
| **Contacts** | Per-client contacts with primary flag |
| **Workspaces** | Company workspaces, email-verified invitations, role-aware employee and payroll access |
| **Projects** | Full CRUD, Kanban board, table view, progress tracking, budget |
| **Tasks** | Global Kanban + Table views, per-project tasks, priority & status filters |
| **Billing** | Workspace-scoped invoices, printable invoice records, payment status tracking |
| **Subscriptions** | Workspace plan requests and recurring client plans with transactional draft-invoice generation |
| **Employees** | Card + Table views, department filter, role/salary management |
| **Payroll** | Pay records, auto net pay calculator, status tracking, summary stats |

---

## Quick Start

### 1. Install dependencies

```bash
npm install
```

### 2. Configure Firebase

1. Go to [Firebase Console](https://console.firebase.google.com/)
2. Create a new project (or use an existing one)
3. Enable **Authentication** → Email/Password
4. Enable **Firestore Database** → Start in test mode (or locked mode, then add rules)
5. Enable **Storage** (optional for file uploads) in Firebase Console → Storage

6. Copy `.env.example` to `.env` in the project root. It is the only env file, used by both the frontend and the backend.

```powershell
Copy-Item .env.example .env
```

7. Fill in the values. Only names starting with `VITE_` reach the browser. The Firebase web config uses the `VITE_FIREBASE_*` names.

8. `.env` is in `.gitignore`. Never commit it.

9. In Firebase Authentication settings, add your app's domains to **Authorized domains**. Workspace invitations require invitees to verify their email before joining.

### 3. Deploy Firestore Rules

```bash
npm install -g firebase-tools
firebase login
firebase init firestore
firebase deploy --only firestore:rules,firestore:indexes
```

Publish the rules again whenever `firestore.rules` changes; deploying the web app does not publish them.

Who can see what:

- **Attendance:** everyone records their own. Admin and HR manage everyone's; finance can read it.
- **Messages:** only the two people in a conversation can read it.
- **Salaries and deduction rules:** admin, HR and finance.

The included Firestore rules scope CRM records to a company workspace. Existing records from earlier versions that do not have a `workspaceId` will not be visible under these rules. Verify their ownership and migrate them before deploying the rules to an existing production database.

### Subscription behavior

The workspace starts on **Starter (Free)**. The paid workspace tiers are **Growth (₹999/month)**, **Business (₹1,999/month)**, **Professional (₹3,999/month)**, and **Enterprise (custom pricing)**. Until a payment provider and trusted server-side checkout/webhook are configured, paid plan selections are recorded as pending requests and do not activate paid access or charge a customer.

Recurring client plans are stored in Firestore. Generating an invoice is a manual action that atomically creates a draft invoice and advances the next billing date. It does not automatically email invoices, collect payment, or run on a schedule.

### 3.1 Firebase CLI troubleshooting

- If you see:
  - `DeprecationWarning: The \'punycode\' module is deprecated.`
  - This is a Node/Firebase CLI warning, not a blocking issue. Continue with `firebase login`.

- If you see the Gemini opt-in prompt:
  - `The Firebase CLI’s MCP server feature can optionally make use of Gemini in Firebase...`
  - Answer `n` to skip (recommended for CI and local dev). Example:

  ```bash
  (y/n) n
  ```

- If `firebase login` throws `An unexpected error has occurred`:
  - Run `firebase logout` then `firebase login` again.
  - Ensure Node version is supported (>=14, <=22 for CLI).
  - Try `npm install -g firebase-tools@latest`.

### 4. Run development server

```bash
npm run dev
```

Visit [http://localhost:5173](http://localhost:5173) and create your first account.

Leads and notifications also need the backend. In a second terminal, run `npm install --prefix backend` once, then `npm run dev:api`.

---

## Project Structure

```
src/
├── components/
│   ├── ui/            # Reusable UI primitives (Button, Input, Modal, etc.)
│   ├── AppLayout.tsx  # Sidebar + main layout
│   └── Sidebar.tsx    # Navigation sidebar
├── features/
│   ├── auth/          # SignIn, SignUp pages
│   ├── dashboard/     # Dashboard with charts
│   ├── clients/       # Clients list + detail pages
│   ├── projects/      # Projects list + detail + kanban
│   ├── tasks/         # Global tasks kanban + table
│   ├── employees/     # Employee directory
│   └── payroll/       # Payroll management
├── hooks/
│   └── useAuthStore.ts  # Zustand auth state
├── lib/
│   ├── firebase.ts    # Firebase initialization
│   └── utils.ts       # Helpers, formatters, color maps
├── routes/
│   └── PrivateRoute.tsx
├── services/
│   ├── authService.ts       # Auth operations
│   └── firestoreService.ts  # Generic CRUD factory
├── styles/
│   └── globals.css
└── types/
    └── index.ts       # All TypeScript interfaces
```

---

## Tech Stack

- **React 18** + TypeScript
- **Tailwind CSS** — dark design system with custom tokens
- **Firebase** — Auth + Firestore (no backend required)
- **React Router v6** — file-based routing with protected routes
- **Zustand** — lightweight auth state management
- **React Hook Form** — form handling + validation
- **Recharts** — dashboard charts
- **TanStack Query** — server state management
- **Lucide React** — icon library
- **date-fns** — date formatting

---

## Deployment

### Vercel (web app and API)

Connect the GitHub repository to Vercel and leave **Root Directory** empty. `vercel.json` builds the web app and serves the API from `/api/v1` on the same address. Each push to `main` deploys.

1. In Vercel, open **Settings → Environment Variables** and add `FIREBASE_SERVICE_ACCOUNT` with the whole content of the Firebase service-account key file. Redeploy.
2. Create the database indexes: `firebase deploy --only firestore:indexes`.

Background jobs (imports, emails, reminders) run after requests that change data, about once a minute while the app is in use, and once a day from a Vercel cron.

### Firebase Hosting
```bash
npm run build
firebase init hosting
firebase deploy
```

---

## Roadmap (Next Phases)

- [ ] Time tracking (timers + time entries per task)
- [ ] Invoice generation (PDF export)
- [ ] Payslip PDF download
- [ ] Notifications system
- [ ] Role-based access control (granular)
- [ ] Gantt chart for projects
- [ ] Email integrations
- [ ] Mobile PWA

---

## License

MIT — free to use and extend for your business.
