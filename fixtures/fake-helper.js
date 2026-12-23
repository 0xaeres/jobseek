import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const FAKE = fileURLToPath(new URL('./fake-claude.js', import.meta.url));

// Run fn with both CLIs replaced by the fake in `mode`; returns { dir } for log inspection.
export async function withFake(mode, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'fake-claude-'));
  const bin = join(dir, 'claude');
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" "$@"\n`, { mode: 0o755 });
  const saved = { ...process.env };
  Object.assign(process.env, { CLAUDE_BIN: bin, CODEX_BIN: bin, FAKE_CLAUDE_MODE: mode, FAKE_CLAUDE_DIR: dir });
  try { return await fn(dir); }
  finally { for (const k of ['CLAUDE_BIN', 'CODEX_BIN', 'FAKE_CLAUDE_MODE', 'FAKE_CLAUDE_DIR']) k in saved ? process.env[k] = saved[k] : delete process.env[k]; }
}
