# AI Initiative Prioritization Portal (Approver)

A multi-tenant platform for submitting, evaluating, scoring, and deciding on initiatives.  
The product UI is **Mosaic**: configurable gated workflows, capability-based roles, published scoring, and optional AI-assisted analysis so organizations can prioritize demand consistently.

## What It Provides

- Capability-based roles for requesters, gate evaluators/validators, CIO decision-makers, and admins
- Configurable intake (routing lists, form fields, attachments) and a gated case lifecycle
- Task-first work queues with SLA tracking, send-back, and scoped rework
- Published scoring: value, effort, and financial inputs → priority score and bands (`R1`, `R2`, `P1`–`P4`)
- CIO desk, ranked approved portfolio, and role-scoped analytics
- Admin settings for users, roles, tasks/SLAs, scoring, Gate 1, calendar, notifications, and retention
- Invites, in-app notifications, decision-record PDFs, and an organization audit trail
- Optional AI-assisted analysis and vector grounding (disabled unless configured)

### Case workflow

```
Draft → Solution Clearance → Gate 1 Validation → Gate 2 Assessment
  → Gate 2 Validation → CIO Review → Approved | Rejected
```

Rework can return a section to the requester or an evaluator without restarting the case. Global rank is assigned only when a case is approved.

## Tech Stack

- Frontend: React, TypeScript, Vite, Tailwind CSS
- Backend: Node.js, Express
- Database: MongoDB
- Auth: JWT in an httpOnly cookie; directory (AD) login in production; email/password in local development
- Jobs: Agenda (SLA sweeps, retention)
- AI/Vector (optional): Azure OpenAI, Weaviate
- Deployment: Docker, Dokploy

## Quick Start (Local Development)

### Prerequisites

- Node.js 18+
- MongoDB
- Docker (recommended for deployment workflows)

### Setup

```bash
# 1) Install backend dependencies
cd backend && npm install

# 2) Install frontend dependencies
cd ../frontend && npm install

# 3) Configure environment variables
#    backend/.env  and  frontend/.env  (see examples below)

# 4) Start backend
cd ../backend && npm run dev

# 5) Start frontend (new terminal)
cd frontend && npm run dev
```

Backend listens on `PORT` (set `5000` locally so it matches the frontend default). The Vite app runs at `http://localhost:5173`.

**Minimal `backend/.env`:**

```env
PORT=5000
NODE_ENV=development
MONGO_URI=mongodb://localhost:27017/approver
JWT_SECRET=change-me-to-a-long-random-string
FRONTEND_URL=http://localhost:5173
```

`JWT_SECRET` is required; the API will not start without it. Email/password login is enabled in development by default.

**Minimal `frontend/.env`:**

```env
VITE_API_BASE_URL=http://localhost:5000/api
VITE_PROD=false
```

`VITE_PROD=false` keeps email/password login available locally. Production builds use directory (AD) login unless email/password is explicitly enabled on the backend.

Optional AI and vector features need additional keys (`AZURE_OPENAI_*`, `USE_WEAVIATE`, `WEAVIATE_URL`). The app runs without them. Promote an existing user with `npm run promote:super-admin -- user@company.com` or `npm run promote:org-admin -- user@company.com` from `backend/`.

## Project Structure

- `frontend/` — Mosaic React SPA (intake, work queue, CIO desk, portfolio, settings)
- `backend/` — Express API, auth, case workflow, scoring, governance, and jobs
- `docs/` — Setup, architecture, API, deployment, and troubleshooting
- `plan/` — Design notes and scoring/workflow planning docs

## Documentation

For full setup guides, FAQ, architecture details, Mosaic v2 APIs, deployment instructions, and troubleshooting, see:  
[`docs/README.md`](./docs/README.md)

- [API reference](./docs/api/README.md)
- [Deployment](./docs/deployment/README.md)
- [Mosaic v2 frontend handoff](./docs/MOSAIC_V2_FRONTEND_HANDOFF.md)
- [Troubleshooting](./docs/troubleshooting/README.md)
- [External AD auth env](./backend/EXTERNAL_AUTH_ENV.md)
- [Security env (sessions, CORS, rate limits)](./backend/NEW_SECURITY_ENV.md)

## Contributing

1. Follow the existing code style and structure.
2. Add or update tests when changing behavior.
3. Update documentation when features/configuration change.
4. Open a pull request for review.
