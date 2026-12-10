# ForgeDesk

Lokaler KI-Projekt-Orchestrator (BYOK Multi-Agent Control Plane) auf Basis von Node.js, Fastify, SQLite/Drizzle, React 19 + Tailwind CSS und `@anthropic-ai/claude-agent-sdk`.

Architektur- und Phasenplan siehe [`docs/PLAN.md`](docs/PLAN.md).

## Voraussetzungen (Windows PowerShell / Linux / macOS)

- **Node.js** `>= 22.0.0`
- **pnpm** `>= 10.0.0`
- **Git** (optional `gh` CLI für Phase 3)
- **Anthropic API-Key** (`ANTHROPIC_API_KEY` oder direkt in den ForgeDesk-Einstellungen hinterlegbar)

> Hinweis: `@anthropic-ai/claude-agent-sdk` liefert sein natives Claude-Code-Binary für Windows (`win32-x64`) und Linux (`linux-x64`) direkt mit – eine separate globale `claude`-CLI-Installation ist nicht erforderlich.

## Schnellstart (Windows PowerShell)

```powershell
pnpm install
pnpm dev
```

Danach im Browser öffnen: **http://127.0.0.1:5173**

- **Web-UI (Vite):** `http://127.0.0.1:5173` (proxied `/api` & `/ws` automatisch zum lokalen Daemon)
- **Backend-Daemon (Fastify + WebSocket):** `http://127.0.0.1:4310`
- **Lokale Daten & verschlüsselter Key-Store:**
  - Windows: `%LOCALAPPDATA%\ForgeDesk`
  - Linux/macOS: `~/.forgedesk`
  - (über `FORGEDESK_DATA_DIR` konfigurierbar – niemals im Git-Repo!)

## Wichtige Skripte

```powershell
pnpm dev          # Startet Daemon + Web-UI parallel
pnpm build        # Baut shared, daemon und web
pnpm typecheck    # TypeScript-Prüfung über alle Packages
pnpm test         # Führt die Daemon-Tests (Vitest) aus
```
