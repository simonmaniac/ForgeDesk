# Architektur- & Umsetzungsplan: Lokaler KI-Projekt-Orchestrator (Arbeitstitel: `ForgeDesk`)

## 1. Zielbild & Kernproblem

Ziel ist eine eigene, lokal auf Windows laufende Projektverwaltungs- und Multi-Agent-Oberfläche im Stil von **Claude Projects (Beta)** – aber **provider-unabhängig (BYOK)** und **nativ auf der eigenen Maschine** statt in einer isolierten Cloud-Sandbox.

### Was das Tool löst
1. **API-Guthaben & freie Modellwahl nutzen:** Das monatliche Claude-Ultra-API-Guthaben (200 USD/Monat) lässt sich direkt über den `ANTHROPIC_API_KEY` (via `@anthropic-ai/claude-agent-sdk`) verbrauchen. Zusätzlich lassen sich beliebige weitere Provider einbinden (OpenAI, Gemini, OpenRouter, DeepSeek, lokale Modelle via Ollama/LM Studio) – frei wählbar pro Projekt, Koordinator oder einzelnem Thread.
2. **Koordinator-statt-Tab-Chaos:** Pro Projekt gibt es einen übergeordneten **Koordinator**, der Aufgaben zerlegt, parallele **Worker-Threads** startet/überwacht und alle offenen Fragen, Merge-Freigaben und kritischen Aktionen als strukturierte **Entscheidungskarten („Needs you“)** bündelt.
3. **Echter Windows- & Infrastruktur-Zugriff:** Projekte können nicht nur ein einzelnes GitHub-Repo umfassen, sondern **mehrere lokale Ordner, Git-Repos, PowerShell-Umgebungen, Hyper-V-Hosts, SSH-Ziele (z. B. Proxmox/Testlab) und MCP-Server**.

---

## 2. Systemarchitektur (2-Schichten-Prinzip)

Statt den kompletten Coding-Agent-Loop (File-Diffs, Prompt-Caching, Context-Compaction) neu zu erfinden, trennt die Architektur sauber zwischen **eigener Control Plane (UI + Orchestrator-Daemon)** und **austauschbaren Agent-Engines**.

```mermaid
flowchart TB
    subgraph UI["Frontend (React + Vite + Tailwind, optional Tauri Desktop)"]
        SB["Projekt-Sidebar & Budget"]
        CO["Koordinator-Chat & Needs-You-Cards"]
        TH["Thread-Inspector, Diffs & MEMORY.md"]
    end

    subgraph Daemon["Lokaler Backend-Daemon (Node.js + TypeScript + Fastify + SQLite)"]
        API["REST & WebSocket Event-Bus"]
        ORCH["Koordinator & Thread Manager"]
        GATE["Permission Gate & Decision Queue"]
        WT["Git Worktree & gh-CLI Manager"]
        COST["Token- & Budget-Tracker"]
        DB[("SQLite DB + Projekt-MEMORY.md")]
    end

    subgraph Engines["Pluggable Agent Engines (Einheitliches Adapter-Interface)"]
        E1["Claude Agent SDK (@anthropic-ai/claude-agent-sdk)"]
        E2["Multi-Provider Engine (OpenCode SDK / Vercel AI SDK)"]
    end

    subgraph Host["Lokale Windows-Maschine & Tools"]
        GIT["Lokale Repos & Git Worktrees"]
        PS["PowerShell / Hyper-V / SSH"]
        MCP["MCP-Server (GitHub, DB, Tickets, ...)"]
    end

    UI <--> API
    API <--> ORCH
    ORCH <--> GATE
    ORCH <--> WT
    ORCH <--> COST
    ORCH <--> DB
    ORCH <--> E1
    ORCH <--> E2
    E1 --> Host
    E2 --> Host
```

### Empfohlener Tech-Stack
| Schicht | Empfehlung | Begründung |
|---|---|---|
| **Monorepo** | `pnpm` Workspaces + TypeScript | Ein gemeinsames Typsystem zwischen Frontend, Daemon und Engine-Adaptern. |
| **Frontend** | React 19 + Vite + Tailwind CSS + shadcn/ui | Extrem schnell zu bauen, moderner Dark-Mode wie im Screenshot, später 1:1 in Tauri verpackbar. |
| **Backend-Daemon** | Node.js (v22+) + Fastify + WebSockets | Läuft nativ auf Windows, startet lokal mit einem Befehl (`pnpm dev`), voller Zugriff auf PowerShell, Git, `gh`, Hyper-V. |
| **Datenbank** | SQLite (`better-sqlite3` + Drizzle ORM) | Null Infrastruktur-Overhead, 1 lokale Datei, extrem schnell, leicht zu sichern. |
| **Engine 1 (Anthropic)** | `@anthropic-ai/claude-agent-sdk` | Nutzt direkt `ANTHROPIC_API_KEY` (verbraucht deine 200 USD Ultra-API-Credits), inkl. echter Claude-Code-Tools, Prompt-Caching und Session-`resume`. |
| **Engine 2 (Multi-BYOK)** | `@opencode/sdk` (lokaler `opencode serve`) *oder* eigener Vercel-AI-SDK-Loop | Einheitlicher Zugriff auf OpenAI, Gemini, OpenRouter, Ollama/LM Studio im Format `provider/model`. |
| **Desktop (Phase 4)** | Tauri v2 (optional) | Macht aus der lokalen Web-App eine echte Windows-App mit System-Tray und Toast-Notifications bei neuen Decision-Cards. |

> [!TIP]
> **Warum erst Web-App auf `localhost` und später optional Tauri?**
> Im Browser entwickelst und debuggst du doppelt so schnell (DevTools, Hot Reload, keine Windows-WebView-Rebuilds). Da das Backend ohnehin ein lokaler Node-Daemon ist, hat die App schon am ersten Tag 100 % lokalen Windows-/PowerShell-/Hyper-V-Zugriff.

---

## 3. Kernkonzepte & Datenmodell

### 3.1 Projekte (`projects`)
Ein Projekt ist mehr als ein Ordner – es ist ein dauerhafter Arbeitsbereich:
* **Metadaten:** `id`, `name`, `icon`, `pinned`, `defaultEngine`, `defaultModel`, `permissionProfile`
* **Verknüpfte Ressourcen (`project_targets`):**
  * 0..n lokale Verzeichnisse / Git-Repos (mit optionalem GitHub-Repo `owner/name`)
  * 0..n Infra-Kontexte (z. B. Hyper-V lokal, SSH-Profil für Proxmox/Testlab)
  * 0..n projektbezogene MCP-Server
* **Geteilter Kontext (Dateien auf Disk im Projekt-Datenordner):**
  * `INSTRUCTIONS.md` – feste Spielregeln, Coding-Conventions, Infrastruktur-Hinweise
  * `MEMORY.md` – lebendes Projektwissen, das Koordinator und Threads lesen und aktualisieren können

### 3.2 Der Koordinator (`coordinator_sessions`)
Jedes Projekt hat **einen persistenten Koordinator-Chat** (mit `resume`-fähiger Session-ID und sauberer Kontext-Kompaktierung). Der Koordinator bekommt über einen lokalen In-Process-MCP-Server eigene Orchestrierungs-Tools:
* `spawn_thread(title, goal, targetId, mode, engine?, model?)` – startet einen neuen Worker-Thread
* `list_threads()` / `get_thread_report(threadId)` – liest Status, Zusammenfassung, PR-Link und offene Fragen
* `steer_thread(threadId, instruction)` – gibt einem laufenden oder pausierten Thread eine Folgeanweisung
* `create_decision_card(threadId?, title, question, options[], allowFreeText)` – legt eine klickbare Entscheidungskarte in den Koordinator-Stream und die „Needs you“-Inbox
* `update_project_memory(section, content)` – pflegt zentrale Entscheidungen ins `MEMORY.md`

### 3.3 Worker-Threads (`threads`)
Ein Thread bearbeitet genau ein abgegrenztes Thema (z. B. *„Artikeltexter einfacher bedienbar machen“* oder *„Testlab Instanz-Skripte + NAT-Netz“*).
* **Ausführungsmodi (`workspace_mode`):**
  * `git_worktree`: Legt automatisch einen isolierten `git worktree` + Branch an (Standard für parallele Code-Arbeit im selben Repo – keine Dateikonflikte!).
  * `direct_folder`: Arbeitet direkt im Zielverzeichnis (z. B. bei nicht-Git-Ordnern oder wenn bewusst im Hauptverzeichnis gearbeitet wird).
  * `infra_shell`: Kein Code-Worktree, Fokus auf PowerShell / Hyper-V / SSH / Diagnose.
* **Status-Lebenszyklus:** `queued` → `running` → `waiting_for_user` (bei offener Decision Card) → `idle` (bereit für Follow-ups) → `completed` / `archived` / `failed`.
* **Persistenz:** Speichert `engine`, `model`, `externalSessionId` (für echtes Resume nach Neustart), `branchName`, `worktreePath`, `prUrl` / `prNumber`.

### 3.4 Entscheidungskarten (`decision_cards`) – das Herzstück der UX
Sowohl der Koordinator als auch Worker-Threads (oder das Permission-Gate bei kritischen Befehlen) können eine Decision Card erzeugen:
* Struktur: `title`, `summary`, `options: [{ key: "A", label, description, recommended?: boolean }]`, `allowFreeText: true`, optional `pendingToolCallId`
* Sobald du auf **A**, **B** oder eine eigene Antwort klickst, wird das Ergebnis automatisch an den wartenden Thread (oder Koordinator) zurückgespielt und der Thread läuft nahtlos weiter.

### 3.5 Token- & Budget-Tracking (`usage_logs`)
Jeder Turn speichert `provider`, `model`, `inputTokens`, `outputTokens`, `cacheReadTokens`, `cacheWriteTokens` und die berechneten USD-Kosten.
* **Monats-Balken in der Sidebar:** z. B. `Anthropic API: 64,20 / 200,00 USD (32 %)`.
* **Pro-Projekt- & Pro-Thread-Anzeige:** Sofort sichtbar, welcher Thread teuer wird (inkl. Prompt-Cache-Hit-Rate).
* **Optionales Budget-Limit:** Pausiert einen Thread mit Decision Card, falls er ein definiertes Limit (z. B. 5 USD) überschreitet.

---

## 4. UI-Aufbau (3-Spalten-Interface)

Orientiert an deinem Screenshot, aber gezielt für BYOK & lokale Kontrolle erweitert:

1. **Linke Spalte (Navigation & Überblick):**
   * `+ Neues Projekt`, Globale Suche, **„Needs you“-Filter** (zeigt alle offenen Entscheidungskarten projektübergreifend)
   * `Angepinnt` & alle Projekte (mit Live-Badge: z. B. `2 aktiv · 1 wartet`)
   * Unten: Provider-Status & monatliches API-Budget-Widget + Einstellungen (API-Keys, Standardmodelle, MCP-Server)
2. **Mittlere Spalte (Koordinator):**
   * Projekt-Header mit verknüpften Repos/Targets und Permission-Badge
   * Oben fixierbarer **„Needs you“-Block** (kompakte Liste aller Threads, die auf dich warten, plus anklickbare Decision-Cards direkt im Stream)
   * Koordinator-Konversation mit verlinkten Thread-Referenzen und PR-Badges (z. B. `#877`)
   * Eingabefeld (*„Frage stellen oder Aufgabe starten…“*) mit Modell-Selector
3. **Rechte Spalte (Inspector / Arbeitsbereich):**
   * Tabs: **`Threads (n)`** | **`Kontext (MEMORY / Repos)`** | **`Diffs & PRs`**
   * Im Thread-Tab: Live-Aktivitätsstream, klappbare Tool-Aufrufe, Checkliste der Arbeitsschritte, Live-Timer bei laufenden Befehlen, PR-Status-Badge und direktes Eingabefeld **`Diesen Thread steuern…`** (inkl. Modellwechsel für genau diesen Thread).

---

## 5. Sicherheits- & Berechtigungskonzept (Windows, PowerShell & Hyper-V)

Da Threads lokale Shell-Befehle und Hyper-V-Cmdlets ausführen dürfen, braucht es einen praxistauglichen Schutz ohne nervige Klick-Orgie:

| Profil | Automatisch erlaubt | Erzeugt automatisch Decision Card (Freigabe) |
|---|---|---|
| `read_only` | Lesen, Suche, `git status/diff/log`, `Get-VM` | Alle Schreib- & Shell-Änderungen |
| `safe_auto` | Lesen, Dateiedits im eigenen Worktree, lokale Tests/Builds | `git push`, `gh pr merge`, System-/Hyper-V-Änderungen, Befehle außerhalb des Worktrees |
| `confirm_destructive` *(Standard)* | Alles aus `safe_auto` + `git commit`, normale Dev- & Diagnose-Befehle | Destruktive/externe Aktionen (`Remove-VM`, `Stop-VM -Force`, `git push --force`, `gh pr merge`, `rm -rf`, DB-Drops, produktive Deploys) |
| `full_auto` | Alles ohne Rückfrage (nur für isolierte Testlabs empfohlen) | Nur bei Erreichen des Kosten-Limits |

* **Secrets & API-Keys:** Gespeichert in einer lokalen, `.gitignore`-geschützten Konfigurationsdatei (oder Windows Credential Manager / verschlüsselter Store) – **niemals** im Git-Repo.
* **Audit-Log:** Jeder ausgeführte Shell-/PowerShell-Befehl wird mit Exit-Code, Arbeitsverzeichnis, Zeitstempel und Thread-ID in SQLite protokolliert.

---

## 6. Repo-Struktur (Monorepo)

```text
forgedesk/
├── docs/
│   └── PLAN.md                  # Dieser Plan als Referenz für alle Sessions
├── apps/
│   ├── web/                     # React + Vite + Tailwind + shadcn/ui (3-Spalten-UI)
│   └── daemon/                  # Lokaler Node.js-Backend-Daemon (Windows-nativ)
│       └── src/
│           ├── api/             # Fastify REST-Routen & WebSocket-Server
│           ├── db/              # Drizzle Schema & SQLite-Migrationen
│           ├── engines/
│           │   ├── types.ts     # Einheitliches AgentEngineAdapter-Interface
│           │   ├── claude.ts    # @anthropic-ai/claude-agent-sdk Adapter
│           │   └── multi.ts     # OpenCode SDK / Multi-Provider Adapter
│           ├── orchestrator/    # Koordinator-MCP-Tools, Thread-Lifecycle, Decision-Queue
│           ├── workspace/       # Git-Worktree-Manager, gh-CLI-Integration, MEMORY.md
│           ├── security/        # Permission-Gate, Command-Classifier, Key-Store
│           └── costs/           # Token-Tracking & Preis-Tabelle
├── packages/
│   └── shared/                  # Geteilte Zod-Schemas, Event-Typen, DTOs
├── package.json
└── pnpm-workspace.yaml
```

---

## 7. Phasenplan (Schrittweise Umsetzung)

### Phase 1 – Lauffähiger Kern-MVP (Fundament + echte Claude-API-Threads)
* Monorepo (`pnpm`), SQLite/Drizzle-Setup, Fastify-Server + WebSocket-Live-Stream
* Sicherer lokaler API-Key-Store (Anthropic Key + Budget-Einstellung)
* `AgentEngineAdapter` + **Claude Agent SDK Adapter** (mit `ANTHROPIC_API_KEY`, Streaming, `resume` und Token-/Kosten-Tracking)
* 3-Spalten-Grund-UI: Projekte anlegen, lokale Ordner/Repos verknüpfen, Threads starten, Live-Tool-Ausgaben sehen, direkt im Thread weitersteuern

> **Meilenstein 1:** Du kannst ab sofort produktiv mit deinem 200-USD-Anthropic-API-Guthaben lokal an deinen Projekten arbeiten und siehst live den Verbrauch.

### Phase 2 – Der Koordinator-Workflow & Git-Worktrees
* Koordinator-Session pro Projekt mit eigenem In-Process-MCP-Server (`spawn_thread`, `list_threads`, `steer_thread`, `create_decision_card`, `update_project_memory`)
* Interaktive **Decision Cards** + **„Needs you“-Übersicht** (wie im Screenshot)
* Automatischer **Git-Worktree-Manager** (isoliertes Branching pro Code-Thread, Cleanup nach Merge)
* Kontext-Tab rechts mit editierbarer `INSTRUCTIONS.md` & `MEMORY.md`

> **Meilenstein 2:** Das volle Claude-Projects-Gefühl – lokal auf deiner Maschine.

### Phase 3 – Multi-Provider (BYOK), GitHub-PRs & Windows/Hyper-V-Härtung
* Zweiter Engine-Adapter (**OpenCode SDK** oder **Vercel AI SDK**) für OpenAI, Gemini, OpenRouter, DeepSeek und lokale Modelle (Ollama/LM Studio)
* Freie Modellwahl pro Projekt, Koordinator und einzelnem Thread
* Permission-Gate (`read_only` / `safe_auto` / `confirm_destructive` / `full_auto`) mit automatischen Approval-Cards für kritische PowerShell-/Hyper-V-/Git-Befehle
* `gh`-CLI-Integration: PR-Badges (`#877`), Diff-Ansicht im rechten Panel, 1-Klick-Merge-Freigabe über Decision Card

### Phase 4 – Komfort & Feinschliff
* Optionaler **Tauri-v2-Desktop-Wrapper** (native Windows-App + Toast-Benachrichtigungen, wenn ein Thread eine Entscheidung braucht)
* MCP-Server-Konfiguration pro Projekt (z. B. Datenbank, Mantis/Jira, eigene Tools)
* Thread-Forking (`fork_session`), globales Audit-Log und Projekt-Templates
