<p align="center"><img src="app/icon.svg" width="96" height="96" alt="Squeal Admin logo"></p>

# Squeal Admin

*Formerly "MySQL Admin". Renamed so it isn't confused with MySQL's own `mysqladmin` command-line tool or Oracle's MySQL trademark.*

A modern, self-hosted replacement for phpMyAdmin for MySQL and MariaDB. It keeps phpMyAdmin's familiar workflow (navigation tree, breadcrumb, Server / Database / Table tabs) on a modern stack: Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui and React Query. It runs in Docker or directly on Node.js.

![Squeal Admin: browsing a table](docs/screenshot.png)

**Features**

- Browse, sort, filter, search, insert, edit, copy and delete rows; BLOB downloads and image thumbnails
- Database-wide search (any/all words, phrase or regular expression, live progress)
- Import a CSV into a **new table designed from the file**: Squeal Admin reads the file, suggests column names, the narrowest types that fit (numbers, decimals, dates in common formats, yes/no, JSON, text), NULLs and keys, lets you adjust them, then creates the table and loads it
- Query builder (Database › Query): multi-table query by example with joins filled in from foreign keys, criteria, aggregates and sorting
- Designer: drag-and-drop diagram of tables and foreign keys, exportable as SVG, PNG or PDF
- Create and edit views
- SQL editor with autocomplete, streamed results (every result set of a CALL), cancel, read-only mode, history and bookmarks (saved queries, private or shared)
- phpMyAdmin-style table Structure tab: Change / Drop / Primary / Unique / Index / Fulltext per column, "With selected", index list with Edit/Drop, all with a live SQL preview
- Relation view: add, edit and drop foreign keys (ON DELETE / ON UPDATE), see which tables reference a table, with plain-language explanations of the server's foreign key errors
- Create, rename, copy and drop databases; rename, move, copy, empty and drop tables
- Streaming export as SQL, CSV, JSON or Excel (.xlsx), and SQL/CSV import (with column mapping and progress), even for large databases; SQL dumps can include triggers, routines and events
- Several servers at once: switch between signed-in servers without signing in again; saved servers (yours, in the browser, and the administrator's `DB_SERVERS`)
- Routines, triggers and events: add, edit (with automatic restore if the new version is refused), drop and export stored procedures and functions, triggers and scheduled events; execute routines with parameter values and see their result sets and OUT parameters; turn the event scheduler on or off
- User accounts like phpMyAdmin: add users, edit global / database / table privileges as checkbox grids, change passwords, lock/unlock, rename and remove accounts
- Live server monitor with scrolling charts (connections, queries/s, statements, traffic, row operations, slow queries) and an Advisor with tuning suggestions
- Server status, process list (with kill), and variables you can edit (SET GLOBAL, or SET PERSIST on MySQL 8) with type-aware inputs, ranges and read-only markers
- Every destructive action shows the exact SQL before it runs
- Dark theme, plus a light theme modelled on phpMyAdmin's pmahomme
- Built-in, searchable online help with context-aware links and (?) tips on tricky options

**Documentation:** built-in online help (the **Help** link on every screen, or `/help`), plus the [User Guide (PDF)](docs/Squeal_Admin_User_Guide.pdf) with screenshots of every screen.

## Quick start

You need a `.env` file first:

```bash
git clone https://github.com/majorbytes/squeal-admin.git
cd squeal-admin
cp .env.example .env
# edit .env: set SESSION_SECRET (openssl rand -base64 48), ALLOWED_DB_HOSTS and APP_PORT
```

**With Docker:**

```bash
docker compose up -d --build
```

**Without Docker** (Node.js 20.12+, 22 recommended):

```bash
npm ci
npm run build
npm start
```

Then open `http://<server>:<APP_PORT>` and sign in with a MySQL or MariaDB account. Full deployment notes, including running as a systemd service, are [below](#deploying-on-a-linux-server).

> **Security:** Squeal Admin gives full database access to anyone who can sign in with a valid MySQL account. Don't expose it to the internet: run it on a trusted network, behind a VPN, or behind an HTTPS reverse proxy, and keep `ALLOWED_DB_HOSTS` as narrow as possible. See [SECURITY.md](SECURITY.md) to report a vulnerability.

## Feature status

| Module | Backend | UI |
|---|---|---|
| 1. Connection management | ✅ | ✅ Connect form → server home |
| 2. Query runner | ✅ Streaming `/api/query` + cancel action | ✅ SQL editor (autocomplete, Ctrl+Enter, run selection), streamed results, cancel, destructive-statement confirm, history |
| 3. Table explorer | ✅ | ✅ Navigation tree, phpMyAdmin-style Browse (Edit/Copy/Delete links, page/rows/sort-by-key bar), Search (query by example), structure |
| 4. Schema editor | ✅ `alterTableAction` (structured ops → DDL, lock-wait timeout) | ✅ phpMyAdmin-style Structure tab: Change/Drop/index links per column, With selected, add column at a position, index list with Edit/Drop, table information, Relation view (foreign keys), live SQL preview, ALGORITHM/LOCK |
| 5. Import / export | ✅ Streaming export (`/api/export`), upload-then-run import with NDJSON progress | ✅ Server / database / table Export and Import tabs (SQL & CSV, mapping preview, progress, cancel; table export can use the Browse filters) |
| Operations | ✅ `app/actions/server.ts`, `app/actions/tables.ts` (validated names → DDL) | ✅ Create, rename, copy and drop databases; create table, rename/move/copy/empty/drop table, table options, maintenance, kill process |
| Server pages | ✅ `lib/server/info.ts`, `/api/status`, `lib/server/advisor.ts` | ✅ Server info, Databases, Status, Monitor (live charts), Advisor, Processes, Variables |
| Query builder | ✅ `lib/query-builder/build.ts` (pure; joins along foreign keys) | ✅ Database › Query: query-by-example grid, Use tables, live SQL, Submit / Edit in SQL tab |
| Routines, triggers, events | ✅ `app/actions/programs.ts` (structured definitions → CREATE; CREATE OR REPLACE on MariaDB, DROP + CREATE with automatic restore on MySQL; ALTER EVENT) | ✅ Database › Routines / Events / Triggers and Table › Triggers: list, add, edit, drop, export (DELIMITER-wrapped), execute routines, event scheduler switch |
| User accounts | ✅ `app/actions/users.ts` (dry run → confirm → run; privileges diffed into GRANT/REVOKE; passwords masked) | ✅ Overview with lock/unlock and remove, Add user account, Edit privileges (Global / Database / Table / Change password / Login information) |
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
| `DB_SERVERS` | (none) | Servers listed on the sign-in page: `Label=host[:port][+tls]`, comma separated, e.g. `Production=db1.example.com+tls,Reporting=10.0.0.5:3307`. Their hosts are allowed even if missing from `ALLOWED_DB_HOSTS` |
| `DATA_DIR` | `./data` (Docker: `app-data` volume at `/app/data`) | Squeal Admin's own settings store (`store.json`): bookmarks and Designer layouts, per database server. No passwords |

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

### 1. Clone and configure

```bash
sudo mkdir -p /opt/squeal-admin && sudo chown "$USER" /opt/squeal-admin
git clone https://github.com/majorbytes/squeal-admin.git /opt/squeal-admin
cd /opt/squeal-admin
cp .env.example .env
sed -i "s|^SESSION_SECRET=.*|SESSION_SECRET=$(openssl rand -base64 48)|" .env
nano .env   # set APP_PORT, ALLOWED_DB_HOSTS, INSECURE_COOKIES
chmod 600 .env
```

### 2a. Run with Docker (recommended)

```bash
docker compose up -d --build
docker compose logs -f app
```

#### MySQL on the same machine

Inside a container, `localhost` means the container itself, so signing in to `localhost` fails with *Connection refused* even though MySQL is running on the server. Pick one of these:

**Host networking (simplest).** The app shares the server's network, so `localhost` is the server and existing `'user'@'localhost'` accounts work unchanged. Create `docker-compose.override.yml` next to `docker-compose.yml` (Docker Compose 2.24 or newer):

```yaml
services:
  app:
    network_mode: host
    ports: !reset []
    extra_hosts: !reset []
```

Run `docker compose up -d --build` and sign in to host **`127.0.0.1`** (not `localhost`, which Node may try over IPv6 first). The app now listens directly on the server's `APP_PORT`; open it in the firewall if needed (`firewall-cmd --permanent --add-port=3000/tcp; firewall-cmd --reload`).

**Keep the container isolated.** Sign in to host `host.docker.internal` (add it to `ALLOWED_DB_HOSTS`). Then:
- MySQL must listen on more than `127.0.0.1`: `ss -ltnp | grep 3306` should show `*:3306` or `0.0.0.0:3306` (`bind-address` in the MySQL config).
- The account must be allowed from Docker's network, e.g. `CREATE USER 'user'@'172.%' ...` with its grants, because the connection arrives from 172.x, not localhost.
- With firewalld, Docker's network may need to be allowed to reach port 3306.

Optional throwaway test database: `docker compose --profile devdb up -d` (host `mysql`, user `root`, password `rootpass`).

### 2b. Run without Docker (Node.js 20.12+ + systemd)

```bash
npm ci
npm run build
npm start          # quick test; Ctrl+C to stop
```

Run it as a service:

```bash
sudo useradd --system --home /opt/squeal-admin --shell /usr/sbin/nologin squealadmin
sudo chown -R squealadmin:squealadmin /opt/squeal-admin
sudo cp deploy/squeal-admin.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now squeal-admin
journalctl -u squeal-admin -f
```

### Updating to the latest version

```bash
cd /opt/squeal-admin
git pull
# Docker:
docker compose up -d --build
# or systemd:
npm ci && npm run build && sudo systemctl restart squeal-admin
```

(With the systemd setup, run git/npm as the `squealadmin` user, e.g. `sudo -u squealadmin git pull`, or re-run the `chown` afterwards.)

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
  - Server: `/server` (info), `/server/databases`, `sql`, `status` (+ `processes`, `all`), `users` (+ `new`, `edit`), `export`, `import`, `variables`
  - Database: `/db/:db` (Structure), `sql`, `search`, `export`, `import`, `operations`, `routines`, `events`, `triggers`, `designer`, `create-table`, `create-view`
  - Table: `/db/:db/tables/:t` (Browse), `structure` (+ `relation`), `sql`, `search`, `insert`, `export`, `import`, `operations`, `triggers`
- **Operations** (empty/drop/rename/copy/maintenance/create table/create & drop database) send names and options, never DDL; the server checks them against the live schema and builds the statements. Destructive ones show the exact SQL in a confirmation first, like phpMyAdmin.
- **Theme**: dark by default; a pmahomme-like light theme is available (toggle in the navigation panel, or Server info → Appearance) and is remembered per browser.
- **Export**: streams from a `START TRANSACTION WITH CONSISTENT SNAPSHOT` connection straight into the HTTP response (optionally through gzip), so memory stays flat. SQL dumps use UTC for TIMESTAMPs (recorded in the dump header), skip generated columns in INSERTs, strip view DEFINERs, and keep JSON/BLOB/BIT/spatial values byte-exact. CSV writes binary values as `0x…` hex and NULL as `\N` by default.
- **Import**: the file is uploaded to `UPLOAD_DIR` first, then executed from disk on a dedicated connection while NDJSON progress streams back. SQL files are split incrementally (quotes, comments, `/*!…*/`, and mysqldump's `DELIMITER`); `.gz` is detected by content. CSV imports insert in 500-row batches, optionally in one transaction (roll back on any error), decode `0x…` hex into binary columns, and report the exact file line of a failing row.
- **Row editing**: only for tables with a primary key (the key identifies the row). The editor loads the full row from the server (never the truncated grid values), runs prepared statements (`execute`, real placeholders), and adds `col <=> original` guards for the columns you changed, so a row someone else modified in the meantime is reported as a conflict instead of being overwritten. MariaDB's `LONGTEXT … CHECK (json_valid())` columns are recognized as JSON.
- **User accounts**: the browser sends account names, privilege names and options, never SQL. The server checks privilege names against the columns of `mysql.user` / `mysql.db` on that server, compares the wanted privileges with the current ones and builds only the needed `GRANT` / `REVOKE`. Every change is a dry run first, so the confirmation shows the exact statements; passwords appear as `***` everywhere. Statements run on a dedicated connection with `NO_BACKSLASH_ESCAPES` cleared so escaped literals mean what they say. You can't drop, lock or rename the account you are logged in with. Dynamic privileges, roles and column-level privileges are left untouched.
- **Sessions**: the encrypted session cookie holds up to 6 signed-in servers (AES-256-GCM, 8 hours each) and which one is current; switching never asks for or exposes a password. The browser only ever sees host, port and user. Saved servers live in the browser's localStorage and never include a password. Recent tables, query history and drafts are stored per server.
- **Excel export** (`lib/transfer/xlsx.ts`): a small streaming .xlsx writer (inline strings, one sheet per table, zipped on the fly with fflate), so memory stays flat for large tables. Dates become Excel dates, numbers with more than 15 significant digits stay text, and over 1,048,576 rows continue on another sheet.
- **Settings store** (`lib/store/app-store.ts`): phpMyAdmin keeps bookmarks and Designer coordinates in a configuration database; Squeal Admin keeps them in a JSON file under `DATA_DIR`, keyed by a hash of the database server's host and port, written atomically and serialized in-process. Bookmarks record the MySQL account that created them; shared ones are visible to every account on that server, and only the creator can delete them.
- **BLOBs** (`/api/blob`): a value is fetched by the row's primary key (tables with one), up to 64 MB. Only PNG/JPEG/GIF/WebP/BMP (recognized by their bytes) may be shown inline; everything else downloads as an attachment, with `nosniff` and a sandboxing CSP.
- Next.js 16: request interception lives in `proxy.ts` (formerly `middleware.ts`).

## Tests

End-to-end browser tests (Playwright) live in `tests/e2e`. GitHub Actions runs them on every push and pull request against **MySQL 8.4** and **MariaDB 11.4** (`.github/workflows/e2e.yml`), with the demo databases from `tests/fixtures/seed.sql`.

To run them yourself against a disposable test server, see [tests/README.md](tests/README.md). In short: load `tests/fixtures/seed.sql` and `users.sql`, start the app, then

```bash
npx playwright install chromium
npm run test:e2e
```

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
  query-builder/      Database › Query SQL generator
tests/
  e2e/                Playwright tests
  fixtures/           Demo databases and test accounts
```

## License

[MIT](LICENSE) © 2026 Allen Warren

---

MySQL is a trademark of Oracle Corporation. MariaDB is a trademark of MariaDB plc. Squeal Admin is an independent project and is not affiliated with or endorsed by them.
