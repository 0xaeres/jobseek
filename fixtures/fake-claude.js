#!/usr/bin/env node
// Fake `claude` CLI. Mode: FAKE_CLAUDE_MODE. Logs: FAKE_CLAUDE_DIR/{calls,prompt,pid,count}.
import { appendFileSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.env.FAKE_CLAUDE_DIR;
const mode = process.env.FAKE_CLAUDE_MODE;
if (dir) { appendFileSync(join(dir, 'calls'), 'x'); writeFileSync(join(dir, 'pid'), String(process.pid)); }
let prompt = '';
process.stdin.setEncoding('utf8');
for await (const c of process.stdin) prompt += c;
// The second read is its own call. Its reply comes from second.json, where "fail" stands for a broken CLI.
const second = prompt.startsWith('Check a cover letter and email');
if (dir) {
  writeFileSync(join(dir, second ? 'second-prompt' : 'prompt'), prompt);
  writeFileSync(join(dir, second ? 'second-args' : 'args'), JSON.stringify(process.argv.slice(2)));
}
const good = { basics: { name: 'Ada' }, work: [{ name: 'X', highlights: ['did a thing'] }] };
const env = (result) => JSON.stringify({ type: 'result', is_error: false, result });
const calls = dir ? readFileSync(join(dir, 'calls'), 'utf8').length : 1;

if (mode === 'reply' && second) {
  const reply = existsSync(join(dir, 'second.json')) ? readFileSync(join(dir, 'second.json'), 'utf8') : '{"unsupported":[]}';
  if (reply === 'fail') process.exit(1);
  console.log(process.argv[2] === 'exec' ? reply : env(reply));
}
else if (mode === 'ok') console.log(env(JSON.stringify(good)));
else if (mode === 'structured') console.log(JSON.stringify({ type: 'result', is_error: false, result: '', structured_output: good }));
else if (mode === 'fenced') console.log(env('```json\n' + JSON.stringify(good) + '\n```'));
else if (mode === 'bad-then-ok') console.log(env(calls === 1 ? 'not json at all' : JSON.stringify(good)));
else if (mode === 'bad-twice') console.log(env('not json at all'));
else if (mode === 'invalid-shape') console.log(env(JSON.stringify({ basics: { name: 5 } })));
else if (mode === 'reply' && process.argv[2] === 'exec') console.log(readFileSync(join(dir, 'reply.json'), 'utf8'));
else if (mode === 'reply') console.log(env(readFileSync(join(dir, 'reply.json'), 'utf8')));  // tests write reply.json into the dir first
else if (mode === 'exit1') { console.error('boom: auth failed'); process.exit(1); }
else if (mode === 'limit') { console.error('log line\n'.repeat(2000) + 'ERROR: You’ve hit your usage limit. Visit https://example.com/usage or try again at Dec 23rd, 2026 12:27 AM.'); process.exit(1); }
else if (mode === 'huge') { const chunk = 'a'.repeat(65536); for (;;) if (!process.stdout.write(chunk)) await new Promise((r) => process.stdout.once('drain', r)); }
else if (mode === 'hang') setInterval(() => {}, 1000);
