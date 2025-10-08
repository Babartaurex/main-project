# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Development Commands

### Essential Commands
```bash
# Install dependencies (use pnpm, not npm/yarn/bun)
pnpm install

# Start development server (port 3001)
pnpm dev:web
# or from web directory:
pnpm dev

# Build for production
pnpm build

# Type checking
pnpm check-types

# Format and lint code (ALWAYS run before committing)
pnpm check
```

### Code Quality
Before committing any changes, ALWAYS run:
```bash
pnpm check        # Formats and lints with Biome
pnpm check-types  # Ensures TypeScript types are correct
```

## Architecture Overview

This is a TypeScript monorepo using Turborepo. The main application is a Next.js 15 frontend with React 19, located in `apps/web/`.

### Tech Stack
- **Package Manager**: pnpm (not npm/yarn/bun)
- **Framework**: Next.js 15 with App Router
- **UI**: shadcn/ui components (New York style) + Radix UI primitives
- **Styling**: TailwindCSS 4 with CSS variables for theming
- **State**: TanStack Query for server state
- **API**: oRPC for type-safe APIs (server currently deleted)
- **Formatting**: Biome with 4-space indentation, double quotes

### Key Patterns

1. **Component Structure**: All UI components use shadcn/ui pattern in `src/components/ui/`. When adding new components, follow the existing pattern with cn() for className merging.

2. **Theming**: Uses next-themes with CSS variables. Dark/light mode is already configured. Theme colors are defined as CSS variables in `src/index.css`.

3. **Type Safety**: Heavy use of TypeScript and Zod. Always define proper types and use Zod schemas for runtime validation.

4. **Import Aliases**: Use `@/*` for imports from src directory (e.g., `@/components/ui/button`).

5. **Styling Classes**: When using Tailwind classes in cn(), clsx(), or cva() functions, Biome will automatically sort them.

## Important Notes

- **No Testing Framework**: Currently no tests exist. Do not assume Jest, Vitest, or any testing framework is available.
- **Server Deleted**: The backend server (`apps/server/`) has been deleted. The oRPC client in `src/utils/orpc.ts` references a non-existent server.
- **Port Configuration**: Web app runs on port 3001 in development.
- **Package Manager**: ALWAYS use `pnpm`, never `npm`, `yarn`, or `bun`.
- **Font Loading**: Uses Next.js font optimization with Geist Sans and Geist Mono fonts.