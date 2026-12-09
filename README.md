# DBVerse

**Git-Inspired Version Control and Collaboration Platform for Relational Databases**

_Every database change matters._

![Version](https://img.shields.io/badge/version-0.7.0-176752)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6)
![React](https://img.shields.io/badge/React-20232A)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1)
![Docker](https://img.shields.io/badge/Docker-2496ED)
![Status](https://img.shields.io/badge/status-active_development-green)

## Overview

DBVerse is a Git-inspired database version-control platform designed to track, manage and compare the evolution of relational databases.

Unlike traditional source-code version-control systems, DBVerse operates on database records and schemas, providing structured version history, logical snapshots, multi-level difference analysis and isolated database development branches.

DBVerse operates as an external version-control layer without replacing the underlying database management system.

## Features

### Phase 1 — Core Version Control

- PostgreSQL database connectivity
- Database and schema explorer
- Logical database snapshots
- INSERT, UPDATE and DELETE detection
- Row-level and column-level difference analysis
- Schema-level difference analysis
- Commit creation and persistent version history
- Historical database version comparison
- Modern, responsive developer workspace

### Phase 2 — Branching and Version Integrity

- Physically isolated PostgreSQL database branches
- Branch creation and switching
- Independent branch commit histories
- Cross-branch version comparison
- SHA-256-based commit integrity verification
- Uncommitted change protection
- Composite primary key comparison

### Phase 3 — Continuous Change Tracking

- PostgreSQL trigger-based change capture
- Transaction-aware row-level audit logging
- Before-and-after record comparison
- Primary key identification
- Modified column detection
- Branch-specific activity history
- Filterable activity timeline
- Automatic activity refresh
- Physical database connection command

### Phase 4 — Dependency-Aware Selective Recovery

- Automatic foreign key dependency discovery
- Recursive relational dependency resolution
- Graph-based recovery execution ordering
- Historical row reconstruction from audit events
- Recovery preview and explicit confirmation
- SHA-256 recovery plan fingerprinting
- Primary key conflict detection
- Cyclic dependency detection
- Atomic transactional recovery
- Rollback on constraint violations
- Recovery operation auditing
- Post-recovery data verification

### Phase 5 — Three-Way Merge and Conflict Resolution

- Common ancestor identification through commit graph traversal
- Three-way logical snapshot comparison
- Automatic merging of independent column changes
- Row-level and column-level conflict detection
- INSERT-INSERT and UPDATE-DELETE conflict detection
- Interactive manual conflict resolution
- Dependency-aware SQL execution ordering
- Atomic merge execution with transaction rollback
- Two-parent merge commits
- Backward-compatible SHA-256 integrity verification
- Merge operation audit logging
- Stale merge preview protection

### Phase 6 — Authentication and Private Workspaces

- PostgreSQL-backed user registration and authentication
- Salted scrypt password hashing
- Persistent and revocable user sessions
- Protected REST API endpoints
- Account-specific database workspaces
- Persistent active branch selection
- Authenticated commit authorship
- Browser-based sample database editing
- Same-origin production deployment support
- Registration and branch resource limits

### Phase 7 — Performance Benchmarking

- Automated experimental workload generation
- Logical snapshot performance measurement
- Row-level difference detection benchmarking
- Commit hash computation benchmarking
- Three-way merge algorithm evaluation
- Transaction audit overhead measurement
- Dependency graph ordering evaluation
- Automated CSV and JSON result generation
- Experimental correctness verification

## Technology Stack

| Component              | Technology                        |
| ---------------------- | --------------------------------- |
| Frontend               | React, TypeScript, Vite           |
| Backend                | Node.js, Express, TypeScript      |
| Database               | PostgreSQL                        |
| Database connectivity  | Node-postgres                     |
| Version representation | Logical snapshots and change sets |
| Integrity verification | SHA-256                           |
| Infrastructure         | Docker Compose                    |

## System Architecture

```mermaid
flowchart TD
    A[React Web Interface] --> B[Express REST API]
    B --> C[Database Connection Manager]
    C --> D[Target PostgreSQL Database]
    D --> E[Logical Snapshot Engine]
    E --> F[Difference Engine]
    F --> G[Commit Manager]
    G --> H[Version Metadata Database]
    G --> I[Branch Manager]
    I --> J[Isolated PostgreSQL Branches]
    H --> K[History and Integrity Verification]
```

## Getting Started

### Prerequisites

- Node.js
- npm
- Docker Desktop
- Git

### Installation

```bash
git clone https://github.com/BaranguleSHAMBHU/DBVerse.git
cd DBVerse
docker compose up -d --wait
```

Create the backend environment configuration from `server/.env.example`.

```bash
npm install
npm run dev
```

### Application URLs

- Frontend: http://localhost:5173
- Backend: http://127.0.0.1:4000
- Health check: http://127.0.0.1:4000/api/health

## Testing

```bash
npm run test
npm run build
```

## Experimental Validation

The prototype has successfully detected an externally executed PostgreSQL UPDATE operation on an isolated feature branch.

| Parameter       | Observed Result |
| --------------- | --------------- |
| Table           | products        |
| Primary key     | 1               |
| Operation       | UPDATE          |
| Modified column | price           |
| Previous value  | 4500.00         |
| Updated value   | 4600.00         |

Further functional validation and performance benchmarking are part of ongoing development.

### Selective Recovery Experiment

A controlled three-table relational dataset was used
to evaluate dependency-aware recovery following a
cascading deletion.

| Evaluation parameter                  | Result    |
| ------------------------------------- | --------- |
| Deleted records                       | 3         |
| Automatically identified dependencies | 2         |
| Successfully restored records         | 3         |
| Unaffected records preserved          | 3         |
| Partial restoration on failure        | None      |
| Duplicate recovery                    | Rejected  |
| Net differences after recovery        | 0         |
| Automated unit tests                  | 11 passed |

## Development Roadmap

- [x] Phase 1 — Foundation and logical version control
- [x] Phase 2 — Database branching and commit integrity
- [x] Phase 3 — Continuous change tracking and audit logs
- [x] Phase 4 — Dependency-aware selective recovery
- [ ] Phase 5 — Three-way merging and conflict detection
- [ ] Phase 6 — Authentication and security
- [ ] Phase 7 — Performance evaluation and benchmarking
- [ ] Phase 8 — Final integration and research documentation

## Current Limitations

- PostgreSQL-only support.
- Snapshot-based tracking captures net changes rather than every intermediate operation.
- Initial branch management is restricted to the local sample environment.
- Advanced merge, recovery and multi-user authentication remain under development.
- Large-scale performance evaluation is pending.

## Research Objectives

DBVerse investigates logical database versioning, multi-level differential analysis and dependency-aware database recovery.

Research novelty and potential intellectual property claims are subject to further implementation, experimental evaluation and prior-art assessment.

## Development Team

| Name              | Roll Number |
| ----------------- | ----------- |
| Shambhu Barangule | BEA12       |
| Shreya Nikam      | BEB08       |
| Roshan Patil      | BEB12       |
| Vishakha Chavan   | BEB64       |

**Project Guide:** Dr. S. G. Rathod

Department of Computer Engineering  
Marathwada Mitramandal's Institute of Technology, Pune  
Savitribai Phule Pune University  
Academic Year 2026–2027

## Repository Notice

This repository contains an academic research project under active development. Public distribution and licensing decisions are pending institutional and intellectual property review.

---

**DBVerse — Track. Commit. Compare. Collaborate.**
