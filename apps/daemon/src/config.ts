import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface DaemonConfig {
  host: string;
  port: number;
  dataDir: string;
  dbPath: string;
  secretsPath: string;
  keystoreKeyPath: string;
}

export function resolveDefaultDataDir(): string {
  if (process.env.FORGEDESK_DATA_DIR?.trim()) {
    return path.resolve(process.env.FORGEDESK_DATA_DIR.trim());
  }
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    return path.join(localAppData, 'ForgeDesk');
  }
  return path.join(os.homedir(), '.forgedesk');
}

export function loadConfig(overrides?: Partial<DaemonConfig>): DaemonConfig {
  const dataDir = overrides?.dataDir ?? resolveDefaultDataDir();
  fs.mkdirSync(dataDir, { recursive: true });

  return {
    host: overrides?.host ?? process.env.FORGEDESK_HOST ?? '127.0.0.1',
    port: overrides?.port ?? Number(process.env.FORGEDESK_PORT ?? 4310),
    dataDir,
    dbPath: overrides?.dbPath ?? path.join(dataDir, 'forgedesk.db'),
    secretsPath: overrides?.secretsPath ?? path.join(dataDir, 'secrets.enc.json'),
    keystoreKeyPath: overrides?.keystoreKeyPath ?? path.join(dataDir, '.keystore.key'),
  };
}
