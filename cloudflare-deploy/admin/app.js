const $ = (selector, root = document) => root.querySelector(selector);
const loginPanel = $('#loginPanel'), dashboard = $('#dashboard'), loginMessage = $('#loginMessage');
const safe = value => String(value ?? '—');
async function api(action, options = {}) {
  const method = options.method || 'GET';
  const url = new URL('/api/admin', location.origin);
  url.searchParams.set('action', action);
  if (options.query) for (const [key, value] of Object.entries(options.query)) if (value) url.searchParams.set(key, value);
  const response = await fetch(url, { method, credentials: 'same-origin', headers: method === 'POST' ? { 'content-type': 'application/json' } : {}, body: method === 'POST' ? JSON.stringify(options.body || {}) : undefined });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status})`);
  return data;
}
function textElement(tag, text, className) { const node = document.createElement(tag); node.textContent = text; if (className) node.className = className; return node; }
function showLogin(message = '') { loginPanel.hidden = false; dashboard.hidden = true; loginMessage.textContent = message; }
async function loadStats() {
  const data = await api('stats');
  const items = [['Total inquiries', data.stats.inquiries], ['New', data.stats.new], ['Contacted', data.stats.contacted], ['Discussion', data.stats.discussion], ['Quotations', data.stats.quotation_sent], ['Completed', data.stats.completed]];
  const root = $('#stats'); root.replaceChildren(...items.map(([label, value]) => { const card = document.createElement('article'); card.className = 'stat-card'; card.append(textElement('strong', Number(value || 0).toLocaleString()), textElement('span', label)); return card; }));
  if (data.schemaLimitedStatuses?.length) { const notice = $('#schemaNotice'); notice.hidden = false; notice.textContent = 'The current staging schema does not yet allow Project Confirmed or Rejected inquiry statuses. Those controls are held until the owner reviews a staging-only schema update.'; }
  $('#ownerLabel').textContent = data.recent?.length ? 'Owner workspace · connected to staging data' : 'Owner workspace · connected to staging data';
}
function renderInquiries(rows) {
  const list = $('#inquiryList'); list.replaceChildren();
  if (!rows.length) { list.append(textElement('p', 'No inquiries match these filters.', 'muted empty-state')); return; }
  for (const row of rows) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'inquiry-row';
    const primary = document.createElement('span'); primary.className = 'row-primary'; primary.append(textElement('strong', safe(row.customer_name)), textElement('small', `${safe(row.product_category)} · ${new Date(row.created_at).toLocaleDateString()}`));
    const status = textElement('span', safe(row.status).replaceAll('_', ' '), 'status-chip');
    button.append(primary, status); button.addEventListener('click', () => openInquiry(row.id)); list.append(button);
  }
}
async function loadInquiries() {
  const data = await api('inquiries', { query: { q: $('#searchInput').value.trim(), status: $('#statusFilter').value } });
  renderInquiries(data.inquiries || []);
}
async function openInquiry(id) {
  const dialog = $('#inquiryDialog'), root = $('#inquiryDetail'); root.replaceChildren(textElement('p', 'Loading…', 'muted')); dialog.showModal();
  try {
    const data = await api('inquiry', { query: { id } }); const inq = data.inquiry;
    if (!inq) throw new Error('Inquiry not found');
    root.replaceChildren();
    root.append(textElement('p', 'CUSTOMER INQUIRY', 'eyebrow'), textElement('h2', safe(inq.customer_name)));
    const facts = document.createElement('dl'); facts.className = 'facts';
    for (const [label, value] of [['Email / phone', inq.contact], ['Preferred contact', inq.preferred_contact], ['Project type', inq.product_category], ['Location and selections', inq.description], ['Received', new Date(inq.created_at).toLocaleString()]]) { facts.append(textElement('dt', label), textElement('dd', safe(value))); }
    root.append(facts);
    const statusLabel = textElement('label', 'Update status'); const select = document.createElement('select');
    for (const [value, label] of [['new','New'],['contacted','Contacted'],['reviewing','Discussion'],['quotation_sent','Quotation sent'],['completed','Completed'],['closed','Closed'],['spam','Spam']]) { const option = document.createElement('option'); option.value = value; option.textContent = label; select.append(option); }
    select.value = inq.status; statusLabel.append(select); root.append(statusLabel);
    const save = textElement('button', 'Save status', 'gold-button'); save.type = 'button'; save.addEventListener('click', async () => { try { await api('update_inquiry', { method: 'POST', body: { id, status: select.value } }); await loadInquiries(); save.textContent = 'Saved'; } catch (error) { alert(error.message); } }); root.append(save);
    root.append(textElement('h3', 'Internal notes'));
    const notes = document.createElement('div'); notes.className = 'notes';
    for (const note of data.notes || []) { const item = document.createElement('article'); item.append(textElement('p', note.note), textElement('small', new Date(note.created_at).toLocaleString())); notes.append(item); }
    if (!data.notes?.length) notes.append(textElement('p', 'No internal notes.', 'muted'));
    root.append(notes);
    const noteForm = document.createElement('form'); noteForm.className = 'note-form'; const label = textElement('label', 'Add a private note'); const textarea = document.createElement('textarea'); textarea.maxLength = 4000; textarea.required = true; label.append(textarea); const add = textElement('button', 'Add note', 'quiet-button'); add.type = 'submit'; noteForm.append(label, add); noteForm.addEventListener('submit', async event => { event.preventDefault(); try { await api('add_note', { method: 'POST', body: { inquiry_id: id, note: textarea.value } }); await openInquiry(id); } catch (error) { alert(error.message); } }); root.append(noteForm);
  } catch (error) { root.replaceChildren(textElement('p', error.message, 'error-text')); }
}
$('#loginForm').addEventListener('submit', async event => {
  event.preventDefault(); const button = event.currentTarget.querySelector('button'); button.disabled = true; loginMessage.textContent = 'Verifying owner access…';
  const form = new FormData(event.currentTarget);
  try { await api('login', { method: 'POST', body: { email: form.get('email'), password: form.get('password') } }); await initialize(); }
  catch (error) { loginMessage.textContent = error.message; }
  finally { button.disabled = false; }
});
$('#logoutButton').addEventListener('click', async () => { try { await api('logout', { method: 'POST' }); } finally { showLogin('You have signed out.'); } });
$('#refreshButton').addEventListener('click', () => refresh());
let debounce; $('#searchInput').addEventListener('input', () => { clearTimeout(debounce); debounce = setTimeout(() => loadInquiries().catch(showFailure), 250); });
$('#statusFilter').addEventListener('change', () => loadInquiries().catch(showFailure));
function showFailure(error) { showLogin(error.message); }
async function refresh() { await Promise.all([loadStats(), loadInquiries()]); }
async function initialize() {
  try { const me = await api('me'); loginPanel.hidden = true; dashboard.hidden = false; $('#ownerLabel').textContent = me.admin.email; await refresh(); }
  catch (error) { showLogin(error.message.includes('Authentication') || error.message.includes('Invalid or expired') ? '' : error.message); }
}
initialize();
