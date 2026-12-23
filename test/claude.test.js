import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { askBuilder, askClaude } from '../lib/claude.js';

import { withFake } from '../fixtures/fake-helper.js';
const calls = (dir) => { try { return readFileSync(join(dir, 'calls'), 'utf8').length; } catch { return 0; } };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

const schema = { type: 'object', required: ['basics'], properties: { basics: { type: 'object', required: ['name'], properties: { name: { type: 'string' } } } } };
const ask = (o = {}) => askClaude({ prompt: 'SECRET-PROMPT hello', schema, timeoutMs: 5000, ...o });

test('valid reply is parsed', () => withFake('ok', async () => {
  assert.equal((await ask()).basics.name, 'Ada');
}));

test('structured_output field is preferred when present', () => withFake('structured', async () => {
  assert.equal((await ask()).basics.name, 'Ada');
}));

test('reply wrapped in markdown fences is parsed', () => withFake('fenced', async () => {
  assert.equal((await ask()).basics.name, 'Ada');
}));

test('invalid then valid reply: retried once', () => withFake('bad-then-ok', async (dir) => {
  assert.equal((await ask()).basics.name, 'Ada');
  assert.equal(calls(dir), 2);
}));

test('invalid twice: clear error after exactly two calls', () => withFake('bad-twice', async (dir) => {
  await assert.rejects(ask(), /not valid JSON/);
  assert.equal(calls(dir), 2);
}));

test('schema-invalid reply twice: clear error', () => withFake('invalid-shape', async (dir) => {
  await assert.rejects(ask(), /basics\.name/);
  assert.equal(calls(dir), 2);
}));

test('hang: child killed, timeout error, process gone', () => withFake('hang', async (dir) => {
  await assert.rejects(ask({ timeoutMs: 1500 }), /timed out/);
  assert.equal(calls(dir), 1, 'timeout is not retried');
  assert.equal(alive(Number(readFileSync(join(dir, 'pid'), 'utf8'))), false);
}));

test('non-zero exit: error has stderr excerpt, never the prompt', () => withFake('exit1', async () => {
  await assert.rejects(ask(), (e) => /exited with code 1/.test(e.message) && /boom: auth failed/.test(e.message) && !e.message.includes('SECRET-PROMPT'));
}));

test('oversize stdout: child killed, error thrown', () => withFake('huge', async (dir) => {
  await assert.rejects(ask({ timeoutMs: 20000 }), /too much output/);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(alive(Number(readFileSync(join(dir, 'pid'), 'utf8'))), false);
}));

test('prompt goes via stdin; flags disable tools, sessions and settings', () => withFake('ok', async (dir) => {
  await ask();
  assert.ok(readFileSync(join(dir, 'prompt'), 'utf8').includes('SECRET-PROMPT'));
  const args = JSON.parse(readFileSync(join(dir, 'args'), 'utf8'));
  assert.ok(!args.some((a) => a.includes('SECRET-PROMPT')));
  for (const f of ['-p', '--no-session-persistence', '--json-schema', '--strict-mcp-config', '--disable-slash-commands']) assert.ok(args.includes(f), f);
  assert.equal(args[args.indexOf('--tools') + 1], '');
  assert.equal(args[args.indexOf('--setting-sources') + 1], '');
  assert.equal(args[args.indexOf('--model') + 1], 'haiku');
}));

test('JOBSEEK_MODEL overrides the model flag', () => withFake('ok', async (dir) => {
  const saved = process.env.JOBSEEK_MODEL;
  process.env.JOBSEEK_MODEL = 'opus';
  try { await ask(); } finally { saved === undefined ? delete process.env.JOBSEEK_MODEL : process.env.JOBSEEK_MODEL = saved; }
  const args = JSON.parse(readFileSync(join(dir, 'args'), 'utf8'));
  assert.equal(args[args.indexOf('--model') + 1], 'opus');
}));

test('Writing gets the stronger model and other tasks the cheaper one, never the CLI default', () => withFake('reply', async (dir) => {
  writeFileSync(join(dir, 'reply.json'), '{}');
  for (const [provider, write, simple] of [['claude', 'sonnet', 'haiku'], ['codex', 'gpt-6.2-sol', 'gpt-6-luna']])
    for (const [task, model] of [['write', write], [undefined, simple]]) {
      await askBuilder(provider, 'x', { type: 'object' }, { task });
      const args = JSON.parse(readFileSync(join(dir, 'args'), 'utf8'));
      assert.equal(args[args.indexOf('--model') + 1], model);
    }
}));
