# EcoTrack

Smart waste collection and recycling management platform.

> **Current Status:** Milestone 0 (Project Foundation) — clean, independently runnable frontend dashboard shell and backend Express + SQLite API ready for incremental feature milestones.

## Tech Stack

- **Frontend:** React 19, Vite, JavaScript, Tailwind CSS v4, Lucide React, Recharts (installed for upcoming analytics)
- **Backend:** Node.js, Express.js, SQLite (`better-sqlite3`), `dotenv`, `cors`
- **Maps (planned):** Leaflet + OpenStreetMap in a later milestone

## Project Structure

```text
ecotrack/
├── .gitignore
├── README.md
├── backend/
│   ├── .env.example
│   ├── package.json
│   ├── data/                      # SQLite database files (gitignored)
│   └── src/
│       ├── app.js                 # Express app, middleware, routes, error handlers
│       ├── server.js              # Entry point, DB init, graceful shutdown
│       ├── config/env.js          # Environment configuration loader
│       ├── db/
│       │   ├── connection.js      # better-sqlite3 setup (WAL mode, FK ON)
│       │   ├── schema.js          # Initial 5-table schema foundation
│       │   └── index.js           # Schema init & database health check
│       ├── middleware/
│       │   ├── errorHandler.js    # Centralized error & 404 handlers
│       │   └── requestLogger.js   # Clean HTTP request logging (dev only)
│       ├── controllers/
│       │   └── healthController.js
│       └── routes/
│           ├── healthRoutes.js
│           └── index.js
└── frontend/
    ├── .env.example
    ├── index.html
    ├── package.json
    ├── vite.config.js             # Includes /api proxy to localhost:5000
    └── src/
        ├── main.jsx
        ├── App.jsx
        ├── config/navigation.js   # Sidebar placeholders & sample card data
        ├── services/api.js        # Backend API client (health check)
        ├── styles/index.css       # Tailwind v4 + Forest/Emerald theme tokens
        ├── components/
        │   ├── common/            # Logo, StatusBadge, ApiStatusCard
        │   └── dashboard/         # StatCard, ActivityFeed, PlaceholderPanel
        ├── layouts/               # DashboardLayout, Sidebar, Topbar
        └── pages/                 # OverviewPage
```

## Initial Database Schema

SQLite runs with `PRAGMA journal_mode = WAL;` and `PRAGMA foreign_keys = ON;`.

Tables created on startup (foundation only, no business logic yet):
- `users`
- `facilities`
- `waste_reports`
- `collection_records`
- `notifications`

## Setup & Running Locally

Frontend and backend run independently in two terminals.

### 1. Backend

```bash
cd backend
cp .env.example .env   # if not already created
npm install
npm install-scripts approve better-sqlite3 && npm rebuild better-sqlite3  # if npm blocks native install scripts
npm run seed:staff     # provisions demo Admin and Collector accounts
npm run dev            # starts on http://localhost:5000
```

Verify health:

```bash
curl http://localhost:5000/api/health
```

### Demo staff accounts (M1)

Provisioned via `npm run seed:staff` (override defaults using `STAFF_ADMIN_*` / `STAFF_COLLECTOR_*` env vars):
- **Admin:** `admin@ecotrack.local` / `AdminDemo123!`
- **Collector:** `collector@ecotrack.local` / `CollectorDemo123!`

Public registration (`POST /api/auth/register`) is restricted to **citizen** accounts only.

### 2. Frontend

```bash
cd frontend
cp .env.example .env   # if not already created
npm install
npm run dev            # starts on http://localhost:5173
```

Production build:

```bash
cd frontend
npm run build
```

## Environment Variables

### `backend/.env`
| Variable | Default | Description |
| --- | --- | --- |
| `NODE_ENV` | `development` | Runtime mode (`development` / `production`) |
| `PORT` | `5000` | Express server port |
| `APP_NAME` | `EcoTrack` | Application name reported by `/api/health` |
| `CORS_ORIGINS` | `http://localhost:5173,http://127.0.0.1:5173` | Comma-separated allowed browser origins |
| `DB_PATH` | `./data/ecotrack.db` | SQLite database file path |

### `frontend/.env`
| Variable | Default | Description |
| --- | --- | --- |
| `VITE_API_BASE_URL` | `http://localhost:5000` | Base URL for backend API calls (leave empty to use Vite's `/api` proxy) |
| `VITE_APP_NAME` | `EcoTrack` | Display application name |

## Milestone 0 Scope Boundaries

Not implemented yet by design:
- Authentication & user registration
- Citizen waste reporting workflows
- Collector assignment & QR verification
- Real notifications & advanced analytics
- External municipal integrations
# EcoTrack
