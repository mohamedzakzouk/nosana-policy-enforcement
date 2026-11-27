(() => {
  const state = { operator: null, csrf: '', tenantId: '', tab: 'overview', role: 'viewer', enforcementMode: 'dry_run' };
  const $ = (selector, root = document) => root.querySelector(selector);
  const titles = {
    overview: 'Overview', policies: 'Active policies', incidents: 'Recent violations',
    enforcement: 'Enforcement history', workloads: 'Workload mapping', health: 'Integration health'
  };

  function node(tag, className, text) {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (text !== undefined && text !== null) item.textContent = String(text);
    return item;
  }
  function badge(value) {
    const text = value || 'unknown';
    const normalized = String(text).toLowerCase();
    const kind = ['confirmed', 'healthy', 'stopped', 'revoked', 'active'].includes(normalized) ? 'success'
      : ['failed', 'dead', 'disabled'].includes(normalized) ? 'danger'
      : ['partial', 'partially_contained', 'unknown', 'stale', 'processing', 'pending', 'enforcement_pending'].includes(normalized) ? 'warning'
      : ['dry_run', 'open', 'running', 'scheduled'].includes(normalized) ? 'info' : '';
    return node('span', `badge ${kind}`, String(text).replaceAll('_', ' '));
  }
  function formatDate(value) {
    if (!value) return '—';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
  }
  function truncate(value, length = 32) {
    if (value === null || value === undefined || value === '') return '—';
    const text = String(value);
    return text.length > length ? `${text.slice(0, length)}…` : text;
  }
  function showNotice(message, isError = false) {
    const notice = $('#notice');
    notice.hidden = !message;
    notice.textContent = message || '';
    notice.classList.toggle('error', isError);
  }
  function emptyState(message, detail = '') {
    const box = node('div', 'empty');
    box.append(node('strong', '', message));
    if (detail) box.append(node('span', '', detail));
    return box;
  }
  function makeTable(headers, rows) {
    const panel = node('div', 'table-panel');
    const scroll = node('div', 'table-scroll');
    const table = node('table');
    const thead = node('thead');
    const headerRow = node('tr');
    headers.forEach(label => headerRow.append(node('th', '', label)));
    thead.append(headerRow);
    const tbody = node('tbody');
    if (!rows.length) {
      const tr = node('tr');
      const td = node('td', 'empty', 'No records found.');
      td.colSpan = headers.length;
      tr.append(td);
      tbody.append(tr);
    } else {
      rows.forEach(row => tbody.append(row));
    }
    table.append(thead, tbody);
    scroll.append(table);
    panel.append(scroll);
    return panel;
  }
  function sectionHeading(title, subtitle = '') {
    const wrap = node('div', 'section-heading');
    const left = node('div');
    left.append(node('h2', '', title));
    if (subtitle) left.append(node('p', '', subtitle));
    wrap.append(left);
    return wrap;
  }
  async function api(path, options = {}) {
    const headers = new Headers(options.headers || {});
    if (options.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    if (options.method && !['GET', 'HEAD'].includes(options.method.toUpperCase()) && state.csrf) headers.set('X-CSRF-Token', state.csrf);
    const response = await fetch(path, { ...options, headers, credentials: 'same-origin' });
    if (response.status === 204) return null;
    const payload = await response.json().catch(() => ({}));
    if (response.status === 401 && path !== '/v1/ui/session') {
      state.operator = null;
      showLogin();
    }
    if (!response.ok) throw new Error(payload.message || payload.error || `Request failed (${response.status})`);
    return payload;
  }
  function currentTenant() {
    return state.operator?.memberships?.find(item => item.tenant_id === state.tenantId);
  }
  function updateChrome() {
    $('#operator-email').textContent = state.operator?.email || 'Operator';
    $('#operator-role').textContent = currentTenant()?.role || 'viewer';
    $('#avatar').textContent = (state.operator?.email || 'OP').slice(0, 2).toUpperCase();
    $('#mode-label').textContent = state.enforcementMode === 'live' ? 'LIVE ENFORCEMENT' : 'DRY RUN';
    $('#page-title').textContent = titles[state.tab];
    document.querySelectorAll('.nav-item').forEach(button => button.classList.toggle('active', button.dataset.tab === state.tab));
  }
  function renderLoginError(message) { $('#login-error').textContent = message || ''; }
  function showLogin() {
    $('#app-view').hidden = true;
    $('#login-view').hidden = false;
    showNotice('');
  }
  async function showApp(operator, csrf) {
    state.operator = operator;
    state.csrf = csrf || '';
    $('#login-view').hidden = true;
    $('#app-view').hidden = false;
    const select = $('#tenant-select');
    select.replaceChildren();
    (operator.memberships || []).forEach(membership => {
      const option = node('option', '', membership.tenant_name);
      option.value = membership.tenant_id;
      select.append(option);
    });
    if (!state.tenantId || !(operator.memberships || []).some(x => x.tenant_id === state.tenantId)) {
      state.tenantId = operator.memberships?.[0]?.tenant_id || '';
    }
    select.value = state.tenantId;
    updateChrome();
    await renderPage();
  }
  async function refreshSession() {
    try {
      const result = await api('/v1/ui/session');
      await showApp(result.operator, result.csrf_token);
    } catch {
      showLogin();
    }
  }

  function appendValue(tr, value) {
    const td = node('td');
    if (value instanceof Node) td.append(value); else td.textContent = value === null || value === undefined ? '—' : String(value);
    tr.append(td);
  }

  async function renderOverview(root) {
    const [health, incidents, policies, enforcement] = await Promise.all([
      api(`/v1/ui/health?tenant_id=${encodeURIComponent(state.tenantId)}`),
      api(`/v1/ui/incidents?tenant_id=${encodeURIComponent(state.tenantId)}&limit=6`),
      api(`/v1/ui/policies?tenant_id=${encodeURIComponent(state.tenantId)}`),
      api(`/v1/ui/enforcement?tenant_id=${encodeURIComponent(state.tenantId)}&limit=6`)
    ]);
    state.enforcementMode = health.enforcement_mode || policies.enforcement_mode || 'dry_run';
    updateChrome();
    const summary = health.workload_summary || {};
    const stale = Number(summary.stale_workload_count || 0);
    const cards = node('div', 'grid');
    [
      ['Workloads', summary.workload_count ?? 0, 'Registered for this workspace'],
      ['Active policies', (policies.policies || []).filter(p => p.enabled).length, 'Enabled deterministic rulesets'],
      ['Open incidents', (incidents.incidents || []).filter(i => !['RESOLVED'].includes(i.state)).length, 'Recent policy and heartbeat events'],
      ['Stale workloads', stale, 'Based on configured heartbeat windows']
    ].forEach(([label, value, foot]) => {
      const card = node('div', 'metric'); card.append(node('div', 'metric-label', label), node('div', 'metric-value', value), node('div', 'metric-foot', foot)); cards.append(card);
    });
    root.append(cards);
    root.append(sectionHeading('Recent violations', 'Latest incidents for this workspace'));
    const rows = (incidents.incidents || []).map(item => {
      const tr = node('tr');
      appendValue(tr, formatDate(item.created_at)); appendValue(tr, item.agent_id); appendValue(tr, item.rule_id);
      appendValue(tr, badge(item.state)); appendValue(tr, item.action_type || '—'); return tr;
    });
    root.append(makeTable(['Received', 'Agent', 'Rule', 'Incident state', 'Action'], rows));
    root.append(sectionHeading('Integration signals', 'Control-plane and workload telemetry status'));
    const panel = node('div', 'panel');
    const healthRows = [
      ['Last event', formatDate(summary.last_event_at)],
      ['Last agent heartbeat', formatDate(summary.last_heartbeat_at)],
      ['API process', health.components?.find(x => x.component === 'api_process') ? formatDate(health.components.find(x => x.component === 'api_process').last_success_at) : 'No health record'],
      ['Optional Voight adapter', health.optional_voight?.status || 'not_configured']
    ];
    healthRows.forEach(([key, value]) => { const row = node('div', 'kv'); row.append(node('span', '', key), node('span', '', value)); panel.append(row); });
    root.append(panel);
    const note = node('p', 'muted small', 'Enforcement history is evidence of attempted and observed outcomes. A provider request being accepted is not, by itself, proof that a workload stopped.');
    root.append(note);
  }

  async function renderPolicies(root) {
    const result = await api(`/v1/ui/policies?tenant_id=${encodeURIComponent(state.tenantId)}`);
    state.enforcementMode = result.enforcement_mode || 'dry_run';
    updateChrome();
    const canWrite = ['owner', 'admin'].includes(result.role);
    root.append(sectionHeading('Policy registry', 'Versioned rulesets. Enabling a policy activates its configured response path; review each template before enabling it.'));
    if (!canWrite) root.append(node('p', 'role-note', 'Read-only access. An owner or admin can enable or disable policies.'));
    const rows = (result.policies || []).map(policy => {
      const tr = node('tr');
      appendValue(tr, policy.name); appendValue(tr, policy.agent_id); appendValue(tr, `v${policy.current_version}`); appendValue(tr, policy.rule_count);
      const ruleList = node('div', 'stack-list');
      (policy.rules || []).forEach(rule => {
        const line = node('div', 'small');
        line.textContent = `${rule.rule_id} · ${rule.type} → ${rule.action}`;
        ruleList.append(line);
      });
      appendValue(tr, ruleList); appendValue(tr, badge(policy.enabled ? 'enabled' : 'disabled'));
      const td = node('td');
      const toggle = node('button', `toggle ${policy.enabled ? 'on' : ''}`);
      toggle.type = 'button'; toggle.setAttribute('aria-label', `${policy.enabled ? 'Disable' : 'Enable'} ${policy.name}`);
      toggle.setAttribute('aria-pressed', String(policy.enabled)); toggle.disabled = !canWrite;
      toggle.addEventListener('click', async () => {
        toggle.disabled = true;
        try {
          const enabling = !policy.enabled;
          if (enabling && state.enforcementMode === 'live' && !window.confirm(`Enable ${policy.name}? Live enforcement is configured. Matching events may trigger real Nosana or issuer actions.`)) {
            toggle.disabled = false;
            return;
          }
          await api(`/v1/ui/policies/${encodeURIComponent(policy.id)}`, { method: 'PATCH', body: JSON.stringify({ tenant_id: state.tenantId, enabled: enabling, ...(enabling && state.enforcementMode === 'live' ? { confirm_activation: true } : {}) }) });
          showNotice(`Policy ${policy.name} ${policy.enabled ? 'disabled' : 'enabled'}.`);
          await renderPage();
        } catch (error) { showNotice(error.message, true); toggle.disabled = false; }
      });
      td.append(toggle); tr.append(td); return tr;
    });
    root.append(makeTable(['Policy', 'Agent', 'Version', 'Rules', 'Rule summary', 'Status', 'Control'], rows));
  }

  async function renderIncidents(root) {
    const result = await api(`/v1/ui/incidents?tenant_id=${encodeURIComponent(state.tenantId)}&limit=100`);
    root.append(sectionHeading('Incident timeline', 'Policy violations and heartbeat incidents, including partial and unconfirmed outcomes.'));
    const rows = (result.incidents || []).map(item => {
      const tr = node('tr');
      appendValue(tr, formatDate(item.created_at)); appendValue(tr, item.agent_id); appendValue(tr, item.policy_name);
      appendValue(tr, item.rule_id); appendValue(tr, item.event_type || 'heartbeat monitor'); appendValue(tr, item.tool_name || item.transaction_network || '—');
      appendValue(tr, badge(item.state)); appendValue(tr, item.action_type || 'flag');
      const td = node('td'); td.textContent = item.resolution_reason || item.last_error || item.summary || '—'; tr.append(td);
      return tr;
    });
    root.append(makeTable(['Time', 'Agent', 'Policy', 'Rule', 'Trigger', 'Detail', 'Incident', 'Action', 'Resolution / note'], rows));
  }

  async function renderEnforcement(root) {
    const controls = node('div', 'filters');
    const agent = node('input'); agent.placeholder = 'Filter by agent ID'; agent.setAttribute('aria-label', 'Filter by agent ID');
    const action = node('select'); action.setAttribute('aria-label', 'Filter by action type');
    [['', 'All action types'], ['stop_job', 'Stop job'], ['stop_deployment', 'Stop deployment'], ['revoke_credentials', 'Revoke credentials'], ['flag', 'Flag']].forEach(([value, label]) => { const option = node('option', '', label); option.value = value; action.append(option); });
    const search = node('button', 'secondary', 'Apply filters');
    controls.append(agent, action, search); root.append(controls);
    const panel = node('div'); root.append(panel);
    const load = async () => {
      panel.replaceChildren(node('div', 'loading', 'Loading enforcement records…'));
      const query = new URLSearchParams({ tenant_id: state.tenantId, limit: '100' });
      if (agent.value.trim()) query.set('agent_id', agent.value.trim());
      if (action.value) query.set('action_type', action.value);
      const result = await api(`/v1/ui/enforcement?${query.toString()}`);
      const rows = (result.enforcement || []).map(item => {
        const tr = node('tr');
        appendValue(tr, formatDate(item.created_at)); appendValue(tr, item.agent_id); appendValue(tr, item.rule_id);
        appendValue(tr, item.action_type); appendValue(tr, badge(item.mode)); appendValue(tr, badge(item.state));
        appendValue(tr, item.provider_outcome || '—'); appendValue(tr, item.provider_tx ? truncate(item.provider_tx, 18) : '—');
        const evidence = node('details');
        const summary = node('summary', '', 'View evidence');
        const pre = node('pre', 'evidence-json', JSON.stringify({ attempts: item.attempts, provider_response: item.provider_response, child_job_targets: item.child_job_targets, credential_results: item.credential_results, child_job_results: item.child_job_results, last_error: item.last_error }, null, 2));
        evidence.append(summary, pre);
        appendValue(tr, evidence); return tr;
      });
      panel.replaceChildren(makeTable(['Created', 'Agent', 'Rule', 'Action', 'Mode', 'Result', 'Provider', 'Reference', 'Evidence'], rows));
    };
    search.addEventListener('click', () => load().catch(error => showNotice(error.message, true)));
    await load();
  }

  async function renderWorkloads(root) {
    const result = await api(`/v1/ui/workloads?tenant_id=${encodeURIComponent(state.tenantId)}`);
    root.append(sectionHeading('Workload registry', 'Server-side mapping from an agent identity to its Nosana job and deployment. Credential values are never displayed.'));
    const rows = (result.workloads || []).map(item => {
      const tr = node('tr');
      appendValue(tr, item.agent_id); appendValue(tr, truncate(item.nosana_job_address, 21)); appendValue(tr, item.nosana_deployment_id || '—');
      appendValue(tr, item.deployment_strategy); appendValue(tr, formatDate(item.last_event_at)); appendValue(tr, formatDate(item.last_heartbeat_at));
      appendValue(tr, item.heartbeat_state ? badge(item.heartbeat_state) : 'Not configured');
      const refs = (item.credential_references || []).map(ref => `${ref.issuer}: ${ref.credential_id} (${ref.status})`).join('\n') || 'None registered';
      appendValue(tr, refs); appendValue(tr, badge(item.enabled ? 'enabled' : 'disabled'));
      return tr;
    });
    root.append(makeTable(['Agent', 'Nosana job', 'Deployment', 'Strategy', 'Last event', 'Last heartbeat', 'Heartbeat', 'Managed credential references', 'Status'], rows));
  }

  async function renderHealth(root) {
    const result = await api(`/v1/ui/health?tenant_id=${encodeURIComponent(state.tenantId)}`);
    state.enforcementMode = result.enforcement_mode || 'dry_run';
    updateChrome();
    root.append(sectionHeading('Integration health', 'Service signals are distinct from agent heartbeats and provider workload state.'));
    const panel = node('div', 'panel');
    (result.components || []).forEach(component => {
      const row = node('div', 'health-row');
      const name = node('div'); name.append(node('strong', '', component.component), node('div', 'muted small', `Last success: ${formatDate(component.last_success_at)}`));
      row.append(name, badge('reported')); panel.append(row);
    });
    if (!result.components?.length) panel.append(emptyState('No service health components reported', 'Health tickers may not have started yet.'));
    root.append(panel);
    root.append(sectionHeading('Workload telemetry summary', 'Aggregated values for the selected tenant.'));
    const summary = result.workload_summary || {};
    const summaryPanel = node('div', 'panel');
    [['Registered workloads', summary.workload_count ?? 0], ['Stale workloads', summary.stale_workload_count ?? 0], ['Most recent event', formatDate(summary.last_event_at)], ['Most recent heartbeat', formatDate(summary.last_heartbeat_at)]].forEach(([key, value]) => {
      const row = node('div', 'kv'); row.append(node('span', '', key), node('span', '', value)); summaryPanel.append(row);
    });
    root.append(summaryPanel);
    root.append(sectionHeading('Optional Voight integration', 'Core ingestion and enforcement do not depend on Voight.'));
    const voight = node('div', 'panel');
    voight.append(badge(result.optional_voight?.status || 'not_configured'), node('p', 'muted small', result.optional_voight?.note || 'No optional Voight adapter health is registered.'));
    root.append(voight);
  }

  async function renderPage() {
    if (!state.operator || !state.tenantId) return;
    updateChrome();
    showNotice('');
    const root = $('#page-content'); root.replaceChildren(node('div', 'loading', 'Loading workspace data…'));
    try {
      root.replaceChildren();
      if (state.tab === 'overview') await renderOverview(root);
      else if (state.tab === 'policies') await renderPolicies(root);
      else if (state.tab === 'incidents') await renderIncidents(root);
      else if (state.tab === 'enforcement') await renderEnforcement(root);
      else if (state.tab === 'workloads') await renderWorkloads(root);
      else if (state.tab === 'health') await renderHealth(root);
      $('#last-refreshed').textContent = `Updated ${new Date().toLocaleTimeString()}`;
    } catch (error) {
      root.replaceChildren(emptyState('Unable to load this view', error.message));
      showNotice(error.message, true);
    }
  }

  $('#login-form').addEventListener('submit', async event => {
    event.preventDefault(); renderLoginError('');
    const form = event.currentTarget;
    const data = new FormData(form);
    try {
      const result = await api('/v1/ui/session', { method: 'POST', body: JSON.stringify({ email: data.get('email'), password: data.get('password') }) });
      form.reset(); state.tenantId = '';
      await showApp(result.operator, result.csrf_token);
    } catch (error) { renderLoginError(error.message); }
  });
  $('#logout-button').addEventListener('click', async () => {
    try { await api('/v1/ui/session', { method: 'DELETE' }); } catch { /* session may already have expired */ }
    state.operator = null; state.csrf = ''; state.tenantId = ''; showLogin();
  });
  $('#tenant-select').addEventListener('change', event => { state.tenantId = event.target.value; updateChrome(); void renderPage(); });
  $('#primary-nav').addEventListener('click', event => {
    const button = event.target.closest('button[data-tab]');
    if (!button) return;
    state.tab = button.dataset.tab; void renderPage();
  });

  refreshSession();
})();
