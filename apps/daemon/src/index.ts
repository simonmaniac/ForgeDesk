import { createDaemonServer } from './server.js';

async function main() {
  const ctx = await createDaemonServer({ logger: false });
  const { app, config } = ctx;

  await app.listen({
    host: config.host,
    port: config.port,
  });

  const settings = ctx.settingsService.getStatus();
  console.log(`[ForgeDesk Daemon] Läuft auf http://${config.host}:${config.port}`);
  console.log(`[ForgeDesk Daemon] Datenverzeichnis: ${config.dataDir}`);
  console.log(
    `[ForgeDesk Daemon] Anthropic API-Key: ${
      settings.anthropicKeyConfigured
        ? `konfiguriert (${settings.anthropicKeySource}, ${settings.anthropicKeyMasked})`
        : 'nicht gesetzt (bitte in Einstellungen oder via ANTHROPIC_API_KEY setzen)'
    }`,
  );

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n[ForgeDesk Daemon] Beende sauber (${signal})...`);
    try {
      await ctx.close();
    } finally {
      process.exit(0);
    }
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[ForgeDesk Daemon] Startfehler:', err);
  process.exit(1);
});
