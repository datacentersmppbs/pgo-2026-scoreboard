'use strict';

(function () {
  // Di Vercel selalu pakai /api/scores; saat preview di localhost XAMPP pakai snapshot lokal.
  const IS_LOCAL_PREVIEW = (location.hostname === 'localhost' || location.hostname === '127.0.0.1')
    && location.pathname.includes('/pgo-olympiad/');
  const API_URL = IS_LOCAL_PREVIEW ? '/pgo-olympiad/api/public_preview.php' : '/api/scores';
  const MIN_POLL_SEC = 10;
  const MAX_POLL_SEC = 120;

  let payload = null;
  let lastFetchMs = 0;
  let pollTimer = null;
  let isFetching = false;
  let lastManualMs = 0;

  // Simpan baris mana yang sedang dibuka di HP agar tidak tertutup saat auto-refresh.
  const expandedRows = new Set();

  // Navigation state: { gradeLevel: number|null, branchCode: string|null, phase: 'prelim'|'final' }
  const state = {
    gradeLevel: null,
    branchCode: null,
    phase: 'prelim'
  };

  const els = {
    eventTitle: document.getElementById('eventTitle'),
    liveBadge: document.getElementById('liveBadge'),
    liveLabel: document.getElementById('liveLabel'),
    btnRefresh: document.getElementById('btnRefresh'),
    btnHome: document.getElementById('btnHome'),
    updatedText: document.getElementById('updatedText'),
    noticeBanner: document.getElementById('noticeBanner'),
    crumbs: document.getElementById('crumbs'),
    root: document.getElementById('appRoot')
  };

  function esc(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatNowWib() {
    try {
      const now = new Date();
      const fmtDate = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit',
        month: 'short',
        year: 'numeric'
      }).format(now);
      const fmtTime = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Jakarta',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      }).format(now).replace(/\./g, ':');
      return `${fmtDate}, ${fmtTime} WIB`;
    } catch (_) {
      return new Date().toLocaleString('id-ID');
    }
  }

  function formatEventTitle(raw) {
    const base = String(raw || 'Projhis Grand Olympic 2026').trim();
    if (/olympiad/i.test(base)) return base;
    return `${base} — Olympiad`;
  }

  function parseHash() {
    const raw = (location.hash || '').replace(/^#\/?/, '').trim();
    if (!raw) {
      state.gradeLevel = null;
      state.branchCode = null;
      state.phase = 'prelim';
      return;
    }
    const parts = raw.split('/').filter(Boolean);
    const gMatch = (parts[0] || '').match(/^k(\d+)$/i);
    state.gradeLevel = gMatch ? parseInt(gMatch[1], 10) : null;
    state.branchCode = parts[1] ? decodeURIComponent(parts[1]).toUpperCase() : null;
    state.phase = parts[2] === 'final' ? 'final' : 'prelim';
  }

  function writeHash() {
    let h = '';
    if (state.gradeLevel) {
      h = `#k${state.gradeLevel}`;
      if (state.branchCode) {
        h += `/${encodeURIComponent(state.branchCode)}/${state.phase === 'final' ? 'final' : 'prelim'}`;
      }
    }
    if (location.hash !== h) {
      history.replaceState(null, '', h || location.pathname + location.search);
    }
  }

  function getPollSeconds() {
    const sec = payload && Number(payload.poll_seconds);
    if (Number.isFinite(sec) && sec >= MIN_POLL_SEC && sec <= MAX_POLL_SEC) {
      return sec;
    }
    return 30;
  }

  function setLiveStatus(mode) {
    els.liveBadge.className = 'live-pill';
    if (mode === 'paused') {
      els.liveBadge.classList.add('is-paused');
      els.liveLabel.textContent = 'JEDA';
    } else if (mode === 'error') {
      els.liveBadge.classList.add('is-error');
      els.liveLabel.textContent = 'RETRY';
    } else {
      els.liveLabel.textContent = 'LIVE';
    }
  }

  function showNotice(msg) {
    if (!msg) {
      els.noticeBanner.style.display = 'none';
      els.noticeBanner.textContent = '';
      return;
    }
    els.noticeBanner.textContent = msg;
    els.noticeBanner.style.display = 'block';
  }

  function scheduleNextPoll() {
    if (pollTimer) {
      clearTimeout(pollTimer);
      pollTimer = null;
    }
    if (document.hidden) {
      setLiveStatus('paused');
      return;
    }
    // Jitter acak 0-3 detik agar ratusan HP tidak menembak di detik yang persis sama.
    const jitterMs = Math.floor(Math.random() * 3000);
    const delayMs = getPollSeconds() * 1000 + jitterMs;
    pollTimer = setTimeout(() => {
      fetchScores(false);
    }, delayMs);
  }

  async function fetchScores(isManual) {
    if (isFetching) return;
    if (isManual) {
      const now = Date.now();
      if (now - lastManualMs < 3000) return;
      lastManualMs = now;
    }
    isFetching = true;
    els.btnRefresh.disabled = true;
    els.btnRefresh.classList.add('is-spinning');

    try {
      // TANPA query string acak (?t=...) supaya Edge Cache Vercel (s-maxage=10) bekerja 100%.
      const res = await fetch(API_URL, {
        method: 'GET',
        headers: { Accept: 'application/json' }
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data || data.error) {
        throw new Error((data && data.error) || `HTTP ${res.status}`);
      }

      payload = data;
      lastFetchMs = Date.now();
      els.eventTitle.textContent = formatEventTitle(data.event_title);
      // Diperbarui setiap kali auto-refresh atau tombol Refresh berhasil mengambil data.
      els.updatedText.textContent = `Last update: ${formatNowWib()}`;
      showNotice('');
      setLiveStatus(document.hidden ? 'paused' : 'live');
      render();
    } catch (err) {
      setLiveStatus('error');
      if (payload) {
        showNotice('Koneksi sementara terputus — menampilkan data terakhir yang tersimpan.');
      } else {
        els.updatedText.textContent = 'Belum terhubung ke server skor';
        els.root.innerHTML = `
          <div class="state-card">
            <h2 class="state-title">Skor Belum Dapat Dimuat</h2>
            <p class="state-sub">${esc(err.message || 'Silakan coba tekan tombol Refresh beberapa saat lagi.')}</p>
          </div>
        `;
      }
    } finally {
      isFetching = false;
      els.btnRefresh.disabled = false;
      els.btnRefresh.classList.remove('is-spinning');
      scheduleNextPoll();
    }
  }

  function findGrade(level) {
    if (!payload || !Array.isArray(payload.grades)) return null;
    return payload.grades.find((g) => Number(g.level) === Number(level)) || null;
  }

  function findBranch(grade, code) {
    if (!grade || !Array.isArray(grade.branches)) return null;
    return grade.branches.find((b) => String(b.code).toUpperCase() === String(code).toUpperCase()) || null;
  }

  function navigate(nextGrade, nextBranch, nextPhase) {
    state.gradeLevel = nextGrade;
    state.branchCode = nextBranch;
    state.phase = nextPhase === 'final' ? 'final' : 'prelim';
    writeHash();
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function renderCrumbs(grade, branch) {
    if (!grade) {
      els.crumbs.style.display = 'none';
      els.crumbs.innerHTML = '';
      return;
    }

    const parts = [];
    parts.push(`<button type="button" class="crumb-back" data-nav="home">&larr; Semua Kelas</button>`);
    parts.push(`<span class="crumb-sep">/</span>`);

    if (!branch) {
      parts.push(`<span class="crumb-chip is-current">${esc(grade.name)}</span>`);
    } else {
      parts.push(`<button type="button" class="crumb-chip" data-nav="grade">${esc(grade.name)}</button>`);
      parts.push(`<span class="crumb-sep">/</span>`);
      parts.push(`<span class="crumb-chip is-current">${esc(branch.name)}</span>`);
    }

    els.crumbs.innerHTML = parts.join('');
    els.crumbs.style.display = 'flex';

    els.crumbs.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-nav');
        if (target === 'home') navigate(null, null, 'prelim');
        else if (target === 'grade') navigate(grade.level, null, 'prelim');
      });
    });
  }

  function renderGradePicker() {
    const grades = (payload && Array.isArray(payload.grades)) ? payload.grades : [];
    if (grades.length === 0) {
      els.root.innerHTML = `
        <div class="state-card">
          <h2 class="state-title">Coming Soon</h2>
        </div>
      `;
      return;
    }

    const cardsHtml = grades.map((g) => {
      const lvl = Number(g.level);
      const isOn = Boolean(g.active);
      const imgSrc = `./img/grade-${lvl}.jpg`;
      return `
        <button type="button"
                class="grade-card ${isOn ? 'is-active' : 'is-coming-soon'}"
                aria-label="${esc(g.name)}${isOn ? '' : ' — Coming Soon'}"
                ${isOn ? `data-grade="${esc(lvl)}"` : 'disabled aria-disabled="true"'}>
          <img src="${esc(imgSrc)}" alt="${esc(g.name)}" class="grade-card-img" loading="eager">
          ${isOn ? '' : '<span class="coming-soon-stamp" aria-hidden="true">Coming Soon</span>'}
        </button>
      `;
    }).join('');

    els.root.innerHTML = `
      <section class="section-intro is-centered">
        <h2 class="section-title">Pilih Jenjang Kelas</h2>
      </section>
      <section class="grade-grid">${cardsHtml}</section>
    `;

    els.root.querySelectorAll('[data-grade]').forEach((btn) => {
      btn.addEventListener('click', () => {
        navigate(parseInt(btn.getAttribute('data-grade'), 10), null, 'prelim');
      });
    });
  }

  function renderBranchPicker(grade) {
    const branches = Array.isArray(grade.branches) ? grade.branches : [];
    if (branches.length === 0) {
      els.root.innerHTML = `
        <div class="state-card">
          <h2 class="state-title">Belum Ada Cabang Aktif</h2>
        </div>
      `;
      return;
    }

    const BRANCH_IMAGES = {
      'BIND-I': './img/branch-bind-i.jpg',
      'MATH-I': './img/branch-math-i.jpg',
      'ENG-I': './img/branch-eng-i.jpg',
      'SCI-I': './img/branch-sci-i.jpg',
      'INFO-T': './img/branch-info-t.jpg',
      'SOC-T': './img/branch-soc-t.jpg',
      'BIND-T': './img/branch-bind-t.jpg',
      'MATH-T': './img/branch-math-t.jpg',
      'ENG-T': './img/branch-eng-t.jpg',
      'SCI-T': './img/branch-sci-t.jpg'
    };

    const BRANCH_ORDER = [
      'BIND-I', 'MATH-I', 'ENG-I', 'SCI-I',
      'BIND-T', 'MATH-T', 'ENG-T', 'SCI-T',
      'SOC-T', 'INFO-T'
    ];
    const orderIdx = (code) => {
      const i = BRANCH_ORDER.indexOf(String(code || '').toUpperCase());
      return i === -1 ? 999 : i;
    };
    const sortedBranches = [...branches].sort((a, b) => orderIdx(a.code) - orderIdx(b.code));

    const cardsHtml = sortedBranches.map((b) => {
      const code = String(b.code || '').toUpperCase();
      const imgSrc = BRANCH_IMAGES[code];
      if (imgSrc) {
        return `
          <button type="button" class="branch-card" data-branch="${esc(b.code)}" aria-label="${esc(b.name)}">
            <img src="${esc(imgSrc)}" alt="${esc(b.name)}" class="branch-card-img" loading="eager">
          </button>
        `;
      }
      return `
        <button type="button" class="branch-card" data-branch="${esc(b.code)}" aria-label="${esc(b.name)}">
          <span class="branch-card-fallback">${esc(b.name)}</span>
        </button>
      `;
    }).join('');

    els.root.innerHTML = `
      <section class="section-intro is-centered">
        <h2 class="section-title">Pilih Cabang Lomba</h2>
      </section>
      <section class="branch-grid">${cardsHtml}</section>
    `;

    els.root.querySelectorAll('[data-branch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        // Langsung masuk ke halaman skor Penyisihan (tanpa kartu perantara R1-4 / Final).
        navigate(grade.level, btn.getAttribute('data-branch'), 'prelim');
      });
    });
  }

  function renderPhaseTabs(branch, activePhase) {
    const finalActive = Boolean(branch.final && branch.final.active);
    return `
      <div class="phase-tabs" role="tablist" aria-label="Pilih babak">
        <button type="button" class="phase-tab ${activePhase === 'prelim' ? 'is-active' : ''}" data-tab="prelim">
          Penyisihan
        </button>
        <button type="button" class="phase-tab ${activePhase === 'final' ? 'is-active' : ''}" data-tab="final" ${finalActive ? '' : 'disabled'}>
          Final ${finalActive ? '' : '· Soon'}
        </button>
      </div>
    `;
  }

  function bindPhaseTabs(grade, branch) {
    els.root.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = btn.getAttribute('data-tab');
        if (p === 'final' && !(branch.final && branch.final.active)) return;
        navigate(grade.level, branch.code, p);
      });
    });
  }

  function chevronSvg() {
    return `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg>`;
  }

  function renderDetailItems(items, mobileGridClass) {
    const desktopHtml = items.map((it) => `
      <div class="d-chip ${it.tone || ''}">
        <span class="d-k">${esc(it.label)}</span>
        <span class="d-v">${esc(it.value)}</span>
      </div>
    `).join('');

    const mobileHtml = items.map((it) => `
      <div class="stat-tile ${it.tone || ''}">
        <span class="stat-k">${esc(it.label)}</span>
        <span class="stat-v">${esc(it.value)}</span>
      </div>
    `).join('');

    return {
      desktopHtml: `<div class="lb-details-desktop">${desktopHtml}</div>`,
      mobileHtml: `<div class="lb-details-mobile"><div class="lb-drawer-grid ${mobileGridClass}">${mobileHtml}</div></div>`
    };
  }

  function bindRowToggles() {
    els.root.querySelectorAll('.lb-row-main').forEach((btn) => {
      btn.addEventListener('click', () => {
        // Hanya toggle di tampilan ponsel (<=820px)
        if (window.innerWidth > 820) return;
        const row = btn.closest('.lb-row');
        if (!row) return;
        const key = row.getAttribute('data-row-key');
        const isOpen = row.classList.toggle('is-open');
        btn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        if (key) {
          if (isOpen) expandedRows.add(key);
          else expandedRows.delete(key);
        }
      });
    });
  }

  function renderPrelimScores(grade, branch) {
    const prelim = branch.prelim || { has_locked_finalists: false, rows: [] };
    const rows = Array.isArray(prelim.rows) ? prelim.rows : [];

    let listHtml = '';
    if (rows.length === 0) {
      listHtml = `
        <div class="state-card">
          <h3 class="state-title">Belum Ada Nilai Penyisihan</h3>
        </div>
      `;
    } else {
      const allZero = rows.every((r) => (Number(r.total) || 0) === 0);
      listHtml = `<section class="lb-list">${rows.map((r) => {
        const rank = Number(r.rank) || 0;
        const rankClass = (!allZero && rank >= 1 && rank <= 3) ? `is-rank-${rank}` : '';
        const rankLabel = allZero ? '-' : `#${rank}`;
        const isFinalist = r.status === 'finalist';
        const rounds = Array.isArray(r.rounds) ? r.rounds : [0, 0, 0, 0];
        const violCount = Number(r.violation_count) || 0;
        const violPen = Number(r.violation_penalty) || 0;
        const rowKey = `${grade.level}:${branch.code}:prelim:${r.class_name}`;
        const isOpen = expandedRows.has(rowKey);

        const details = renderDetailItems([
          { label: 'Round 1', value: rounds[0] ?? 0, tone: 'tone-sky' },
          { label: 'Round 2', value: rounds[1] ?? 0, tone: 'tone-sky' },
          { label: 'Round 3', value: rounds[2] ?? 0, tone: 'tone-lav' },
          { label: 'Round 4', value: rounds[3] ?? 0, tone: 'tone-lav' },
          {
            label: violCount > 0 ? `Pelanggaran (${violCount}×)` : 'Pelanggaran',
            value: violCount > 0 ? `-${violPen}` : '0',
            tone: violCount > 0 ? 'tone-danger' : ''
          }
        ], 'cols-5');

        return `
          <article class="lb-row ${rankClass} ${isFinalist ? 'is-finalist' : ''} ${isOpen ? 'is-open' : ''}" data-row-key="${esc(rowKey)}">
            <button type="button" class="lb-row-main" aria-expanded="${isOpen ? 'true' : 'false'}">
              <div class="lb-left">
                <div class="rank-badge ${allZero ? 'is-unranked' : ''}">${esc(rankLabel)}</div>
                <div class="class-info">
                  <h3 class="class-name">${esc(r.class_name)}</h3>
                  ${isFinalist ? '<span class="pill-badge pill-finalist">Lanjut Final</span>' : ''}
                </div>
              </div>
              ${details.desktopHtml}
              <div class="lb-score-wrap">
                <div class="lb-total">${esc(r.total)}</div>
                <span class="lb-chevron">${chevronSvg()}</span>
              </div>
            </button>
            ${details.mobileHtml}
          </article>
        `;
      }).join('')}</section>`;
    }

    els.root.innerHTML = `
      <section class="section-intro">
        <h2 class="section-title">${esc(branch.name)}</h2>
        ${renderPhaseTabs(branch, 'prelim')}
      </section>
      ${listHtml}
    `;
    bindPhaseTabs(grade, branch);
    bindRowToggles();
  }

  function renderFinalScores(grade, branch) {
    const fin = branch.final || { active: false, has_betting_p2: false, betting_p3_label: 'Betting Round 3', rows: [] };
    if (!fin.active) {
      els.root.innerHTML = `
        <section class="section-intro">
          <h2 class="section-title">${esc(branch.name)}</h2>
          ${renderPhaseTabs(branch, 'final')}
        </section>
        <div class="state-card">
          <span class="pill-badge pill-soon">Coming Soon</span>
          <h3 class="state-title">Babak Final Belum Dibuka</h3>
        </div>
      `;
      bindPhaseTabs(grade, branch);
      return;
    }

    const rows = Array.isArray(fin.rows) ? fin.rows : [];
    const hasP2 = Boolean(fin.has_betting_p2);
    const p3Label = fin.betting_p3_label || (hasP2 ? 'Betting Round 3' : 'Betting Round 2');

    const allZeroFinal = rows.length > 0 && rows.every((r) => (Number(r.total) || 0) === 0);
    const listHtml = rows.length === 0
      ? `
        <div class="state-card">
          <h3 class="state-title">Menunggu Skor Final</h3>
        </div>
      `
      : `<section class="lb-list">${rows.map((r) => {
          const rank = Number(r.rank) || 0;
          const rankClass = (!allZeroFinal && rank >= 1 && rank <= 3) ? `is-rank-${rank}` : '';
          const rankLabel = allZeroFinal ? '-' : `#${rank}`;
          const violCount = Number(r.violation_count) || 0;
          const violPen = Number(r.violation_penalty) || 0;
          const rowKey = `${grade.level}:${branch.code}:final:${r.class_name}`;
          const isOpen = expandedRows.has(rowKey);

          const items = [
            { label: 'True-False', value: r.tf, tone: 'tone-sky' },
            { label: 'PGO Square', value: r.pgosquare, tone: 'tone-lav' },
            { label: 'Quick Round', value: r.quick, tone: 'tone-mint' },
            { label: 'Betting 1', value: r.betting_p1, tone: 'tone-lemon' }
          ];
          if (hasP2) {
            items.push({ label: 'Betting 2', value: r.betting_p2 ?? 0, tone: 'tone-peach' });
          }
          items.push({ label: p3Label.replace(' Round ', ' '), value: r.betting_p3, tone: 'tone-lemon' });
          items.push({
            label: violCount > 0 ? `Pelanggaran (${violCount}×)` : 'Pelanggaran',
            value: violCount > 0 ? `-${violPen}` : '0',
            tone: violCount > 0 ? 'tone-danger' : ''
          });

          const details = renderDetailItems(items, 'cols-final');

          return `
            <article class="lb-row ${rankClass} ${isOpen ? 'is-open' : ''}" data-row-key="${esc(rowKey)}">
              <button type="button" class="lb-row-main" aria-expanded="${isOpen ? 'true' : 'false'}">
                <div class="lb-left">
                  <div class="rank-badge ${allZeroFinal ? 'is-unranked' : ''}">${esc(rankLabel)}</div>
                  <div class="class-info">
                    <h3 class="class-name">${esc(r.class_name)}</h3>
                  </div>
                </div>
                ${details.desktopHtml}
                <div class="lb-score-wrap">
                  <div class="lb-total">${esc(r.total)}</div>
                  <span class="lb-chevron">${chevronSvg()}</span>
                </div>
              </button>
              ${details.mobileHtml}
            </article>
          `;
        }).join('')}</section>`;

    els.root.innerHTML = `
      <section class="section-intro">
        <h2 class="section-title">${esc(branch.name)}</h2>
        ${renderPhaseTabs(branch, 'final')}
      </section>
      ${listHtml}
    `;
    bindPhaseTabs(grade, branch);
    bindRowToggles();
  }

  function render() {
    if (!payload) return;

    const grade = state.gradeLevel ? findGrade(state.gradeLevel) : null;
    if (!grade || !grade.active) {
      if (state.gradeLevel !== null) {
        state.gradeLevel = null;
        state.branchCode = null;
        state.phase = 'prelim';
        writeHash();
      }
      renderCrumbs(null, null);
      renderGradePicker();
      return;
    }

    const branch = state.branchCode ? findBranch(grade, state.branchCode) : null;
    if (!branch) {
      if (state.branchCode !== null) {
        state.branchCode = null;
        state.phase = 'prelim';
        writeHash();
      }
      renderCrumbs(grade, null);
      renderBranchPicker(grade);
      return;
    }

    renderCrumbs(grade, branch);
    if (state.phase === 'final') {
      renderFinalScores(grade, branch);
    } else {
      renderPrelimScores(grade, branch);
    }
  }

  // Event listeners
  els.btnHome.addEventListener('click', () => navigate(null, null, 'prelim'));
  els.btnRefresh.addEventListener('click', () => fetchScores(true));

  window.addEventListener('hashchange', () => {
    parseHash();
    render();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      scheduleNextPoll();
    } else {
      const stale = Date.now() - lastFetchMs > 10000;
      if (stale) {
        fetchScores(false);
      } else {
        setLiveStatus('live');
        scheduleNextPoll();
      }
    }
  });

  // Boot
  parseHash();
  fetchScores(false);
})();
