import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { HttpError } from './store.js';

const sendScope = 'https://www.googleapis.com/auth/gmail.send';
const folder = join(homedir(), '.config', 'jobseek');
const file = join(folder, 'gmail.json');
const reconnect = () => new HttpError(401, 'Reconnect Gmail and approve permission to send email.');

function readAccount() {
  try { return JSON.parse(readFileSync(file, 'utf8')); }
  catch (err) {
    if (err.code === 'ENOENT') return {};
    throw new HttpError(500, 'Cannot read local Gmail settings.');
  }
}

function storeAccount(account) {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const tmp = file + '.' + randomUUID();
  writeFileSync(tmp, JSON.stringify(account), { mode: 0o600, flag: 'wx' });
  renameSync(tmp, file);
}

export function gmailConnection({ read = readAccount, write = storeAccount, client = null, fetcher = fetch } = {}) {
  let pending;
  // Loaded when Gmail is first used, because most sessions never use it.
  const open = async (...args) => new (client ?? (await import('google-auth-library')).OAuth2Client)(...args);
  function status() {
    const account = read();
    return { configured: !!account.id, email: account.email || '' };
  }

  async function connect(installed, port) {
    const saved = read();
    const id = installed?.client_id ?? saved.id;
    const secret = installed?.client_secret ?? saved.secret;
    if (typeof id !== 'string' || !/^[\w-]+\.apps\.googleusercontent\.com$/.test(id) ||
        typeof secret !== 'string' || !secret || secret.length > 512)
      throw new HttpError(400, 'Select the Desktop app OAuth client JSON downloaded from Google Cloud.');
    const oauth = await open(id, secret, `http://127.0.0.1:${port}/oauth/google`);
    const { codeVerifier, codeChallenge } = await oauth.generateCodeVerifierAsync();
    const state = randomUUID();
    pending = { state, oauth, codeVerifier, id, secret, expires: Date.now() + 600000 };
    return { url: oauth.generateAuthUrl({
      scope: ['openid', 'email', sendScope], access_type: 'offline', prompt: 'select_account consent',
      state, code_challenge: codeChallenge, code_challenge_method: 'S256'
    }) };
  }

  async function callback(params) {
    const attempt = pending;
    if (!attempt || attempt.exchanging || attempt.expires < Date.now() || params.get('state') !== attempt.state)
      throw new HttpError(400, 'Expired or invalid sign-in. Start again in Jobseek.');
    pending = { exchanging: true };
    const exchange = pending;
    const code = params.get('code');
    if (!code) throw new HttpError(400, 'Gmail sign-in cancelled. Return to Jobseek to retry.');
    const { oauth, id, secret, codeVerifier } = attempt;
    try {
      const { tokens } = await oauth.getToken({ code, codeVerifier });
      if (!tokens.refresh_token || !tokens.scope?.split(' ').includes(sendScope)) throw reconnect();
      const ticket = await oauth.verifyIdToken({ idToken: tokens.id_token, audience: id });
      const profile = ticket.getPayload();
      if (pending !== exchange || !profile?.email_verified || !profile.email) throw reconnect();
      pending = null;
      write({ id, secret, email: profile.email, refresh: tokens.refresh_token });
    } catch {
      throw new HttpError(400, 'Could not connect Gmail. Check the Desktop client, test user and Gmail send permission.');
    }
  }

  async function disconnect() {
    pending = null;
    const { id, secret, refresh } = read();
    if (!id) return {};
    write({ id, secret });
    if (!refresh) return {};
    try { await (await open(id, secret)).revokeToken(refresh); }
    catch { return { warning: 'Disconnected locally. Remove Jobseek access from your Google Account too.' }; }
    return {};
  }

  async function send(from, raw) {
    const { email, id, secret, refresh } = read();
    if (!refresh || email !== from) throw reconnect();
    const oauth = await open(id, secret);
    oauth.setCredentials({ refresh_token: refresh });
    let token;
    try { token = (await oauth.getAccessToken()).token; }
    catch { throw reconnect(); }
    if (!token || read().refresh !== refresh) throw reconnect();
    // Never replay a send after an ambiguous network failure.
    let response;
    try {
      response = await fetcher('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(30000),
        headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
        body: JSON.stringify({ raw })
      });
      if (response.ok) {
        const message = await response.json();
        if (message.id) return message.id;
      }
    } catch { /* Delivery may have succeeded. */ }
    if (response?.status === 401) throw reconnect();
    if (response?.status === 403) throw new HttpError(403, 'Check that Gmail API is enabled and send access is granted.');
    if (response?.status >= 400 && response.status < 500)
      throw new HttpError(502, 'Gmail rejected this message. Check the recipient and account limits.');
    throw new HttpError(502, 'Delivery unconfirmed. Check Gmail Sent before trying again.');
  }
  return { status, connect, callback, disconnect, send };
}
