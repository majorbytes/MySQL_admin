# End-to-end tests

Browser tests (Playwright) that drive a running Squeal Admin against a real database server.
GitHub Actions runs them on every push and pull request against **MySQL 8.4** and **MariaDB 11.4**
(`.github/workflows/e2e.yml`).

## What they cover

| File | Area |
|---|---|
| `01-basics` | Main pages, browsing, SQL tab (including a `CALL` with two result sets), editing a row, copy/rename/drop database, SQL export |
| `02-structure` | Primary, unique, prefix and fulltext indexes, add and drop columns |
| `03-relations` | Foreign keys: add, edit, rows that break the key, drop |
| `04-programs` | Routines (run, failed edit keeps the original), triggers, events and the event scheduler |
| `05-search-views` | Database search modes, create and edit views |
| `06-designer-bookmarks` | Designer layout, export to SVG/PNG/PDF, shared and private bookmarks |
| `07-export` | JSON, Excel, CSV and gzip exports |
| `08-accounts` | User accounts and privileges, signing in to two accounts and switching |
| `09-variables` | Editing server variables |

The tests create what they need (names start with `qa_` or `e2e_`) and remove it afterwards. They change a few
global settings (`max_connections`, `long_query_time`, `time_zone`, the event scheduler) and put them back.
**Run them only against a test server, never production.**

## Running them on your machine

1. Start a disposable MySQL or MariaDB server, for example:

   ```bash
   docker run -d --name e2e-db -p 3306:3306 -e MYSQL_ROOT_PASSWORD=root-pass mysql:8.4
   ```

2. Load the demo databases and the test accounts:

   ```bash
   mysql -h127.0.0.1 -uroot -proot-pass < tests/fixtures/seed.sql
   mysql -h127.0.0.1 -uroot -proot-pass < tests/fixtures/users.sql
   ```

3. Build and start Squeal Admin with `ALLOWED_DB_HOSTS=127.0.0.1,localhost` and `INSECURE_COOKIES=true` in `.env`:

   ```bash
   npm run build
   npm start
   ```

4. In a second terminal, install Chromium once and run the tests:

   ```bash
   npx playwright install chromium
   npm run test:e2e
   ```

Settings (environment variables):

| Variable | Default |
|---|---|
| `E2E_BASE_URL` | `http://localhost:3900` |
| `E2E_DB_HOST` / `E2E_DB_PORT` | `127.0.0.1` / `3306` |
| `E2E_DB_USER` / `E2E_DB_PASSWORD` | `admin` / `demo-pass` (created by `users.sql`) |

On Windows PowerShell, set a variable for one run with `$env:E2E_DB_PORT = "3307"` before `npm run test:e2e`.

When a test fails, `npx playwright show-report` opens the report with screenshots and a trace.
