# DBVerse

**Git-inspired version control and selective recovery for PostgreSQL databases.**

DBVerse is a local-first research prototype developed as a final-year Computer Engineering project at Marathwada Mitra Mandal's Institute of Technology (MMIT), Pune, 2026–2027. It combines logical database versioning with transaction-aware change tracking and dependency-aware selective recovery.

**Semester 7 milestone:** v0.7.0 (Phases 1–7). Cloud hosting and shared team workspaces are planned for Semester 8.

## Features

| Module | Functionality |
|---|---|
| Database Explorer | Inspect live tables, records and supported schema metadata |
| Changes and Compare | Detect row-level INSERT, UPDATE, DELETE and supported schema differences |
| Commits | Store complete logical snapshots, change sets and SHA-256 identifiers |
| Branches | Create independent PostgreSQL database clones and switch branches |
| Integrity | Verify stored commit hashes and ancestry references |
| Activity | Capture transaction-associated row events and before/after values |
| Recovery | Restore selected deleted records and their required missing parents from the same historical transaction |
| Merge | Three-way reconciliation of compatible schemas and explicit conflict resolution |
| Authentication | Persistent user accounts, sessions and private sample workspaces |
| Benchmarking | Automated workloads with correctness assertions and CSV/JSON output |

## Technology stack

React, TypeScript, Vite, Node.js, Express, node-postgres, PostgreSQL 17, Docker Compose, SHA-256, scrypt and Node.js test runner.

## Local setup (Windows)

These instructions are for a fresh installation on a teammate's Windows laptop. All commands use PowerShell. Use `npm.cmd` instead of `npm` to avoid PowerShell script execution policy issues.

### 1. Install prerequisites

- [Node.js](https://nodejs.org/en/download): Node.js 22 or 24 LTS recommended; the research benchmark ran on Node.js 20.19.6.
- [Docker Desktop](https://www.docker.com/products/docker-desktop/): use Linux containers and enable the WSL 2 backend.
- [Git](https://git-scm.com/downloads): required for cloning and recommended for development.
- [Visual Studio Code](https://code.visualstudio.com/download): optional editor.

Enable hardware virtualization if Docker requires it. Approximately 8 GB RAM and 10–15 GB free disk space are recommended for local development. Separate PostgreSQL or pgAdmin installations are not required.

If WSL is missing, open PowerShell as Administrator and run `wsl --install`, restart if prompted, then run `wsl --update`. Launch Docker Desktop and wait until its engine is running.

Verify the installations in a new terminal:

```powershell
node -v
npm.cmd -v
git --version
docker --version
docker compose version
docker info
```

### 2. Obtain the project

**Option A — Git clone (recommended for team development)**

Ensure the repository owner has granted your GitHub account access to the private repository. Authenticate with your own GitHub account if prompted.

```powershell
git clone https://github.com/BaranguleSHAMBHU/DBVerse.git
cd DBVerse
```

**Option B — ZIP archive**

Extract the project ZIP into a directory of your choice and open the extracted project folder in PowerShell or VS Code. For example:

```powershell
cd D:\DBVerse\dbverse-starter
```

Adjust the path to match your actual extraction location. The current directory must contain `package.json`, `compose.yaml`, `server/`, `web/` and `db/`.

### 3. Configure the environment

Create the local backend environment file only if it does not already exist:

```powershell
if (-not (Test-Path server/.env)) {
    Copy-Item server/.env.example server/.env
}
```

The original local Compose configuration uses the following values in `server/.env`:

```dotenv
PORT=4000
METADATA_URL=postgresql://dbverse:dbverse_local@127.0.0.1:5433/dbverse_meta
DEMO_URL=postgresql://demo:demo_local@127.0.0.1:5434/shop_demo
```

These are disposable local development credentials, not production secrets. If the example file is missing, create `server/.env` with the above values after confirming they match your `compose.yaml`. Keep `NODE_ENV` unset or set to `development` for local use. Never commit a real `.env` file or use production credentials here.

### 4. Start PostgreSQL

Keep Docker Desktop running. From the project root:

```powershell
docker compose up -d --wait
docker compose ps
```

Both `metadata` and `target` services should be running and healthy. Docker downloads the PostgreSQL image on first use. The seed SQL is executed when the target volume is first initialized, not at every startup.

### 5. Install dependencies

```powershell
npm.cmd ci
```

If the ZIP has no `package-lock.json`, use `npm.cmd install`. If `npm ci` reports an out-of-sync lock file, ask the maintainer to fix it or deliberately run `npm.cmd install` and review any lock-file changes before committing them.

DBVerse uses npm workspaces, so run installation from the root rather than separately in `server` and `web`.

### 6. Verify the installation

```powershell
npm.cmd run test
npm.cmd run build
```

The Phase 7 setup is expected to include 25 unit tests. Verify the actual results on your machine. Both server and frontend builds should complete without errors.

Optional source-format check (if configured):

```powershell
npm.cmd run format:check
```

### 7. Start DBVerse

```powershell
npm.cmd run dev
```

Keep this terminal running. Open [http://localhost:5173](http://localhost:5173) in your browser.

The public API status endpoint at [http://127.0.0.1:4000/api/status](http://127.0.0.1:4000/api/status) should return `{"ok":true}`. Protected workspace APIs require an authenticated session.

| Service | Local address / port |
|---|---|
| React / Vite | `http://localhost:5173` |
| Express API | `http://127.0.0.1:4000` |
| Metadata PostgreSQL | `127.0.0.1:5433` (`dbverse_meta`) |
| Target PostgreSQL | `127.0.0.1:5434` (`shop_demo` and managed workspace databases) |

## First-time use

1. Open DBVerse and select **Create account**.
2. Register with your name, email and a new password of at least 12 characters. Do not reuse an important password.
3. Navigate to **Connections** and select **Create sample workspace**.
4. Inspect the synthetic dataset in **Explorer**.
5. Create a baseline commit with the message `Initial database baseline`.
6. Enable audit capture in **Activity** before making changes you want recorded.
7. In **Connections**, use the sample product editor to modify a product's price or stock.
8. Inspect the resulting **Changes** and **Activity** entries. Create a second commit and compare the two versions.
9. Commit pending changes before creating a new branch, e.g. `feature-testing`. Switch to it, edit a product and commit; then switch to `main` and verify the original values remain unchanged.

Recovery and merging require appropriate deleted-row and divergent-branch scenarios; opening their pages alone does not validate these operations. Use disposable synthetic data for demonstrations.

Every installation has its own local Docker volumes. Cloning or extracting the source does not copy another teammate's accounts, commits, branches, audit history or benchmarks. Each teammate must register and create their own workspace. Email verification and password recovery are not implemented in this prototype.

## Daily usage

Start Docker Desktop, open PowerShell in the project root and run:

```powershell
docker compose up -d --wait
npm.cmd run dev
```

Open `http://localhost:5173` and sign in. To stop, press `Ctrl+C` in the development terminal, then run:

```powershell
docker compose stop
```

This preserves the databases. `docker compose down` also retains named volumes by default, but removes containers and networks.

> **Warning:** Do not run `docker compose down -v` or manually delete Docker volumes unless you intend to permanently erase the local databases, accounts, commits and audit history.

## Research benchmarks (optional)

Stop the development server with `Ctrl+C`, leave PostgreSQL running, and execute:

```powershell
npm.cmd run benchmark
```

The full benchmark uses 65 workload configurations and seven recorded repetitions each (455 trials). It measures snapshot capture, difference detection, commit hashing, three-way merge computation, audit overhead and dependency ordering. The utility uses an isolated temporary database for its PostgreSQL experiments.

Results are generated in a timestamped run directory under `../evidence/phase-7/`, relative to the project root:

```text
raw.csv
summary.csv
audit_overhead.csv
snapshot_payload_bytes.csv
run.json
```

Timing results vary by hardware and software configuration. Keep each run separate and record the source revision. The recovery-ordering and merge-computation benchmarks do not measure full end-to-end recovery or merge execution.

## Troubleshooting

| Problem | Action |
|---|---|
| `npm.ps1 cannot be loaded` | Use `npm.cmd` |
| Node or Docker command not found | Install the required software and reopen the terminal |
| Cannot connect to Docker daemon | Start Docker Desktop and check `docker info` |
| WSL or virtualization error | Update WSL and enable virtualization if required |
| `ECONNREFUSED` on 5433 or 5434 | Run `docker compose up -d --wait` and check container logs |
| Port 4000 or 5173 already in use | Stop the conflicting application, then restart DBVerse on its configured ports |
| `no configuration file provided` | Run commands from the directory containing `compose.yaml` |
| `401 Unauthorized` | Sign in before accessing protected APIs |
| Dependency or build error | Check Node version, run `npm.cmd ci`, and inspect the first reported error |
| Branch cloning fails due to active sessions | Close external SQL sessions connected to the source database and retry |

Useful diagnostics:

```powershell
docker compose ps
docker compose logs --tail 50 metadata
docker compose logs --tail 50 target
docker compose exec metadata pg_isready -U dbverse -d dbverse_meta
docker compose exec target pg_isready -U demo -d shop_demo
netstat -ano | findstr :4000
netstat -ano | findstr :5173
```

## Repository structure

```text
server/src/                Express API, services, repositories and algorithms
server/src/benchmarks/     Automated benchmark utility
server/.env.example        Local environment template
web/src/                   React interface
db/seed.sql                Synthetic PostgreSQL seed data
compose.yaml               Local database services
package.json               npm workspace commands
package-lock.json          Locked dependencies
README.md                  Project documentation
```

## Current scope and limitations

- PostgreSQL-only managed sample workspaces; custom external database connections are disabled in this release.
- Full logical snapshots, physical database cloning, primary-key-based row comparison and a 10,000-row snapshot limit.
- Audit capture covers supported row INSERT, UPDATE and DELETE operations, not comprehensive DDL or TRUNCATE capture. Audit history is not tamper-proof.
- Recovery supports selected deleted rows and required missing parents from the same historical transaction; UPDATE reversal and cyclic dependency recovery are not supported.
- Merge requires compatible schemas and is subject to application change/conflict limits. Data application and merge commit recording are separate steps.
- Local research prototype, not a production-ready multi-tenant service. Use synthetic data and keep service ports local.

## Development roadmap

Phases 1–7 cover logical versioning, isolated branching, integrity, transaction-aware auditing, dependency-aware recovery, three-way merging, authentication and benchmarking. Semester 8 priorities include incremental snapshot storage, audit optimization, broader recovery capabilities, shared team workspaces, further experimental evaluation and secure cloud deployment.

## Project team

- Shambhu Barangule
- Shreya Nikam
- Roshan Patil
- Vishakha Chavan

Academic project. Keep the repository private pending team and institutional intellectual-property review. Do not commit `node_modules/`, `.env`, real credentials, personal data, database dumps or private research evidence. Public distribution and licensing are subject to team and institutional approval.
