# MySQL Admin

A modern phpMyAdmin replacement for MySQL and MariaDB, built with Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui and React Query.

## Status

| Module | Backend | UI |
|---|---|---|
| 1. Connection management | ✅ | ✅ Connect form + database picker |
| 2. Query runner | ✅ Streaming `/api/query` + cancel action | ⏳ Editor/result grid pending |
| 3. Table explorer | ✅ | ✅ Sidebar, browse (filter/sort/paginate), structure |
| 4. Schema editor | ⏳ | ⏳ |
| 5. Import / export | ⏳ | ⏳ |

## Getting started (local)

Requires Node.js 20.9+ (22 recommended).

```powershell
npm install
Copy-Item .env.example .env.local
# edit .env.local and set SESSION_SECRET
npm run dev
```

Open http://localhost:3000 and connect to your MySQL/MariaDB server.

## Docker

```powershell
Copy-Item .env.example .env
# set SESSION_SECRET (and ALLOWED_DB_HOSTS for your servers)
docker compose up --build
```

The compose file includes an optional MySQL 8.4 container reachable from the app as host `mysql` (user `root`, password from `MYSQL_ROOT_PASSWORD`, default `rootpass`).

## Architecture notes

- **Credentials** are sealed with AES-256-GCM into an httpOnly, `SameSite=Strict` cookie. The browser never sees the password after login.
- **Connections**: `mysql2` pools per credential set (HMAC-keyed, LRU + idle eviction). The selected database lives in the URL (`/db/[database]`), so each tab is independent.
- **SSRF guard**: `ALLOWED_DB_HOSTS` must list permitted DB hosts in production.
- **Query runner**: each run uses a dedicated connection (so raw-SQL session state never leaks into the pool), streams NDJSON with heartbeats, and enforces timeouts/cancel via `KILL QUERY`.
- **Table explorer**: metadata from `information_schema`; rows via a GET route + React Query; deferred-join pagination for deep pages; capped counts; per-statement server-side timeouts (MySQL hint / MariaDB `SET STATEMENT`).
- Next.js 16: request interception lives in `proxy.ts` (formerly `middleware.ts`).

## Project layout

```
app/
  actions/            Server Actions (connect, disconnect, cancel query)
  api/query/          Streaming query runner
  api/db/.../rows/    Table explorer row data
  connect/            Connect + database picker page
  (app)/db/[database] Explorer layout, table pages
components/
  connection/         Connect form, database picker
  explorer/           Sidebar, data browser, filters, structure view
  ui/                 shadcn/ui components
hooks/                React Query + URL state hooks
lib/
  auth/               Session cookie sealing
  db/                 Pools, connection helper, dialect, host policy
  explorer/           Metadata + row queries
  query/              Statement splitter, executor, registry
```
