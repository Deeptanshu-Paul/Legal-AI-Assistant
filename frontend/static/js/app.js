/* ══════════════════════════════════════════════════════════
   Nyaya — Consultation Desk Controller
   ══════════════════════════════════════════════════════════ */

const HISTORY_KEY = 'nyaya_history';
const THEME_KEY = 'nyaya_theme';

const CATEGORY_TIPS = {
  Consumer: 'Tip: Mention the purchase date, defect or billing issue, invoice availability, and any seller emails or tickets.',
  Cybercrime: 'Tip: Note how the transaction happened, approximate date/time, amount lost, and whether you reported it to your bank or 1930.',
  'Work & Wages': 'Tip: Include how many months are unpaid, your employment type, and whether you sent written follow-ups.',
  'Property & Rent': 'Tip: Mention the deposit amount, move-out date, condition of the flat, and whether you have a rental agreement.',
  'Criminal & Traffic': 'Tip: Note date, location, any registration numbers, CCTV/witnesses, and whether a police report has been filed.',
  Contract: 'Tip: Mention the payment or agreement date, cheque bounce memo/written promises, and reminder history.'
};

const SAMPLE_SCENARIOS = [
  {
    category: 'Consumer',
    title: 'Defective phone, seller refuses refund',
    query: 'I bought a defective mobile phone but the seller refuses to refund or replace it even after repeated complaints.'
  },
  {
    category: 'Cybercrime',
    title: 'Bank impersonation & OTP fraud',
    query: 'Someone called me posing as my bank manager and fraudulently withdrew money from my savings account using an OTP.'
  },
  {
    category: 'Work & Wages',
    title: 'Three months of unpaid salary',
    query: 'My employer has not disbursed my salary for the last 3 months despite full attendance and written reminders.'
  },
  {
    category: 'Property & Rent',
    title: 'Landlord withholding security deposit',
    query: 'My landlord is refusing to return my security deposit of 3 months rent after I vacated the house in undamaged condition.'
  },
  {
    category: 'Consumer',
    title: 'Charged above printed MRP without bill',
    query: 'A retailer charged me well above the printed MRP for packaged food items and refused to give an itemized tax invoice.'
  },
  {
    category: 'Criminal & Traffic',
    title: 'Drunk driver hit-and-run collision',
    query: 'A drunken driver rammed into my vehicle and fled the scene. I noted down the registration number.'
  },
  {
    category: 'Contract',
    title: 'Client cheque bounced for low funds',
    query: 'A business client issued a cheque that bounced due to insufficient funds and is ignoring my payment reminders.'
  },
  {
    category: 'Cybercrime',
    title: 'Online stalking and defamatory posts',
    query: 'An individual is posting defamatory statements and harassing me continuously across social media platforms.'
  }
];

let activeCategory = 'All';
let toastTimer = null;

document.addEventListener('DOMContentLoaded', () => {
  initComposer();
  initHelperPills();
  renderCategoryTabs();
  renderScenarios();
  checkSystemStatus();
  refreshHistoryBadge();

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeHistoryDrawer();
      dismissError();
    }
  });
});

/* ── Theme Toggle ────────────────────────────────────────── */
function toggleTheme() {
  const html = document.documentElement;
  const next = html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  html.setAttribute('data-theme', next);
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch (e) {}
  showToast(next === 'dark' ? 'Switched to night reading mode' : 'Switched to light paper mode');
}

/* ── System Status ───────────────────────────────────────── */
async function checkSystemStatus() {
  const label = document.getElementById('statusLabel');
  const dot = document.getElementById('statusDot');
  try {
    const res = await fetch('/api/status', { signal: AbortSignal.timeout(4000) });
    if (!res.ok) throw new Error();
    const data = await res.json();
    const count = data.sections_indexed ?? 0;
    label.textContent = count > 0 ? `${count} sections indexed` : 'Index ready';
    dot.classList.add('online');
    dot.classList.remove('offline');
  } catch {
    label.textContent = 'Offline · start app.py';
    dot.classList.add('offline');
    dot.classList.remove('online');
  }
}

/* ── Composer Mechanics ──────────────────────────────────── */
function initComposer() {
  const ta = document.getElementById('problemInput');
  if (!ta) return;

  ta.addEventListener('input', () => {
    autoGrow(ta);
    updateComposerMeta();
    if (ta.value.trim().length >= 8) dismissError();
  });

  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitQuery();
    }
  });

  autoGrow(ta);
  updateComposerMeta();
}

function autoGrow(el) {
  el.style.height = 'auto';
  el.style.height = `${Math.min(Math.max(el.scrollHeight, 104), 300)}px`;
}

function updateComposerMeta() {
  const ta = document.getElementById('problemInput');
  const charCount = document.getElementById('charCount');
  const counterWrap = charCount.parentElement;
  const clearBtn = document.getElementById('clearBtn');
  const meterFill = document.getElementById('meterFill');
  const meterLabel = document.getElementById('meterLabel');

  const raw = ta.value;
  const trimmed = raw.trim();
  const len = raw.length;
  const words = trimmed ? trimmed.split(/\s+/).length : 0;

  charCount.textContent = len;
  counterWrap.classList.toggle('warn', len > 1800);
  clearBtn.hidden = len === 0;

  meterFill.className = 'meter-fill';
  if (!trimmed) {
    meterLabel.textContent = 'Start writing';
  } else if (trimmed.length < 8 || words < 4) {
    meterFill.classList.add('low');
    meterLabel.textContent = 'Too brief';
  } else if (words < 14) {
    meterFill.classList.add('mid');
    meterLabel.textContent = 'Getting clearer';
  } else {
    meterFill.classList.add('good');
    meterLabel.textContent = 'Good detail';
  }
}

function initHelperPills() {
  document.querySelectorAll('.helper-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ta = document.getElementById('problemInput');
      const snippet = btn.getAttribute('data-snippet') || '';
      const current = ta.value;
      const spacer = current.length && !/\s$/.test(current) ? ' ' : '';
      const insertStart = current.length + spacer.length;
      ta.value = current + spacer + snippet;
      autoGrow(ta);
      updateComposerMeta();
      ta.focus();

      // Highlight the first [placeholder] inside the inserted snippet for quick editing
      const openIdx = snippet.indexOf('[');
      const closeIdx = snippet.indexOf(']');
      if (openIdx !== -1 && closeIdx > openIdx) {
        ta.setSelectionRange(insertStart + openIdx, insertStart + closeIdx + 1);
      } else {
        ta.setSelectionRange(ta.value.length, ta.value.length);
      }
    });
  });
}

function clearInput() {
  const ta = document.getElementById('problemInput');
  ta.value = '';
  document.querySelectorAll('.scenario-card.picked').forEach((el) => el.classList.remove('picked'));
  autoGrow(ta);
  updateComposerMeta();
  dismissError();
  ta.focus();
}

/* ── Category Tabs & Scenarios ───────────────────────────── */
function renderCategoryTabs() {
  const wrap = document.getElementById('categoryTabs');
  if (!wrap) return;
  const categories = ['All', ...new Set(SAMPLE_SCENARIOS.map((s) => s.category))];
  wrap.innerHTML = '';

  categories.forEach((cat) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `cat-tab${cat === activeCategory ? ' active' : ''}`;
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-selected', String(cat === activeCategory));
    btn.textContent = cat;
    btn.onclick = () => {
      activeCategory = cat;
      renderCategoryTabs();
      renderScenarios();
    };
    wrap.appendChild(btn);
  });
}

function renderScenarios() {
  const grid = document.getElementById('sampleChips');
  const tipEl = document.getElementById('categoryTip');
  if (!grid) return;

  const list = activeCategory === 'All'
    ? SAMPLE_SCENARIOS
    : SAMPLE_SCENARIOS.filter((s) => s.category === activeCategory);

  if (activeCategory !== 'All' && CATEGORY_TIPS[activeCategory]) {
    tipEl.textContent = CATEGORY_TIPS[activeCategory];
    tipEl.hidden = false;
  } else {
    tipEl.hidden = true;
  }

  grid.innerHTML = '';
  list.forEach((item, idx) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'scenario-card';
    card.style.animationDelay = `${Math.min(idx * 35, 210)}ms`;
    card.innerHTML = `
      <div class="scenario-top">
        <span class="scenario-cat">${escapeHtml(item.category)}</span>
        <svg class="scenario-arrow" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>
        </svg>
      </div>
      <span class="scenario-title">${escapeHtml(item.title)}</span>
      <span class="scenario-preview">${escapeHtml(item.query)}</span>
    `;
    card.onclick = () => applyScenario(item, card);
    grid.appendChild(card);
  });
}

function applyScenario(item, cardEl) {
  const ta = document.getElementById('problemInput');
  document.querySelectorAll('.scenario-card.picked').forEach((el) => el.classList.remove('picked'));
  cardEl.classList.add('picked');

  ta.value = item.query;
  autoGrow(ta);
  updateComposerMeta();
  dismissError();

  // Gently bring composer into view if scrolled down
  const card = ta.closest('.composer-card');
  if (card) {
    const rect = card.getBoundingClientRect();
    if (rect.top < 60) {
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }
  ta.focus();
  ta.setSelectionRange(ta.value.length, ta.value.length);
  showToast('Scenario loaded — edit details or press Enter');
}

/* ── Error & Submit ──────────────────────────────────────── */
function showError(msg) {
  const banner = document.getElementById('errorBanner');
  const msgEl = document.getElementById('errorMessage');
  if (banner && msgEl) {
    msgEl.textContent = msg;
    banner.hidden = false;
  }
}

function dismissError() {
  const banner = document.getElementById('errorBanner');
  if (banner) banner.hidden = true;
}

function submitQuery() {
  const ta = document.getElementById('problemInput');
  const btn = document.getElementById('submitBtn');
  const label = btn.querySelector('.btn-label');
  const problem = ta.value.trim();

  dismissError();

  if (!problem) {
    ta.focus();
    showError('Please describe your situation before looking up the law.');
    return;
  }

  if (problem.length < 8) {
    ta.focus();
    showError('Please add a few more words so we can find the most relevant Indian statute.');
    return;
  }

  btn.disabled = true;
  btn.classList.add('loading');
  label.textContent = 'Preparing brief…';

  sessionStorage.setItem('nyaya_problem', problem);
  sessionStorage.removeItem('nyaya_analysis');
  window.location.href = `/results?q=${encodeURIComponent(problem)}`;
}

/* ── Helplines Copy ──────────────────────────────────────── */
function copyHelpline(number, name) {
  copyToClipboard(number, `${name} (${number}) copied`);
}

/* ── Local History Drawer ────────────────────────────────── */
function loadHistory() {
  try {
    const parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function refreshHistoryBadge() {
  const badge = document.getElementById('historyCount');
  if (!badge) return;
  const count = loadHistory().length;
  badge.textContent = count > 99 ? '99+' : String(count);
  badge.hidden = count === 0;
}

function openHistoryDrawer() {
  const drawer = document.getElementById('historyDrawer');
  const backdrop = document.getElementById('drawerBackdrop');
  const btn = document.getElementById('historyToggleBtn');
  renderHistoryList();
  drawer.hidden = false;
  backdrop.hidden = false;
  btn.setAttribute('aria-expanded', 'true');
  document.getElementById('historySearch').focus();
}

function closeHistoryDrawer() {
  const drawer = document.getElementById('historyDrawer');
  const backdrop = document.getElementById('drawerBackdrop');
  const btn = document.getElementById('historyToggleBtn');
  if (!drawer || drawer.hidden) return;
  drawer.hidden = true;
  backdrop.hidden = true;
  btn.setAttribute('aria-expanded', 'false');
}

function renderHistoryList() {
  const container = document.getElementById('historyList');
  const clearBtn = document.getElementById('clearHistoryBtn');
  const q = (document.getElementById('historySearch').value || '').trim().toLowerCase();
  const all = loadHistory();
  clearBtn.disabled = all.length === 0;

  const filtered = q
    ? all.filter((item) =>
        (item.query || '').toLowerCase().includes(q) ||
        (item.law || '').toLowerCase().includes(q) ||
        (item.category || '').toLowerCase().includes(q)
      )
    : all;

  if (!filtered.length) {
    container.innerHTML = `<div class="history-empty">${
      all.length
        ? 'No saved inquiries match that search.'
        : 'Your completed briefs will appear here so you can reopen them anytime.'
    }</div>`;
    return;
  }

  container.innerHTML = '';
  filtered.forEach((item) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'history-item';
    btn.innerHTML = `
      <div class="history-meta">
        <span class="history-cat">${escapeHtml(item.category || 'General')}</span>
        <span>${formatRelativeDate(item.savedAt)}</span>
      </div>
      <div class="history-q">${escapeHtml(item.query)}</div>
      <div class="history-law">${escapeHtml(item.law || 'Indian statutory guidance')}</div>
    `;
    btn.onclick = () => {
      sessionStorage.setItem('nyaya_problem', item.query);
      sessionStorage.removeItem('nyaya_analysis');
      window.location.href = `/results?q=${encodeURIComponent(item.query)}`;
    };
    container.appendChild(btn);
  });
}

function clearAllHistory() {
  try {
    localStorage.removeItem(HISTORY_KEY);
  } catch (e) {}
  refreshHistoryBadge();
  renderHistoryList();
  showToast('Saved history cleared');
}

/* ── Utilities ───────────────────────────────────────────── */
function copyToClipboard(text, message) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(
      () => showToast(message),
      () => fallbackCopy(text, message)
    );
  } else {
    fallbackCopy(text, message);
  }
}

function fallbackCopy(text, message) {
  const area = document.createElement('textarea');
  area.value = text;
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  try {
    document.execCommand('copy');
    showToast(message);
  } catch {
    showToast('Copy unavailable in this browser');
  }
  area.remove();
}

function showToast(msg) {
  const toast = document.getElementById('toast');
  if (!toast) return;
  toast.textContent = msg;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 2400);
}

function formatRelativeDate(iso) {
  if (!iso) return '';
  const diffSec = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
  if (diffSec < 60) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function escapeHtml(text) {
  if (!text) return '';
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
