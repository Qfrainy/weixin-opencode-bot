# AGENTS.md

This file provides guidance for agentic coding agents working in this repository.

## Project Overview

- **Type**: Node.js/TypeScript CLI application
- **Purpose**: A WeChat bot that connects to OpenCode via iLink protocol, allowing users to control OpenCode through WeChat messages
- **Runtime**: Node.js 18+, ESM modules, TypeScript

## Build / Lint / Test Commands

```bash
# Install dependencies
npm install

# Type-check (no emit)
npx tsc --noEmit

# Build (compile TypeScript to dist/)
npm run build

# Run directly (without build step)
npm start           # Main bot entry
npm run login       # QR-code WeChat login
npm run config      # Config management CLI

# PM2 process management (production)
npm run pm2:start     # Start bot in background
npm run pm2:stop      # Stop bot
npm run pm2:restart   # Restart bot
npm run pm2:logs      # View logs
npm run pm2:status    # Show process status
npm run pm2:save      # Save process list (for auto-restart)
```

**No test framework is currently configured.** If adding tests, use `vitest` or `node:test`.

## Code Style Guidelines

### TypeScript Configuration
- Target: ES2022, Module: ESNext, `moduleResolution: bundler`
- **Strict mode enabled** — no implicit any, strict null checks
- Use `import type` for type-only imports
- Use the `type` modifier on named imports from external packages (e.g., `type WeixinMessage`)

### Imports
- Use ESM syntax (`import` / `export`)
- Add `.js` extension to relative imports (required for ESM in Node)
- Group imports: external packages → internal modules → types
- Use `node:` prefix for Node.js built-ins (e.g., `import fs from "node:fs"`)

### Naming Conventions
| Element | Convention | Example |
|---------|-----------|---------|
| Files | kebab-case | `opencode/handler.ts` |
| Functions | camelCase | `extractText()`, `askOpencode()` |
| Types/Interfaces | PascalCase | `OpencodeResponse`, `BotConfig` |
| Constants | UPPER_SNAKE_CASE | `SESSION_EXPIRED_ERRCODE` |
| Private module vars | camelCase with `camelCase` prefix for module-level variables | `let client: OpencodeClient \| null = null` |

### Formatting
- 2-space indentation
- No semicolons at end of statements
- Use `//` for single-line comments; `// ---` for section separators in large functions
- No trailing commas in object/array literals
- Always use explicit `return` types for exported functions

### Error Handling
- Use `instanceof Error` checks before accessing `.message`
- Wrap errors with context: `throw new Error(\`Failed to X: ${err instanceof Error ? err.message : String(err)}\`)`
- Prefer `try/catch` with typed error re-throwing over `.catch(() => {})` suppression
- `.catch(() => {})` is only acceptable for fire-and-forget async calls (e.g., `client.sendTyping(...)`)

### Async / Concurrency
- Always use `async/await` — no raw `Promise` chains
- Use `for...of` for sequential async loops; `Promise.all()` for parallel operations
- Handle SIGINT/SIGTERM for graceful shutdown

### Types
- Prefer explicit return types on all exported functions
- Use `type` alias for simple objects; `interface` only when extension is needed
- Use `Record<string, T>` for dictionary types
- Use `Array<{...}>` for typed arrays when element type is complex

### Module State
- Module-level variables (e.g., `let client`) must be initialized lazily or in init functions
- Expose an `isXxxReady()` or `shutdown()` function for every module that holds state
- Never export mutable module-level state directly

### File Organization
```
src/
├── index.ts          # Main entry: long-poll loop + message dispatch
├── login.ts          # QR scan login
├── config.ts         # Config management CLI
├── store.ts          # State persistence (credentials, config, session IDs)
└── opencode/
    └── handler.ts    # OpenCode SDK integration
```

### Logging
- Use `console.log` for startup/runtime info
- Use `console.error` for errors
- Prefix log lines with emoji: `📩` for incoming, `🤖` for OpenCode calls, `✅`/`❌` for outcomes
- No external logging library

### API Design (opencode/handler.ts)
- All exported functions return typed responses
- Wrap SDK result objects (`result.data`, `result.error`) with custom error messages
- `convertMarkdownToPlainText()`: converts Markdown responses to plain text for WeChat

### Data Storage
- All persistent data lives in `~/.weixin-opencode-bot/`
- Files: `credentials.json`, `config.json`, `sync-buf.txt`, `context-tokens.json`, `session-ids.json`
- Credentials file: set `chmod 0o600` after writing
