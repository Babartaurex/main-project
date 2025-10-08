# ftm-web

This project was created with [Better-T-Stack](https://github.com/AmanVarshney01/create-better-t-stack), a modern TypeScript stack that combines Next.js, Next, ORPC, and more.

## Features

- **TypeScript** - For type safety and improved developer experience
- **Next.js (App Router)** - Single Next.js application at `apps/web`
- **TailwindCSS + shadcn/ui** - Utility-first styling with composable UI primitives
- **Payload CMS** - Content modeling and admin UI via `src/collections`
- **pnpm + Turborepo** - Monorepo-aware package management and task orchestration
- **Biome** - Formatting and linting in one toolchain

## Getting Started

First, install the dependencies:

```bash
pnpm install
```


Then, run the development server:

```bash
pnpm dev
```

Open [http://localhost:3001](http://localhost:3001) in your browser to see the web application.



## Project Structure

```
ftm-web/
├── apps/
│   └── web/         # Next.js application (frontend + Payload CMS)
├── context/         # Local development configuration helpers
├── turbo.json       # Turborepo pipeline definitions
└── biome.json       # Shared formatting & linting rules
```

## Available Scripts

- `pnpm dev`: Start the web application with Turborepo in development mode
- `pnpm build`: Build the web application
- `pnpm dev:web`: Start only the web application (same as `pnpm dev` today)
- `pnpm check-types`: Check TypeScript types across the workspace
- `pnpm check`: Run Biome formatting and linting (auto-fixes enabled)

## Environment

Set the following PostgreSQL variables in `.env.local` (or `.env`):

```bash
# Used by Payload CMS connection
POSTGRES_URI=postgresql://user:password@host:5432/database

# Used by import script at apps/web/scripts/import-from-postgres.ts
# when reading from a source Postgres dump/schema
PG_URI=postgresql://user:password@host:5432/source_database
```

Notes:

- MongoDB is no longer used. Remove any legacy `MONGODB_URI` or `DATABASE_ENGINE` variables.
- S3 uploads (optional) require `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_REGION` (and optional `S3_ENDPOINT`).
