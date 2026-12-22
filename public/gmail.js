const setupGmail = $('#gmail-setup'), emailReview = $('#email-review');
const setupError = $('#setup-error'), mailError = $('#mail-error');
const sendButton = $('#send-mail'), reviewButton = $('#mail');
let gmailAddress = '', messageId, attachmentUrl;

async function refreshGmail() {
  const {configured, email} = await request('/api/gmail');
  gmailAddress = email;
  reviewButton.hidden = view !== 'outreach' || !email;
  $('#account').textContent = email ? 'Connected as ' + email : 'No account connected.';
  $('#gmail-instructions').hidden = !!email;
  $('#disconnect').hidden = !email;
  $('#connect').hidden = !!email || !$('#auth-link').hidden;
  $('#client-file').required = !configured;
  $('#client-label').textContent = configured ? 'Desktop client saved. Choose a file only to replace it.' : 'Desktop client JSON';
  if (email) $('#auth-link').hidden = true;
  if (email) reviewButton.textContent = 'Review and send with PDF via ' + email;
}
$('#gmail-settings').onclick = async () => {
  setupError.textContent = '';
  setupGmail.showModal();
  try { await refreshGmail(); }
  catch (err) { setupError.textContent = err.message; }
};
$('#connect').onclick = async () => {
  setupError.textContent = '';
  try {
    const file = $('#client-file').files[0];
    let installed;
    if (file) {
      if (file.size > 32000) throw new Error('Choose the Desktop app client JSON file.');
      const data = JSON.parse(await file.text());
      if (!data?.installed?.client_id || !data.installed.client_secret) throw new Error('Choose a Desktop app client file.');
      installed = {client_id:data.installed.client_id, client_secret:data.installed.client_secret};
    } else if ($('#client-file').required) throw new Error('Choose the Desktop app client JSON first.');
    const {url} = await request('/api/gmail/connect', {installed});
    $('#client-file').value = '';
    $('#authorize').href = url;
    $('#auth-link').hidden = false;
    $('#connect').hidden = true;
  } catch (err) { setupError.textContent = err instanceof SyntaxError ? 'Invalid Google client JSON.' : err.message; }
};
$('#copy-auth').onclick = async () => {
  try {
    await navigator.clipboard.writeText($('#authorize').href);
    $('#account').textContent = 'Sign-in link copied. Open it in your browser within 10 minutes.';
  } catch { setupError.textContent = 'Copy the destination of the sign-in link manually.'; }
};
$('#refresh-auth').onclick = async () => {
  try {
    await refreshGmail();
    setupError.textContent = gmailAddress ? '' : 'Not connected yet. Finish sign-in or close this dialog to restart.';
  } catch (err) { setupError.textContent = err.message; }
};
setupGmail.onclose = () => {
  $('#auth-link').hidden = true;
  $('#authorize').removeAttribute('href');
  $('#client-file').value = '';
};
$('#disconnect').onclick = async () => {
  try {
    const {warning} = await request('/api/gmail/disconnect',{});
    await refreshGmail();
    setupError.textContent = warning || '';
  } catch (err) { setupError.textContent = err.message; }
};
window.addEventListener('focus', () => {
  if (setupGmail.open) refreshGmail().catch(err => { setupError.textContent = err.message; });
});

function showReceipt(receipt) {
  $('#receipt').textContent = receipt ? 'Sent to ' + receipt.to + ' on ' + new Date(receipt.at).toLocaleString() : '';
}
function showResearch() {
  const {facts = [],people = []} = meta.findings || {};
  $('#contacts').replaceChildren(...people.map(p=>el('p',{},[p.name,p.role,p.email,p.emailSource,p.source,p.date].filter(Boolean).join(' · '))));
  $('#finding').replaceChildren(el('option',{value:''},'Use posting or note'),
    ...facts.map((f,i)=>el('option',{value:String(i)},[f.fact,f.source,f.date].join(' · '))));
  $('#finding').value = meta.chosenFinding ?? '';
}
$('#finding').onchange = e=>{
  meta.chosenFinding = e.target.value === '' ? null : Number(e.target.value);
  schedule();
};
$('#research').onclick = async e=>{
  const button = e.currentTarget;
  button.disabled = true;
  mailError.textContent = '';
  try {
    meta.findings = await request('/api/research',{company:meta.company,role:meta.title,jobText:meta.jobText,provider:value('email-provider')});
    meta.chosenFinding = null;
    showResearch();
    schedule();
  } catch (err) { mailError.textContent = err.message; }
  finally { button.disabled = false; }
};
function openOutreach() {
  showResearch();
  const text = meta.outreach || '';
  const first = /^Subject:[ \t]*([^\r\n]*)\r?\n/i.exec(text);
  $('#subject').value = first ? first[1] : '';
  $('#document').value = first ? text.slice(first[0].length).trimStart() : text;
  for (const key of ['recipient','founder','angle']) $('#' + key).value = meta[key] || '';
  $('#email-provider').value = value('provider');
  showReceipt(meta.lastSent);
  $('#note').textContent = 'Gmail opens with the recipient, subject and message filled in. Check the sending account and attach the PDF in Gmail if needed.';
  refreshGmail().catch(err => { mailError.textContent = err.message; });
}
function updateEmail() {
  const next = 'Subject: ' + value('subject') + '\n\n' + $('#document').value;
  if (meta.outreach === next) return;
  meta.outreach = next;
  schedule();
}
for (const key of ['recipient','founder','angle']) $('#' + key).oninput = e => {
  meta[key] = e.target.value;
  schedule();
};
$('#subject').oninput = updateEmail;
$('#personalize').onclick = async e => {
  const button = e.currentTarget;
  mailError.textContent = '';
  button.disabled = true;
  button.textContent = 'Drafting…';
  try {
    await flush();
    const start = version;
    const {outreach,claims} = await request('/api/gmail/draft',{slug,provider:value('email-provider')});
    if (view !== 'outreach' || start !== version) throw new Error('Draft changed while writing. Kept your edits.');
    if (value('document') && !confirm(outreach + '\n\nReplace the current email with this draft?')) return;
    meta.outreach = outreach;
    meta.pending = {generated:['outreach']};
    meta.claims = [...(meta.claims || []).filter(c => c.document !== 'outreach'), ...claims];
    showWarnings();
    openOutreach();
    schedule();
  } catch (err) { mailError.textContent = err.message; }
  finally { button.disabled = false; button.textContent = 'Draft email'; }
};
$('#resume-download').onclick = async () => {
  try { await flush(); $('#pdf').click(); }
  catch (err) { mailError.textContent = err.message; }
};
$('#compose').onclick = async () => {
  mailError.textContent = '';
  if (!value('recipient') || !$('#recipient').checkValidity()) {
    mailError.textContent = 'Enter one verified recipient email address.';
    return;
  }
  if (!value('subject') || !value('document')) {
    mailError.textContent = 'Add a subject and a message.';
    return;
  }
  // Open during the click so browsers allow the new tab while the draft saves.
  const desktop = navigator.userAgent.includes('Electron/');
  const tab = desktop ? null : window.open('about:blank', '_blank');
  if (!desktop && !tab) {
    mailError.textContent = 'Allow pop-ups for Jobseek to open Gmail.';
    return;
  }
  if (tab) tab.opener = null;
  try {
    updateEmail();
    const start = version;
    const draft = {slug, recipient:meta.recipient, outreach:meta.outreach};
    await flush();
    const {url} = await request('/api/gmail/compose', draft);
    if (version !== start || view !== 'outreach') throw new Error('Draft changed. Open Gmail again.');
    if (desktop) window.open(url, '_blank', 'noopener');
    else tab.location.replace(url);
  } catch (err) {
    tab?.close();
    mailError.textContent = err.message;
  }
};
reviewButton.onclick = async () => {
  mailError.textContent = '';
  reviewButton.disabled = true;
  reviewButton.textContent = 'Preparing PDF…';
  try {
    await refreshGmail();
    if (!gmailAddress) throw new Error('Gmail disconnected. Use Open in Gmail.');
    if (!value('recipient') || !$('#recipient').checkValidity()) throw new Error('Enter one verified recipient email address.');
    if (!value('subject') || !value('document')) throw new Error('Add a subject and a message.');
    updateEmail();
    await flush();
    const start = version;
    const message = await request('/api/gmail/preview',{slug});
    if (view !== 'outreach' || version !== start) throw new Error('Your draft changed. Review again.');
    messageId = message.id;
    $('#envelope').replaceChildren(...[['From',message.from],['To',message.to],['Subject',message.subject]].flatMap(
      ([title, text]) => [el('dt',{},title),el('dd',{},text)]));
    $('#mail-text').textContent = message.text;
    const bytes = Uint8Array.from(atob(message.pdf), c => c.charCodeAt(0));
    attachmentUrl = URL.createObjectURL(new Blob([bytes], {type:'application/pdf'}));
    $('#attachment').href = attachmentUrl;
    $('#attachment').textContent = 'View attachment · ' + message.filename;
    $('#previous').textContent = message.previous ? 'Already sent to ' + message.previous.to + ' on ' + new Date(message.previous.at).toLocaleString() + '. Check before sending again.' : '';
    $('#send-error').textContent = '';
    sendButton.disabled = false;
    emailReview.showModal();
  } catch (err) { mailError.textContent = err.message; }
  finally { reviewButton.disabled = false; reviewButton.textContent = 'Review and send with PDF via ' + gmailAddress; }
};
emailReview.onclose = () => {
  URL.revokeObjectURL(attachmentUrl);
  messageId = null;
};
emailReview.oncancel = e => { if ($('#edit-mail').disabled) e.preventDefault(); };
sendButton.onclick = async () => {
  if (!messageId || sendButton.disabled) return;
  sendButton.disabled = $('#edit-mail').disabled = true;
  sendButton.textContent = 'Sending…';
  try {
    const {receipt, warning} = await request('/api/gmail/send',{id:messageId});
    meta.lastSent = receipt;
    showReceipt(receipt);
    emailReview.close();
    mailError.textContent = warning || '';
  } catch (err) {
    $('#send-error').textContent = err instanceof TypeError ? 'Delivery unconfirmed. Check Gmail Sent before trying again.' : err.message;
  } finally {
    $('#edit-mail').disabled = false;
    sendButton.textContent = 'Send with Gmail';
  }
};

const currentUrl = new URL(location.href);
if (currentUrl.searchParams.has('gmail')) {
  currentUrl.searchParams.delete('gmail');
  history.replaceState(history.state, '', currentUrl);
}
