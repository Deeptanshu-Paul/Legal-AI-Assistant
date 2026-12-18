/* ══════════════════════════════════════════════════════════
   Nyaya — Legal Brief Report Controller
   ══════════════════════════════════════════════════════════ */

const HISTORY_KEY = 'nyaya_history';
const CHECK_STATE_PREFIX = 'nyaya_checks_';
const THEME_KEY = 'nyaya_theme';

const HIGHLIGHT_STOP_WORDS = new Set([
  'about', 'after', 'again', 'also', 'because', 'been', 'before', 'being',
  'could', 'does', 'from', 'have', 'here', 'into', 'more', 'most', 'only',
  'other', 'over', 'said', 'same', 'should', 'some', 'such', 'than', 'that',
  'their', 'them', 'then', 'there', 'these', 'they', 'this', 'those', 'very',
  'were', 'what', 'when', 'where', 'which', 'while', 'will', 'with', 'would',
  'your', 'even', 'last', 'just', 'like', 'made', 'make', 'still', 'want'
]);

let currentQuery = '';
let currentData = null;
let allClausesExpanded = true;
let loadingTimer = null;
let toastTimer = null;

document.addEventListener('DOMContentLoaded', () => {
  displayReportDate();
  initRefineBox();
  initTocSpy();
  loadAndRenderReport();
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

/* ── Dates ───────────────────────────────────────────────── */
function displayReportDate() {
  const formatted = new Date().toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'long',
    year: 'numeric'
  });
  const dateEl = document.getElementById('reportDate');
  const printDateEl = document.getElementById('printDate');
  if (dateEl) dateEl.textContent = formatted;
  if (printDateEl) printDateEl.textContent = formatted.toUpperCase();
}

/* ── Multi-stage Loading Animation ───────────────────────── */
function startLoadingStages() {
  const stages = document.querySelectorAll('#loadingStages .stage');
  const sub = document.getElementById('loadingSubtext');
  const messages = [
    'Reading key facts and dates from your situation.',
    'Matching against indexed Indian Acts and sections.',
    'Putting together practical steps and a readiness checklist.'
  ];
  let idx = 0;

  clearInterval(loadingTimer);
  loadingTimer = setInterval(() => {
    idx += 1;
    if (idx >= stages.length) {
      clearInterval(loadingTimer);
      return;
    }
    stages.forEach((el, i) => {
      el.classList.toggle('done', i < idx);
      el.classList.toggle('active', i === idx);
    });
    if (sub && messages[idx]) sub.textContent = messages[idx];
  }, 550);
}

function stopLoadingStages() {
  clearInterval(loadingTimer);
}

/* ── Fetch & Render ──────────────────────────────────────── */
async function loadAndRenderReport() {
  const loadingCard = document.getElementById('loadingCard');
  const urlParams = new URLSearchParams(window.location.search);
  let problem = urlParams.get('q') || sessionStorage.getItem('nyaya_problem');

  if (!problem || !problem.trim()) {
    loadingCard.hidden = true;
    showError('No legal situation was provided. Start a new inquiry from the consultation desk.');
    return;
  }

  problem = problem.trim();
  currentQuery = problem;
  startLoadingStages();

  const cachedStr = sessionStorage.getItem('nyaya_analysis');
  const cachedProblem = sessionStorage.getItem('nyaya_problem');
  if (cachedStr && cachedProblem === problem) {
    try {
      const data = JSON.parse(cachedStr);
      stopLoadingStages();
      renderData(problem, data);
      return;
    } catch (e) {}
  }

  try {
    const res = await fetch('/api/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ problem }),
      signal: AbortSignal.timeout(30000)
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || `Server returned an error (${res.status}).`);
    }

    const data = await res.json();
    sessionStorage.setItem('nyaya_analysis', JSON.stringify(data));
    sessionStorage.setItem('nyaya_problem', problem);

    stopLoadingStages();
    renderData(problem, data);
  } catch (err) {
    stopLoadingStages();
    loadingCard.hidden = true;
    showError(err.message || 'Unable to reach the local legal lookup service. Check that app.py is running.');
  }
}

function renderData(queryText, data) {
  currentQuery = queryText;
  currentData = data;

  document.getElementById('loadingCard').hidden = true;
  document.getElementById('errorCard').hidden = true;

  document.getElementById('resultQueryEcho').textContent = queryText;
  document.getElementById('resultRisk').textContent = data.risk_category || 'General';
  document.getElementById('resultRagSource').textContent = humanizeSource(data.answer_source);

  document.getElementById('resultLaw').textContent = data.law || 'Indian Statutory Law';
  document.getElementById('resultSection').textContent = data.section || 'Applicable Provisions';

  const simPill = document.getElementById('relevancePill');
  const simVal = document.getElementById('ragSimilarity');
  if (data.rag_similarity && data.rag_similarity !== 'N/A') {
    simVal.textContent = data.rag_similarity;
    simPill.hidden = false;
  } else {
    simPill.hidden = true;
  }

  document.getElementById('resultAnswer').textContent =
    data.expected_answer || 'No plain-language assessment is available for this entry.';
  document.getElementById('resultBasis').textContent =
    data.solution_based_on_law || 'Refer to the cited statutory extracts below for exact wording.';

  // Pre-fill refine input cleanly
  const refineInput = document.getElementById('refineInput');
  if (refineInput) refineInput.value = queryText;

  // Interactive checklists
  const actionSteps = splitIntoItems(data.solution || 'Preserve your records and consult a qualified advocate.');
  renderChecklist({
    containerId: 'resultSolutionList',
    items: actionSteps,
    scopeKey: `act_${hashString(queryText)}`,
    numbered: true,
    onProgress: (done, total) => {
      const wrap = document.getElementById('actionProgressWrap');
      const fill = document.getElementById('actionProgressFill');
      const text = document.getElementById('actionProgressText');
      if (!total) {
        wrap.hidden = true;
        return;
      }
      wrap.hidden = false;
      fill.style.width = `${Math.round((done / total) * 100)}%`;
      text.textContent = `${done} of ${total} done`;
    }
  });

  const conditionItems = splitIntoItems(
    data.applicable_conditions || 'Applicability depends on your dates, location, and supporting documents.'
  );
  renderChecklist({
    containerId: 'resultConditionsList',
    items: conditionItems,
    scopeKey: `cond_${hashString(queryText)}`,
    numbered: false,
    onProgress: (done, total) => {
      const tally = document.getElementById('evidenceTally');
      if (tally) tally.textContent = total ? `${done}/${total}` : '';
    }
  });

  renderClauses(data.retrieved_sections || []);
  saveToHistory(queryText, data);

  document.getElementById('reportContent').hidden = false;
  document.title = `${data.law || 'Legal Brief'} — Nyaya`;
}

function humanizeSource(src) {
  if (!src) return 'Statutory match';
  const s = src.toLowerCase();
  if (s.includes('dataset')) return 'Matched case pattern';
  if (s.includes('statutory')) return 'Statutory text lookup';
  if (s.includes('no confident')) return 'Broad search';
  return src;
}

/* ── Interactive Checklists ──────────────────────────────── */
function splitIntoItems(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];

  // Prefer explicit newline/bullet splitting if present
  const rawLines = String(text).split(/\r?\n+/).map((l) => l.replace(/^[\s•\-\d.)]+/, '').trim()).filter(Boolean);
  if (rawLines.length > 1) return rawLines;

  // Split into natural sentences while preserving abbreviations like Sec., Rs., etc.
  const sentences = clean.match(/[^.!?]+(?:[.!?]+|$)/g) || [clean];
  const merged = [];
  sentences.forEach((part) => {
    const trimmed = part.trim();
    if (!trimmed) return;
    if (
      merged.length &&
      (/\b(Sec|Rs|Dr|Mr|Mrs|No|e\.g|i\.e)\.$/i.test(merged[merged.length - 1]) || trimmed.length < 18)
    ) {
      merged[merged.length - 1] += ` ${trimmed}`;
    } else {
      merged.push(trimmed);
    }
  });
  return merged;
}

function loadCheckState(scopeKey) {
  try {
    return JSON.parse(localStorage.getItem(CHECK_STATE_PREFIX + scopeKey) || '{}');
  } catch {
    return {};
  }
}

function saveCheckState(scopeKey, state) {
  try {
    localStorage.setItem(CHECK_STATE_PREFIX + scopeKey, JSON.stringify(state));
  } catch (e) {}
}

function renderChecklist({ containerId, items, scopeKey, numbered, onProgress }) {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.innerHTML = '';

  const state = loadCheckState(scopeKey);
  const updateProgress = () => {
    const done = items.filter((_, i) => Boolean(state[i])).length;
    if (onProgress) onProgress(done, items.length);
  };

  items.forEach((text, i) => {
    const isChecked = Boolean(state[i]);
    const label = document.createElement('label');
    label.className = `check-row${isChecked ? ' checked' : ''}`;

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = isChecked;

    const box = document.createElement('span');
    box.className = 'custom-check';
    box.setAttribute('aria-hidden', 'true');
    box.innerHTML = `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`;

    const content = document.createElement('span');
    content.className = 'check-text';
    content.innerHTML = numbered
      ? `<span class="check-step-idx">${String(i + 1).padStart(2, '0')}</span>${escapeHtml(text)}`
      : escapeHtml(text);

    checkbox.addEventListener('change', () => {
      state[i] = checkbox.checked;
      label.classList.toggle('checked', checkbox.checked);
      saveCheckState(scopeKey, state);
      updateProgress();
    });

    label.appendChild(checkbox);
    label.appendChild(box);
    label.appendChild(content);
    container.appendChild(label);
  });

  updateProgress();
}

/* ── Statutory Clauses & Highlighting ────────────────────── */
function getQueryKeywords(query) {
  const tokens = (query.toLowerCase().match(/[a-z0-9]{4,}/g) || []).filter(
    (w) => !HIGHLIGHT_STOP_WORDS.has(w)
  );
  return [...new Set(tokens)].sort((a, b) => b.length - a.length).slice(0, 12);
}

function highlightText(rawText, enabled) {
  const escaped = escapeHtml(rawText);
  if (!enabled) return escaped;
  const keywords = getQueryKeywords(currentQuery);
  if (!keywords.length) return escaped;
  const pattern = keywords.map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const regex = new RegExp(`\\b(${pattern})\\w*`, 'gi');
  return escaped.replace(regex, '<mark>$&</mark>');
}

function renderClauses(clauses) {
  const body = document.getElementById('clausesBody');
  const badge = document.getElementById('retrievedCountBadge');
  const expandBtn = document.getElementById('expandAllBtn');
  const highlightOn = document.getElementById('highlightToggle')?.checked ?? true;

  badge.textContent = String(clauses.length);
  body.innerHTML = '';

  if (!clauses.length) {
    body.innerHTML = '<div class="opinion-prose" style="color:var(--ink-muted);font-size:0.9rem;">No direct statutory extracts were matched for this note.</div>';
    if (expandBtn) expandBtn.hidden = true;
    return;
  }

  if (expandBtn) {
    expandBtn.hidden = false;
    expandBtn.textContent = allClausesExpanded ? 'Collapse all' : 'Expand all';
  }

  clauses.forEach((item, idx) => {
    const pct = item.similarity ? Math.min(100, Math.round(item.similarity * 100)) : 0;
    const card = document.createElement('div');
    card.className = 'clause-card';

    const head = document.createElement('button');
    head.type = 'button';
    head.className = 'clause-card-head';
    head.setAttribute('aria-expanded', String(allClausesExpanded));
    head.innerHTML = `
      <div class="clause-head-left">
        <span class="clause-act">${escapeHtml(item.law_name || 'Statute')}</span>
        <span class="clause-sec">${escapeHtml(item.section_id || `Extract #${idx + 1}`)}</span>
      </div>
      <div class="clause-head-right">
        ${pct ? `
          <span class="sim-bar-wrap" title="Keyword relevance score">
            <span class="sim-bar"><span class="sim-bar-fill" style="width:${Math.max(pct, 10)}%"></span></span>
            <span class="sim-pct">${pct}%</span>
          </span>
        ` : ''}
        <svg class="chevron-icon${allClausesExpanded ? ' open' : ''}" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="m6 9 6 6 6-6"/>
        </svg>
      </div>
    `;

    const bodyEl = document.createElement('div');
    bodyEl.className = 'clause-body';
    bodyEl.hidden = !allClausesExpanded;

    const extract = document.createElement('div');
    extract.className = 'clause-extract';
    extract.dataset.raw = item.text || '';
    extract.innerHTML = highlightText(item.text || '', highlightOn);

    const foot = document.createElement('div');
    foot.className = 'clause-card-foot no-print';
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn-mini-copy';
    copyBtn.innerHTML = `
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
      </svg>
      <span>Copy extract</span>
    `;
    copyBtn.onclick = () => {
      copyToClipboard(
        `${item.law_name} — ${item.section_id}\n${item.text}`,
        `${item.section_id} copied`
      );
    };
    foot.appendChild(copyBtn);

    bodyEl.appendChild(extract);
    bodyEl.appendChild(foot);

    head.onclick = () => {
      const willOpen = bodyEl.hidden;
      bodyEl.hidden = !willOpen;
      head.setAttribute('aria-expanded', String(willOpen));
      head.querySelector('.chevron-icon').classList.toggle('open', willOpen);
    };

    card.appendChild(head);
    card.appendChild(bodyEl);
    body.appendChild(card);
  });
}

function toggleKeywordHighlights() {
  const enabled = document.getElementById('highlightToggle')?.checked ?? false;
  document.querySelectorAll('.clause-extract').forEach((el) => {
    el.innerHTML = highlightText(el.dataset.raw || '', enabled);
  });
}

function toggleClausesDrawer() {
  const body = document.getElementById('clausesBody');
  const arrow = document.getElementById('clausesArrow');
  const btn = document.getElementById('clausesMasterToggle');
  const willOpen = body.hidden;
  body.hidden = !willOpen;
  arrow.classList.toggle('open', willOpen);
  btn.setAttribute('aria-expanded', String(willOpen));
}

function toggleExpandAllClauses() {
  allClausesExpanded = !allClausesExpanded;
  const expandBtn = document.getElementById('expandAllBtn');
  if (expandBtn) expandBtn.textContent = allClausesExpanded ? 'Collapse all' : 'Expand all';

  document.querySelectorAll('#clausesBody .clause-card').forEach((card) => {
    const head = card.querySelector('.clause-card-head');
    const body = card.querySelector('.clause-body');
    const arrow = card.querySelector('.chevron-icon');
    body.hidden = !allClausesExpanded;
    head.setAttribute('aria-expanded', String(allClausesExpanded));
    arrow.classList.toggle('open', allClausesExpanded);
  });
}

/* ── Sticky TOC Scroll Spy ───────────────────────────────── */
function initTocSpy() {
  const links = document.querySelectorAll('.toc-link');
  const sections = [...links]
    .map((link) => document.getElementById(link.dataset.target))
    .filter(Boolean);

  if (!('IntersectionObserver' in window) || !sections.length) return;

  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          links.forEach((l) => l.classList.toggle('active', l.dataset.target === entry.target.id));
        }
      });
    },
    { rootMargin: '-28% 0px -60% 0px', threshold: 0 }
  );

  sections.forEach((sec) => observer.observe(sec));
}

/* ── Refine / Follow-up ──────────────────────────────────── */
function initRefineBox() {
  const ta = document.getElementById('refineInput');
  if (!ta) return;
  ta.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      submitRefinement();
    }
  });
}

function focusRefineBox() {
  const box = document.getElementById('refineBox');
  const ta = document.getElementById('refineInput');
  if (box && ta) {
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => {
      ta.focus();
      ta.setSelectionRange(ta.value.length, ta.value.length);
    }, 300);
  }
}

function submitRefinement() {
  const ta = document.getElementById('refineInput');
  const nextQuery = (ta.value || '').trim();
  if (nextQuery.length < 8) {
    showToast('Please enter at least 8 characters to update this brief');
    ta.focus();
    return;
  }
  sessionStorage.setItem('nyaya_problem', nextQuery);
  sessionStorage.removeItem('nyaya_analysis');
  window.location.href = `/results?q=${encodeURIComponent(nextQuery)}`;
}

/* ── Export & Copy Actions ───────────────────────────────── */
function buildPlainTextBrief() {
  if (!currentData) return '';
  return [
    'NYAYA — INDIAN LEGAL GUIDANCE BRIEF',
    `Date: ${new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}`,
    `Category: ${currentData.risk_category || 'General'}`,
    '',
    `PRESENTED SITUATION:\n${currentQuery}`,
    '',
    `PRIMARY STATUTE:\n${currentData.law || 'Indian Statutory Law'}`,
    `RELEVANT PROVISION(S):\n${currentData.section || 'Applicable Provisions'}`,
    '',
    `PLAIN-LANGUAGE ASSESSMENT:\n${currentData.expected_answer || ''}`,
    '',
    `SUGGESTED NEXT STEPS:\n${currentData.solution || ''}`,
    '',
    `STATUTORY BASIS & RIGHTS:\n${currentData.solution_based_on_law || ''}`,
    '',
    `READINESS & CONDITIONS:\n${currentData.applicable_conditions || ''}`,
    '',
    'Notice: Informational guidance only. Verify deadlines and filing forums with an enrolled advocate.'
  ].join('\n');
}

function copyCitation() {
  const law = document.getElementById('resultLaw').textContent;
  const sec = document.getElementById('resultSection').textContent;
  copyToClipboard(`${law} — ${sec}`, 'Citation copied');
}

function copyAnalysis() {
  const text = buildPlainTextBrief();
  if (!text) return;
  copyToClipboard(text, 'Brief copied to clipboard');
  const btnText = document.getElementById('copyBtnText');
  if (btnText) {
    btnText.textContent = 'Copied';
    setTimeout(() => { btnText.textContent = 'Copy'; }, 1800);
  }
}

function downloadBrief() {
  const text = buildPlainTextBrief();
  if (!text) return;
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const slug = (currentData?.risk_category || 'legal').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  a.href = url;
  a.download = `nyaya-brief-${slug}.txt`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast('Brief downloaded (.txt)');
}

/* ── Save to Local History ───────────────────────────────── */
function saveToHistory(queryText, data) {
  try {
    const existing = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
    const list = Array.isArray(existing) ? existing : [];
    const deduped = list.filter((item) => item.query !== queryText);
    deduped.unshift({
      query: queryText,
      law: data.law || 'Indian Statutory Law',
      category: data.risk_category || 'General',
      savedAt: new Date().toISOString()
    });
    localStorage.setItem(HISTORY_KEY, JSON.stringify(deduped.slice(0, 25)));
  } catch (e) {}
}

/* ── Errors & Helpers ────────────────────────────────────── */
function showError(msg) {
  const errCard = document.getElementById('errorCard');
  const msgEl = document.getElementById('errorMessage');
  if (errCard && msgEl) {
    msgEl.textContent = msg;
    errCard.hidden = false;
  }
}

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

function hashString(str) {
  let hash = 5381;
  for (let i = 0; i < str.length; i += 1) {
    hash = ((hash << 5) + hash) + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash).toString(36);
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
