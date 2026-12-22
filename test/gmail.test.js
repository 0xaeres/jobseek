import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gmailConnection } from '../lib/gmail.js';
import { delivery, writeOutreach } from '../lib/outreach.js';
import { withFake } from '../fixtures/fake-helper.js';

const from = 'sender@example.org';
const to = 'founder@example.com';
const credentials = {client_id:'123-demo.apps.googleusercontent.com',client_secret:'not-a-secret'};
const scope = 'https://www.googleapis.com/auth/gmail.send';
const message = { recipient:to, founder:'Alex', angle:'A concrete detail', outreach:'Subject: Hello\n\nHi Alex,\n\nHow are you?', jobText:'We build support tools.' };
const resume = {basics:{name:'Test User',email:'private@example.org'}, work:[{name:'Test Company', highlights:['Built a support tool.']}]};

test('OAuth ties the callback to PKCE, verified email, and send-only access', async () => {
  let account = {}, requested, revoked, posts = 0;
  class Client {
    constructor(id,secret,redirect) {
      assert.equal(id,credentials.client_id);
      if (redirect) assert.equal(redirect,'http://127.0.0.1:4567/oauth/google');
    }
    generateCodeVerifierAsync() { return {codeVerifier:'verify',codeChallenge:'challenge'}; }
    generateAuthUrl(opts) { requested = opts; return 'https://accounts.google.com/'; }
    getToken({code,codeVerifier}) {
      assert.equal(codeVerifier,'verify');
      return {tokens:{refresh_token:'refresh',id_token:'identity',scope:code === 'granted' ? scope : 'openid'}};
    }
    verifyIdToken({idToken,audience}) {
      assert.equal(idToken,'identity');
      assert.equal(audience,credentials.client_id);
      return {getPayload:()=>({email:from,email_verified:true})};
    }
    setCredentials(options) { assert.equal(options.refresh_token,'refresh'); }
    getAccessToken() { return { token:'access' }; }
    revokeToken(token) { revoked = token; }
  }
  const service = gmailConnection({read:()=>account,write:v=>{account=v;}, client:Client, fetcher:async(url,opts)=>{
    posts++;
    assert.equal(url,'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
    assert.equal(opts.headers.authorization,'Bearer access');
    assert.deepEqual(JSON.parse(opts.body),{raw:'encoded'});
    return Response.json({id:'accepted'});
  }});
  await assert.rejects(service.connect({},4567),/Desktop/);
  await service.connect(credentials,4567);
  assert.deepEqual(requested.scope,['openid','email',scope]);
  assert.equal(requested.code_challenge_method,'S256');
  assert.equal(requested.code_challenge,'challenge');
  const callback = (code,state=requested.state) => service.callback(new URLSearchParams({code,state}));
  await assert.rejects(callback('granted','wrong'),/invalid sign-in/);
  await assert.rejects(callback('denied'),/Could not connect/);
  assert.equal(service.status().email,'');
  await service.connect(credentials,4567);
  await callback('granted');
  await assert.rejects(callback('granted'),/invalid sign-in/);
  assert.deepEqual(service.status(),{configured:true,email:from});
  assert.equal(await service.send(from,'encoded'),'accepted');
  await service.disconnect();
  assert.equal(revoked,'refresh');
  assert.equal(account.refresh,undefined);
  await assert.rejects(service.send(from,'encoded'),/Reconnect/);
  assert.equal(posts,1);
});

function harness(realPdf = false) {
  const variant = {resume,meta:{...message}};
  const outgoing = [];
  const gmail = { status:()=>({email:from}), send:async (account,raw)=>{
    assert.equal(account,from);
    outgoing.push(Buffer.from(raw,'base64url').toString());
    return 'gmail-id';
  }};
  const store = { get:()=>variant, recordSent:(slug,value)=>{variant.meta.lastSent=value;} };
  const mail = delivery(gmail,store,realPdf ? undefined : async html=>{
    assert.match(html,/Test Company/);
    return Buffer.from('%PDF-1.7 test');
  });
  return {mail,variant,outgoing,gmail};
}

test('review sends nothing, confirmation uses the reviewed PDF exactly once and records delivery', async () => {
  const {mail,variant,outgoing} = harness(true);
  const review = await mail.preview('job');
  assert.equal(outgoing.length,0);
  assert.equal(review.text,'Hi Alex,\n\nHow are you?');
  const result = await Promise.allSettled([mail.send(review.id),mail.send(review.id)]);
  assert.equal(result.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(outgoing.length,1);
  const [raw] = outgoing;
  assert.match(raw,/From: sender@example.org/);
  assert.match(raw,/To: founder@example.com/);
  assert.match(raw,/Subject: Hello/);
  assert.match(raw,/Content-Type: application\/pdf/);
  assert.match(raw,/filename=test-user-resume.pdf/);
  assert.equal(Buffer.from(review.pdf,'base64').subarray(0,5).toString(), '%PDF-');
  assert.ok(raw.replace(/\s/g,'').includes(review.pdf));
  assert.ok(raw.includes('Hi Alex,'));
  assert.equal(variant.meta.lastSent.to,to);
  await assert.rejects(mail.send(review.id),/Review/);
});

test('stale snapshots, changed accounts, multiple recipients and no-contact listings cannot send', async () => {
  const {mail,variant,gmail,outgoing} = harness();
  const first = await mail.preview('job');
  variant.meta.outreach += ' edited';
  await assert.rejects(mail.send(first.id),/changed/);
  const second = await mail.preview('job');
  gmail.status = ()=>({email:'different@example.org'});
  await assert.rejects(mail.send(second.id),/changed/);
  for (const recipient of ['',to + ',other@example.org',to + '\r\nBcc:other@example.org']) {
    variant.meta.recipient = recipient;
    await assert.rejects(mail.preview('job'),/recipient/);
  }
  variant.meta.recipient = to;
  variant.meta.jobText = 'Please do not contact our founders directly.';
  await assert.rejects(mail.preview('job'),/discourages/);
  assert.equal(outgoing.length,0);
});

test('a timeout during delivery consumes the review without retry',async()=>{
  const {mail,gmail} = harness();
  let count = 0;
  gmail.send = async () => { count++; throw new Error('Timeout'); };
  const {id} = await mail.preview('job');
  await assert.rejects(mail.send(id),/Timeout/);
  await assert.rejects(mail.send(id),/Review/);
  assert.equal(count,1);
});

test('founder personalization uses the note and experience without forwarding email addresses',()=>withFake('reply',async dir=>{
  writeFileSync(join(dir,'reply.json'),JSON.stringify({outreach:message.outreach}));
  const result = await writeOutreach({meta:message,resume},'claude');
  assert.equal(result.outreach,message.outreach);
  const prompt = readFileSync(join(dir,'prompt'),'utf8');
  assert.ok(prompt.includes(message.angle) && prompt.includes('Alex') && prompt.includes('Built a support tool.'));
  assert.ok(!prompt.includes(to) && !prompt.includes(resume.basics.email));
}));
