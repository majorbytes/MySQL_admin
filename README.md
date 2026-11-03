# MySQL Admin

A modern phpMyAdmin replacement for MySQL and MariaDB, built with Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui and React Query.

## Status

| Module | Backend | UI |
|---|---|---|
| 1. Connection management | ✅ | ✅ Connect form → server home |
| 2. Query runner | ✅ Streaming `/api/query` + cancel action | ✅ SQL editor (autocomplete, Ctrl+Enter, run selection), streamed results, cancel, destructive-statement confirm, history |
| 3. Table explorer | ✅ | ✅ Navigation tree, phpMyAdmin-style Browse (Edit/Copy/Delete links, page/rows/sort-by-key bar), Search (query by example), structure |
| 4. Schema editor | ✅ `alterTableAction` (structured ops → DDL, lock-wait timeout) | ✅ Add/edit/drop columns, add/drop indexes, add primary key, live SQL preview, ALGORITHM/LOCK |
| 5. Import / export | ✅ Streaming export (`/api/export`), upload-then-run import with NDJSON progress | ✅ Server / database / table Export and Import tabs (SQL & CSV, mapping preview, progress, cancel; table export can use the Browse filters) |
| Operations | ✅ `app/actions/server.ts`, `app/actions/tables.ts` (validated names → DDL) | ✅ Create, rename, copy and drop databases; create table, rename/move/copy/empty/drop table, table options, maintenance, kill process |
| Server pages | ✅ `lib/server/info.ts` | ✅ Server info, Databases, Status, Processes, Variables, User accounts (read-only) |
| Row editing | ✅ `app/actions/rows.ts` (prepared statements, optimistic conflict check) | ✅ Insert / edit / duplicate / delete in Browse (tables with a primary key) |

## Settings

All settings live in a `.env` file in the project root (copy `.env.example`):

| Setting | Default | Purpose |
|---|---|---|
| `APP_PORT` | `3000` | Port the web app listens on (dev, `npm start` and Docker) |
| `APP_HOST` | `0.0.0.0` | Interface to bind for `npm start`/`npm run dev` (`127.0.0.1` behind a reverse proxy) |
| `SESSION_SECRET` | — | **Required.** 32+ random chars; encrypts the credential cookie (`openssl rand -base64 48`) |
| `ALLOWED_DB_HOSTS` | — | **Required in production.** Comma-separated DB hosts users may connect to |
| `INSECURE_COOKIES` | `false` | Set `true` only if you browse the app over plain `http://` (no TLS) |
| `MAX_IMPORT_MB` | `1024` | Largest file accepted by Import |
| `UPLOAD_DIR` | system temp dir | Where uploads wait until they're imported (deleted afterwards, or after 1 hour) |

Real environment variables (e.g. from systemd) override values in `.env`.

## Local development (Windows / PowerShell)

Requires Node.js 20.12+ (22 recommended).

```powershell
npm install
Copy-Item .env.example .env
# edit .env: set SESSION_SECRET (and APP_PORT if 3000 is taken)
npm run dev
```

## Deploying on a Linux server

### 1. One-time: give the server read access to the private repo

Use a read-only **deploy key** (scoped to this one repo; nothing else on your GitHub account is exposed):

```bash
ssh-keygen -t ed25519 -C "mysql-admin deploy" -f ~/.ssh/mysql_admin_deploy -N ""
cat ~/.ssh/mysql_admin_deploy.pub
```

Copy the printed key into GitHub → repo **Settings → Deploy keys → Add deploy key** (leave "Allow write access" unchecked). Then tell SSH to use it for GitHub:

```bash
cat >> ~/.ssh/config <<'CFG'
Host github.com
  IdentityFile ~/.ssh/mysql_admin_deploy
  IdentitiesOnly yes
CFG
ssh -T git@github.com   # should greet you with "...successfully authenticated"
```

### 2. Clone and configure

```bash
sudo mkdir -p /opt/MySQL_admin && sudo chown "$USER" /opt/MySQL_admin
git clone git@github.com:majorbytes/MySQL_admin.git /opt/MySQL_admin
cd /opt/MySQL_admin
cp .env.example .env
sed -i "s|^SESSION_SECRET=.*|SESSION_SECRET=$(openssl rand -base64 48)|" .env
nano .env   # set APP_PORT, ALLOWED_DB_HOSTS, INSECURE_COOKIES
chmod 600 .env
```

### 3a. Run with Docker (recommended)

```bash
docker compose up -d --build
docker compose logs -f app
```

For a MySQL server on the **same machine**, put `host.docker.internal` in `ALLOWED_DB_HOSTS` and connect to that host name from the login form. MySQL must listen on more than `127.0.0.1` (`bind-address` in `mysqld.cnf`) and the DB user must be allowed from the Docker network (e.g. `'user'@'172.%'`).

Optional throwaway test database: `docker compose --profile devdb up -d` (host `mysql`, user `root`, password `rootpass`).

### 3b. Run without Docker (Node.js 20.12+ + systemd)

```bash
npm ci
npm run build
npm start          # quick test; Ctrl+C to stop
```

Run it as a service:

```bash
sudo useradd --system --home /opt/MySQL_admin --shell /usr/sbin/nologin mysqladmin
sudo chown -R mysqladmin:mysqladmin /opt/MySQL_admin
sudo cp deploy/mysql-admin.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now mysql-admin
journalctl -u mysql-admin -f
```

### Updating to the latest version

```bash
cd /opt/MySQL_admin
git pull
# Docker:
docker compose up -d --build
# or systemd:
npm ci && npm run build && sudo systemctl restart mysql-admin
```

(With the systemd setup, run git/npm as the `mysqladmin` user, e.g. `sudo -u mysqladmin git pull`, or re-run the `chown` afterwards.)

### Firewall / HTTPS

Open the port if needed (`sudo ufw allow 3000/tcp`, using your `APP_PORT`). This app handles database passwords, so for anything beyond a trusted LAN put it behind a TLS reverse proxy (nginx/Caddy) and set `APP_HOST=127.0.0.1`. For nginx, disable buffering on `/api/query`, `/api/export` and `/api/import/run` (`proxy_buffering off;`) so results, downloads and import progress stream, and raise `client_max_body_size` (default 1 MB) to at least your `MAX_IMPORT_MB` or imports fail with 413.

## Architecture notes

- **Credentials** are sealed with AES-256-GCM into an httpOnly, `SameSite=Strict` cookie. The browser never sees the password after login.
- **Connections**: `mysql2` pools per credential set (HMAC-keyed, LRU + idle eviction). The selected database lives in the URL (`/db/[database]`), so each tab is independent.
- **SSRF guard**: `ALLOWED_DB_HOSTS` must list permitted DB hosts in production.
- **Query runner**: each run uses a dedicated connection (so raw-SQL session state never leaks into the pool), streams NDJSON with heartbeats, and enforces timeouts/cancel via `KILL QUERY`.
- **Table explorer**: metadata from `information_schema`; rows via a GET route + React Query; deferred-join pagination for deep pages; capped counts; per-statement server-side timeouts (MySQL hint / MariaDB `SET STATEMENT`).
- **Schema editor**: the browser sends structured operations, never raw DDL; the server validates them against the live schema and builds the `ALTER TABLE` with the same pure builder the preview uses (`lib/schema/ddl.ts`). `CHANGE COLUMN` restates every attribute (default, collation, `ON UPDATE`, comment) so renames don't silently drop them. DDL runs with `lock_wait_timeout = 10` so it fails fast instead of queueing behind open transactions.
- **Layout (phpMyAdmin workflow)**: a resizable navigation panel (Home / Log out / SQL / theme / reload, Recent tables, expandable database → table tree) and a main frame with the breadcrumb bar (`Server » Database » Table`) and the tab row for that level. Tabs are routes, so every view is linkable and the back button works:
  - Server: `/server` (info), `/server/databases`, `sql`, `status` (+ `processes`, `all`), `users`, `export`, `import`, `variables`
  - Database: `/db/:db` (Structure), `sql`, `export`, `import`, `operations`, `create-table`
  - Table: `/db/:db/tables/:t` (Browse), `structure`, `sql`, `search`, `insert`, `export`, `import`, `operations`
- **Operations** (empty/drop/rename/copy/maintenance/create table/create & drop database) send names and options, never DDL; the server checks them against the live schema and builds the statements. Destructive ones show the exact SQL in a confirmation first, like phpMyAdmin.
- **Theme**: dark by default; a pmahomme-like light theme is available (toggle in the navigation panel, or Server info → Appearance) and is remembered per browser.
- **Export**: streams from a `START TRANSACTION WITH CONSISTENT SNAPSHOT` connection straight into the HTTP response (optionally through gzip), so memory stays flat. SQL dumps use UTC for TIMESTAMPs (recorded in the dump header), skip generated columns in INSERTs, strip view DEFINERs, and keep JSON/BLOB/BIT/spatial values byte-exact. CSV writes binary values as `0x…` hex and NULL as `\N` by default.
- **Import**: the file is uploaded to `UPLOAD_DIR` first, then executed from disk on a dedicated connection while NDJSON progress streams back. SQL files are split incrementally (quotes, comments, `/*!…*/`, and mysqldump's `DELIMITER`); `.gz` is detected by content. CSV imports insert in 500-row batches, optionally in one transaction (roll back on any error), decode `0x…` hex into binary columns, and report the exact file line of a failing row.
- **Row editing**: only for tables with a primary key (the key identifies the row). The editor loads the full row from the server (never the truncated grid values), runs prepared statements (`execute`, real placeholders), and adds `col <=> original` guards for the columns you changed, so a row someone else modified in the meantime is reported as a conflict instead of being overwritten. MariaDB's `LONGTEXT … CHECK (json_valid())` columns are recognized as JSON.
- Next.js 16: request interception lives in `proxy.ts` (formerly `middleware.ts`).

## Project layout

```
app/
  actions/            Server Actions (connect, disconnect, cancel query)
  api/query/          Streaming query runner
  api/db/.../rows/    Table explorer row data
  connect/            Connect page
  (app)/              App shell (navigation tree + context bar)
  (app)/server/       Server-level tabs
  (app)/db/[database] Database tabs, and tables/[table]/ table tabs
components/
  shell/              App shell, navigation tree, breadcrumb + tab bar
  pma/                phpMyAdmin-style panels, messages, SQL confirm dialog
  server/ database/   Server- and database-level views
  connection/         Connect form
  explorer/           Browse grid, search, table operations, structure view
  ui/                 shadcn/ui components
hooks/                React Query + URL state hooks
scripts/              run.mjs (reads .env → port/host), postbuild.mjs
deploy/               systemd unit
lib/
  auth/               Session cookie sealing
  db/                 Pools, connection helper, dialect, host policy
  explorer/           Metadata + row queries
  server/             Server info, status, variables, processes, users
  query/              Statement splitter, executor, registry
```
