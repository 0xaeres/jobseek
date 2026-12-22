const setupGmail = $('#gmail-setup'), setupError = $('#setup-error');
let gmailAddress = '';

async function refreshGmail() {
  const {configured, email} = await request('/api/gmail');
  gmailAddress = email;
  $('#account').textContent = email ? 'Connected as ' + email : 'No account connected.';
  $('#gmail-instructions').hidden = !!email;
  $('#disconnect').hidden = !email;
  $('#connect').hidden = !!email || !$('#auth-link').hidden;
  $('#client-file').required = !configured;
  $('#client-label').textContent = configured ? 'Desktop client saved. Choose a file only to replace it.' : 'Desktop client JSON';
  if (email) $('#auth-link').hidden = true;
}
async function openGmailSettings() {
  setupError.textContent = '';
  setupGmail.showModal();
  try { await refreshGmail(); }
  catch (err) { setupError.textContent = err.message; }
}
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

const currentUrl = new URL(location.href);
if (currentUrl.searchParams.has('gmail')) {
  currentUrl.searchParams.delete('gmail');
  history.replaceState(history.state, '', currentUrl);
}
