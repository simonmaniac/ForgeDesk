import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

interface EncryptedSecretsFile {
  version: 1;
  iv: string;
  tag: string;
  ciphertext: string;
}

export interface StoredSecrets {
  anthropicApiKey?: string;
}

export interface ResolvedKeyInfo {
  value: string | null;
  source: 'store' | 'env' | 'none';
  masked: string | null;
}

export function maskSecret(secret: string): string {
  const trimmed = secret.trim();
  if (trimmed.length <= 8) {
    return '••••••';
  }
  const prefix = trimmed.slice(0, Math.min(10, trimmed.length - 4));
  const suffix = trimmed.slice(-4);
  return `${prefix}••••••${suffix}`;
}

export class LocalKeyStore {
  constructor(
    private readonly secretsPath: string,
    private readonly keyPath: string,
  ) {}

  private getOrCreateMasterKey(): Buffer {
    if (fs.existsSync(this.keyPath)) {
      const hex = fs.readFileSync(this.keyPath, 'utf8').trim();
      const buf = Buffer.from(hex, 'hex');
      if (buf.length === 32) {
        return buf;
      }
    }

    fs.mkdirSync(path.dirname(this.keyPath), { recursive: true });
    const key = crypto.randomBytes(32);
    fs.writeFileSync(this.keyPath, key.toString('hex'), { encoding: 'utf8', mode: 0o600 });
    try {
      fs.chmodSync(this.keyPath, 0o600);
    } catch {
      // chmod is a no-op / unsupported on some Windows filesystems
    }
    return key;
  }

  readSecrets(): StoredSecrets {
    if (!fs.existsSync(this.secretsPath)) {
      return {};
    }

    try {
      const raw = fs.readFileSync(this.secretsPath, 'utf8');
      const parsed = JSON.parse(raw) as EncryptedSecretsFile;
      if (parsed.version !== 1 || !parsed.iv || !parsed.tag || !parsed.ciphertext) {
        return {};
      }
      const key = this.getOrCreateMasterKey();
      const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        key,
        Buffer.from(parsed.iv, 'base64'),
      );
      decipher.setAuthTag(Buffer.from(parsed.tag, 'base64'));
      const decrypted = Buffer.concat([
        decipher.update(Buffer.from(parsed.ciphertext, 'base64')),
        decipher.final(),
      ]).toString('utf8');
      return JSON.parse(decrypted) as StoredSecrets;
    } catch {
      return {};
    }
  }

  writeSecrets(secrets: StoredSecrets): void {
    fs.mkdirSync(path.dirname(this.secretsPath), { recursive: true });
    const key = this.getOrCreateMasterKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const plaintext = JSON.stringify(secrets);
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();

    const payload: EncryptedSecretsFile = {
      version: 1,
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      ciphertext: ciphertext.toString('base64'),
    };

    fs.writeFileSync(this.secretsPath, JSON.stringify(payload, null, 2), {
      encoding: 'utf8',
      mode: 0o600,
    });
    try {
      fs.chmodSync(this.secretsPath, 0o600);
    } catch {
      // Ignore on Windows
    }
  }

  setAnthropicApiKey(apiKey: string): void {
    const secrets = this.readSecrets();
    secrets.anthropicApiKey = apiKey.trim();
    this.writeSecrets(secrets);
  }

  clearAnthropicApiKey(): void {
    const secrets = this.readSecrets();
    delete secrets.anthropicApiKey;
    this.writeSecrets(secrets);
  }

  resolveAnthropicApiKey(): ResolvedKeyInfo {
    const stored = this.readSecrets().anthropicApiKey?.trim();
    if (stored) {
      return {
        value: stored,
        source: 'store',
        masked: maskSecret(stored),
      };
    }

    const fromEnv = process.env.ANTHROPIC_API_KEY?.trim();
    if (fromEnv) {
      return {
        value: fromEnv,
        source: 'env',
        masked: maskSecret(fromEnv),
      };
    }

    return {
      value: null,
      source: 'none',
      masked: null,
    };
  }
}
