import { cli } from './cli.js';
import { spawn } from 'node:child_process';
import { HttpError } from './store.js';

const active = new Set();

export function stopProviders() {
  for (const child of active) child.kill('SIGKILL');
}

// The CLI defaults are far pricier. Letters, emails and resume edits get the stronger model.
export const MODELS = { claude: { write: 'sonnet', simple: 'haiku' }, codex: { write: 'gpt-6.2-sol', simple: 'gpt-6-luna' } };

const MAX_OUT = 2_000_000;
const fail = (m) => new HttpError(502, m);

// Flags: -p print mode; json envelope; --json-schema structured output; --tools "" no tool use;
// no session persistence; --setting-sources "" skips user/project/local settings (hooks, plugin
// config); --strict-mcp-config (no --mcp-config given) = no MCP servers; no skills/commands.
// (--bare would be tighter but only works with ANTHROPIC_API_KEY, not OAuth login.)
const args = (schema, search, model) => ['-p', '--output-format', 'json', '--json-schema', JSON.stringify(schema),
  '--model', process.env.JOBSEEK_MODEL || model, ...(search ? ['--tools','WebSearch','--allowedTools','WebSearch'] : ['--tools','']), '--no-session-persistence', '--setting-sources', '', '--strict-mcp-config', '--disable-slash-commands'];

const envelopeResult = (out) => { try { return String(JSON.parse(out).result ?? ''); } catch { return out.trim(); } };

function run(prompt, schema, timeoutMs, codex = false, search = false, model = MODELS.claude.simple) {
  return new Promise((resolve, reject) => {
    const { bin, env } = cli(codex ? 'codex' : 'claude');
    const child = codex ? spawn(bin, [
      'exec', '--ephemeral', '--skip-git-repo-check', '--ignore-user-config', '--sandbox', 'read-only', '--model', model,
      '--disable', 'shell_tool', '--disable', 'unified_exec', '--disable', 'apps',
      '-c', search ? 'web_search="live"' : 'web_search="disabled"', '-c', 'model_reasoning_effort="low"', '-'
    ], { env, cwd: '/', stdio: ['pipe', 'pipe', 'pipe'] }) : spawn(bin, args(schema, search, model), { env, stdio: ['pipe', 'pipe', 'pipe'] });
    active.add(child);
    let out = '', err = '', size = 0, error;
    const stop = (e) => { error ??= e; child.kill('SIGKILL'); };
    const timer = setTimeout(() => stop(fail(`claude timed out after ${timeoutMs} ms`)), timeoutMs);
    child.stdout.on('data', (d) => { out += d; if ((size += d.length) > MAX_OUT) stop(fail('claude produced too much output')); });
    child.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    child.stdin.on('error', () => {});
    child.on('error', (e) => stop(fail(`cannot run claude: ${e.message}`)));
    child.on('close', (code) => {  // close = process gone and streams drained
      active.delete(child);
      clearTimeout(timer);
      if (error) reject(error);
      else if (code !== 0) reject(fail(`claude exited with code ${code}: ${(err.trim() || envelopeResult(out)).slice(-300)}`));
      else resolve(out);
    });
    child.stdin.end(prompt);
  });
}

function extract(out) {
  let env;
  try { env = JSON.parse(out); } catch { throw new Error('reply is not valid JSON'); }
  if (env?.is_error) throw fail(`claude error: ${String(env.result).slice(0, 300)}`);
  if (env?.structured_output) return env.structured_output;
  const text = String(env?.result ?? '').trim().replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?```$/, '');
  try { return JSON.parse(text); } catch { throw new Error('reply is not valid JSON'); }
}

// Minimal JSON Schema subset: type, properties, required, items, enum.
export function check(v, s, path = '$') {
  const t = s.type;
  const ok = t === undefined || (t === 'array' ? Array.isArray(v) : t === 'object' ? v !== null && typeof v === 'object' && !Array.isArray(v)
    : t === 'integer' ? Number.isInteger(v) : typeof v === t);
  if (!ok) throw new Error(`${path} must be ${t}`);
  if (s.enum && !s.enum.includes(v)) throw new Error(`${path} must be one of ${s.enum.join(', ')}`);
  for (const k of s.required ?? []) if (v[k] === undefined) throw new Error(`${path}.${k} is required`);
  for (const [k, sub] of Object.entries(s.properties ?? {})) if (v?.[k] !== undefined) check(v[k], sub, `${path}.${k}`);
  if (s.items) v.forEach((x, i) => check(x, s.items, `${path}[${i}]`));
}

export async function askClaude({ prompt, schema, timeoutMs = 120_000 }) {
  let last;
  for (let i = 0; i < 2; i++) {
    const out = await run(prompt, schema, timeoutMs);  // spawn/timeout/exit errors are not retried
    try { const v = extract(out); check(v, schema); return v; } catch (e) { if (e instanceof HttpError) throw e; last = e; }
  }
  throw fail(`claude returned an unusable reply twice: ${last.message}`);
}

// A builder turn costs one invocation. Keep provider diagnostics out of the browser.
export async function askBuilder(provider, prompt, schema, {search = false, task = 'simple'} = {}) {
  if (!['claude', 'codex'].includes(provider)) throw new HttpError(400, 'Choose Claude Code or Codex');
  try {
    const codex = provider === 'codex';
    const out = await run(prompt, schema, search ? 300000 : 150000, codex, search, MODELS[provider][task]);
    const value = codex ? extract(JSON.stringify({ result: out })) : extract(out);
    check(value, schema);
    return value;
  } catch (error) {
    if (/usage limit|limit reached|hit your limit/i.test(error.message)) {
      const reset = /(?:try again at|resets?(?: at)?) ([\w ,:]{3,40}(?:AM|PM))/i.exec(error.message)?.[1];
      throw new HttpError(429, `${provider === 'codex' ? 'Codex' : 'Claude Code'} has reached its usage limit. ${reset ? 'It resets at ' + reset + '. ' : ''}Switch to the other assistant or try again later.`);
    }
    throw fail(`No usable response from ${provider}. Check your CLI login or shorten the request and try again.`);
  }
}
