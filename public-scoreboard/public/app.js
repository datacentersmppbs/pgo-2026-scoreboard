'use strict';

(function () {
  const API_URL = '/api/scores';
  const MIN_POLL_SEC = 10;
  const MAX_POLL_SEC = 120;

  let payload = null;
  let lastFetchMs = 0;
  let pollTimer = null;
  let isFetching = false;
  let lastManualMs = 0;

  // Navigation state: { gradeLevel: number|null, branchCode: string|null, phase: 'prelim'|'final'|null }
  const state = {
    gradeLevel: null,
    branchCode: null,
    phase: null
  };

  const els = {
    eventTitle: document.getElementById('eventTitle'),
    liveBadge: document.getElementById('liveBadge'),
    liveLabel: document.getElementById('liveLabel'),
    btnRefresh: document.getElementById('btnRefresh'),
    btnHome: document.getElementById('btnHome'),
    updatedText: document.getElementById('updatedText'),
    pollHint: document.getElementById('pollHint'),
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

  function categoryMeta(cat) {
    if (cat === 'individual') return { label: 'Individu', cls: 'pill-ind' };
    if (cat === 'team_is') return { label: 'Tim (Laptop + IFP)', cls: 'pill-team' };
    if (cat === 'lt_team') return { label: 'LT Tim (Laptop + Paper)', cls: 'pill-lt' };
    return { label: cat || 'Cabang', cls: 'pill-ind' };
  }

  function parseHash() {
    const raw = (location.hash || '').replace(/^#\/?/, '').trim();
    if (!raw) {
      state.gradeLevel = null;
      state.branchCode = null;
      state.phase = null;
      return;
    }
    const parts = raw.split('/').filter(Boolean);
    const gMatch = (parts[0] || '').match(/^k(\d+)$/i);
    state.gradeLevel = gMatch ? parseInt(gMatch[1], 10) : null;
    state.branchCode = parts[1] ? decodeURIComponent(parts[1]).toUpperCase() : null;
    state.phase = (parts[2] === 'prelim' || parts[2] === 'final') ? parts[2] : null;
  }

  function writeHash() {
    let h = '';
    if (state.gradeLevel) {
      h = `#k${state.gradeLevel}`;
      if (state.branchCode) {
        h += `/${encodeURIComponent(state.branchCode)}`;
        if (state.phase) {
          h += `/${state.phase}`;
        }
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
      els.pollHint.textContent = 'Auto-refresh dijeda (tab tidak aktif)';
    } else if (mode === 'error') {
      els.liveBadge.classList.add('is-error');
      els.liveLabel.textContent = 'RETRY';
      els.pollHint.textContent = 'Menghubungkan ulang otomatis...';
    } else {
      els.liveLabel.textContent = 'LIVE';
      els.pollHint.textContent = `Auto-refresh tiap ${getPollSeconds()} detik`;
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
    // Jitter acak 0-3 detik agar 200 HP tidak menembak di detik yang persis sama.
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
      els.eventTitle.textContent = data.event_title || 'Projhis Grand Olympic 2026';
      els.updatedText.textContent = data.updated_label
        ? `Update terakhir: ${data.updated_label}`
        : 'Menunggu update pertama dari panitia';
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
    state.phase = nextPhase;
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
      if (!state.phase) {
        parts.push(`<span class="crumb-chip is-current">${esc(branch.name)}</span>`);
      } else {
        parts.push(`<button type="button" class="crumb-chip" data-nav="branch">${esc(branch.name)}</button>`);
        parts.push(`<span class="crumb-sep">/</span>`);
        parts.push(`<span class="crumb-chip is-current">${state.phase === 'final' ? 'Final' : 'Penyisihan'}</span>`);
      }
    }

    els.crumbs.innerHTML = parts.join('');
    els.crumbs.style.display = 'flex';

    els.crumbs.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-nav');
        if (target === 'home') navigate(null, null, null);
        else if (target === 'grade') navigate(grade.level, null, null);
        else if (target === 'branch') navigate(grade.level, branch.code, null);
      });
    });
  }

  function renderGradePicker() {
    const grades = (payload && Array.isArray(payload.grades)) ? payload.grades : [];
    if (grades.length === 0) {
      els.root.innerHTML = `
        <div class="state-card">
          <h2 class="state-title">Coming Soon</h2>
          <p class="state-sub">Papan skor resmi belum dibuka. Pantau terus halaman ini ya!</p>
        </div>
      `;
      return;
    }

    const cardsHtml = grades.map((g) => {
      const isOn = Boolean(g.active);
      const count = Array.isArray(g.branches) ? g.branches.length : 0;
      const tone = `tone-${Number(g.level)}`;
      return `
        <button type="button"
                class="grade-card ${tone} ${isOn ? 'is-active' : 'is-coming-soon'}"
                ${isOn ? `data-grade="${esc(g.level)}"` : 'disabled aria-disabled="true"'}>
          <div class="grade-num">${esc(g.level)}</div>
          <h2 class="grade-title">${esc(g.name)}</h2>
          <span class="pill-badge ${isOn ? 'pill-active' : 'pill-soon'}">
            ${isOn ? '&#9679; Live Skor' : 'Coming Soon'}
          </span>
          <div class="grade-meta">${isOn ? `${count} cabang lomba tersedia` : 'Belum dibuka panitia'}</div>
        </button>
      `;
    }).join('');

    els.root.innerHTML = `
      <section class="section-intro">
        <div>
          <h2 class="section-title">Pilih Jenjang Kelas</h2>
          <p class="section-sub">Ketuk kelas yang sedang aktif untuk melihat perolehan skor setiap cabang.</p>
        </div>
      </section>
      <section class="grade-grid">${cardsHtml}</section>
    `;

    els.root.querySelectorAll('[data-grade]').forEach((btn) => {
      btn.addEventListener('click', () => {
        navigate(parseInt(btn.getAttribute('data-grade'), 10), null, null);
      });
    });
  }

  function renderBranchPicker(grade) {
    const branches = Array.isArray(grade.branches) ? grade.branches : [];
    if (branches.length === 0) {
      els.root.innerHTML = `
        <div class="state-card">
          <h2 class="state-title">Belum Ada Cabang Aktif</h2>
          <p class="state-sub">Data cabang untuk ${esc(grade.name)} sedang disiapkan panitia.</p>
        </div>
      `;
      return;
    }

    const cardsHtml = branches.map((b) => {
      const cat = categoryMeta(b.category);
      const hasFinal = b.final && b.final.active;
      return `
        <button type="button" class="branch-card cat-${esc(b.category)}" data-branch="${esc(b.code)}">
          <div class="branch-card-top">
            <span class="branch-code">${esc(b.code)}</span>
            <span class="pill-badge ${cat.cls}">${esc(cat.label)}</span>
          </div>
          <h3 class="branch-name">${esc(b.name)}</h3>
          <div class="branch-card-foot">
            <span>${hasFinal ? 'Penyisihan &amp; Final Live' : 'Penyisihan Live · Final Soon'}</span>
            <span aria-hidden="true">&rarr;</span>
          </div>
        </button>
      `;
    }).join('');

    els.root.innerHTML = `
      <section class="section-intro">
        <div>
          <h2 class="section-title">${esc(grade.name)} — Pilih Cabang Lomba</h2>
          <p class="section-sub">Pilih cabang untuk melihat klasemen Babak Penyisihan dan Final.</p>
        </div>
      </section>
      <section class="branch-grid">${cardsHtml}</section>
    `;

    els.root.querySelectorAll('[data-branch]').forEach((btn) => {
      btn.addEventListener('click', () => {
        navigate(grade.level, btn.getAttribute('data-branch'), null);
      });
    });
  }

  function renderPhasePicker(grade, branch) {
    const finalActive = Boolean(branch.final && branch.final.active);
    const prelimCount = (branch.prelim && Array.isArray(branch.prelim.rows)) ? branch.prelim.rows.length : 0;
    const finalCount = (branch.final && Array.isArray(branch.final.rows)) ? branch.final.rows.length : 0;

    els.root.innerHTML = `
      <section class="section-intro">
        <div>
          <h2 class="section-title">${esc(branch.name)}</h2>
          <p class="section-sub">${esc(grade.name)} · Pilih babak yang ingin dilihat.</p>
        </div>
      </section>
      <section class="phase-grid">
        <button type="button" class="phase-card is-prelim" data-phase="prelim">
          <div class="phase-icon">R1-4</div>
          <h3 class="phase-title">Babak Penyisihan</h3>
          <span class="pill-badge pill-active">&#9679; Live Skor</span>
          <p class="phase-desc">Round 1–4, pelanggaran, skor total, peringkat &amp; status lanjut final (${prelimCount} kelas).</p>
        </button>

        <button type="button"
                class="phase-card ${finalActive ? 'is-final' : 'is-coming-soon'}"
                ${finalActive ? 'data-phase="final"' : 'disabled aria-disabled="true"'}>
          <div class="phase-icon">&#9733;</div>
          <h3 class="phase-title">Babak Final</h3>
          <span class="pill-badge ${finalActive ? 'pill-active' : 'pill-soon'}">
            ${finalActive ? '&#9679; Live Skor' : 'Coming Soon'}
          </span>
          <p class="phase-desc">
            ${finalActive
              ? `True-False, PGO Square, Quick Round &amp; Betting Rounds (${finalCount} finalis).`
              : 'Finalis belum diumumkan. Masih dalam babak penyisihan.'}
          </p>
        </button>
      </section>
    `;

    els.root.querySelectorAll('[data-phase]').forEach((btn) => {
      btn.addEventListener('click', () => {
        navigate(grade.level, branch.code, btn.getAttribute('data-phase'));
      });
    });
  }

  function renderPhaseTabs(grade, branch, activePhase) {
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

  function renderPrelimScores(grade, branch) {
    const prelim = branch.prelim || { has_locked_finalists: false, rows: [] };
    const rows = Array.isArray(prelim.rows) ? prelim.rows : [];
    const cat = categoryMeta(branch.category);

    let listHtml = '';
    if (rows.length === 0) {
      listHtml = `
        <div class="state-card">
          <h3 class="state-title">Belum Ada Nilai Penyisihan</h3>
          <p class="state-sub">Perolehan skor akan tampil otomatis begitu pertandingan dimulai.</p>
        </div>
      `;
    } else {
      listHtml = `<section class="score-list">${rows.map((r) => {
        const rank = Number(r.rank) || 0;
        const rankClass = rank >= 1 && rank <= 3 ? `is-rank-${rank}` : '';
        const isFinalist = r.status === 'finalist';
        const rounds = Array.isArray(r.rounds) ? r.rounds : [0, 0, 0, 0];
        const violCount = Number(r.violation_count) || 0;
        const violPen = Number(r.violation_penalty) || 0;
        const violText = violCount > 0 ? `-${violPen}` : '0';
        const violLabel = violCount > 0 ? `Pelanggaran (${violCount}×)` : 'Pelanggaran';

        return `
          <article class="score-card ${rankClass} ${isFinalist ? 'is-finalist' : ''}">
            <div class="score-card-head">
              <div class="score-identity">
                <div class="rank-badge">#${esc(rank)}</div>
                <div class="class-meta">
                  <h3 class="class-name">${esc(r.class_name)}</h3>
                  <div class="class-status-row">
                    ${isFinalist
                      ? '<span class="pill-badge pill-finalist">Lanjut Final</span>'
                      : '<span class="pill-badge pill-dash">-</span>'}
                  </div>
                </div>
              </div>
              <div class="total-box">
                <div class="total-label">Skor</div>
                <div class="total-val">${esc(r.total)}</div>
              </div>
            </div>

            <div class="stats-grid cols-5">
              <div class="stat-tile tone-sky">
                <span class="stat-k">Round 1</span>
                <span class="stat-v">${esc(rounds[0] ?? 0)}</span>
              </div>
              <div class="stat-tile tone-sky">
                <span class="stat-k">Round 2</span>
                <span class="stat-v">${esc(rounds[1] ?? 0)}</span>
              </div>
              <div class="stat-tile tone-lav">
                <span class="stat-k">Round 3</span>
                <span class="stat-v">${esc(rounds[2] ?? 0)}</span>
              </div>
              <div class="stat-tile tone-lav">
                <span class="stat-k">Round 4</span>
                <span class="stat-v">${esc(rounds[3] ?? 0)}</span>
              </div>
              <div class="stat-tile ${violCount > 0 ? 'tone-danger' : ''}">
                <span class="stat-k">${esc(violLabel)}</span>
                <span class="stat-v">${esc(violText)}</span>
              </div>
            </div>
          </article>
        `;
      }).join('')}</section>`;
    }

    els.root.innerHTML = `
      <section class="section-intro">
        <div>
          <h2 class="section-title">${esc(branch.name)} — Penyisihan</h2>
          <p class="section-sub">${esc(grade.name)} · ${esc(cat.label)} · ${prelim.has_locked_finalists ? 'Finalis sudah ditetapkan' : 'Status lanjut final diumumkan setelah penyisihan selesai'}</p>
        </div>
        ${renderPhaseTabs(grade, branch, 'prelim')}
      </section>
      ${listHtml}
    `;
    bindPhaseTabs(grade, branch);
  }

  function renderFinalScores(grade, branch) {
    const fin = branch.final || { active: false, has_betting_p2: false, betting_p3_label: 'Betting Round 3', rows: [] };
    if (!fin.active) {
      els.root.innerHTML = `
        <section class="section-intro">
          <div>
            <h2 class="section-title">${esc(branch.name)} — Final</h2>
            <p class="section-sub">${esc(grade.name)}</p>
          </div>
          ${renderPhaseTabs(grade, branch, 'final')}
        </section>
        <div class="state-card">
          <span class="pill-badge pill-soon">Coming Soon</span>
          <h3 class="state-title">Babak Final Belum Dibuka</h3>
          <p class="state-sub">Klasemen Final akan muncul otomatis setelah 6 finalis ditetapkan oleh panitia.</p>
        </div>
      `;
      bindPhaseTabs(grade, branch);
      return;
    }

    const rows = Array.isArray(fin.rows) ? fin.rows : [];
    const hasP2 = Boolean(fin.has_betting_p2);
    const p3Label = fin.betting_p3_label || (hasP2 ? 'Betting Round 3' : 'Betting Round 2');

    const listHtml = rows.length === 0
      ? `
        <div class="state-card">
          <h3 class="state-title">Menunggu Skor Final</h3>
          <p class="state-sub">Belum ada nilai yang masuk di babak final.</p>
        </div>
      `
      : `<section class="score-list">${rows.map((r) => {
          const rank = Number(r.rank) || 0;
          const rankClass = rank >= 1 && rank <= 3 ? `is-rank-${rank}` : '';
          const violCount = Number(r.violation_count) || 0;
          const violPen = Number(r.violation_penalty) || 0;
          const violTile = violCount > 0
            ? `<div class="stat-tile tone-danger"><span class="stat-k">Pelanggaran (${violCount}×)</span><span class="stat-v">-${esc(violPen)}</span></div>`
            : `<div class="stat-tile"><span class="stat-k">Pelanggaran</span><span class="stat-v">0</span></div>`;

          return `
            <article class="score-card ${rankClass}">
              <div class="score-card-head">
                <div class="score-identity">
                  <div class="rank-badge">#${esc(rank)}</div>
                  <div class="class-meta">
                    <h3 class="class-name">${esc(r.class_name)}</h3>
                    <div class="class-status-row">
                      ${rank === 1 && Number(r.total) !== 0 ? '<span class="pill-badge pill-soon">Peringkat 1</span>' : ''}
                    </div>
                  </div>
                </div>
                <div class="total-box">
                  <div class="total-label">Total</div>
                  <div class="total-val">${esc(r.total)}</div>
                </div>
              </div>

              <div class="stats-grid cols-3">
                <div class="stat-tile tone-sky">
                  <span class="stat-k">True-False</span>
                  <span class="stat-v">${esc(r.tf)}</span>
                </div>
                <div class="stat-tile tone-lav">
                  <span class="stat-k">PGO Square</span>
                  <span class="stat-v">${esc(r.pgosquare)}</span>
                </div>
                <div class="stat-tile tone-mint">
                  <span class="stat-k">Quick Round</span>
                  <span class="stat-v">${esc(r.quick)}</span>
                </div>
              </div>

              <div class="stats-grid ${hasP2 ? 'cols-4' : 'cols-3'}">
                <div class="stat-tile tone-lemon">
                  <span class="stat-k">Betting Round 1</span>
                  <span class="stat-v">${esc(r.betting_p1)}</span>
                </div>
                ${hasP2 ? `
                  <div class="stat-tile tone-peach">
                    <span class="stat-k">Betting Round 2</span>
                    <span class="stat-v">${esc(r.betting_p2 ?? 0)}</span>
                  </div>
                ` : ''}
                <div class="stat-tile tone-lemon">
                  <span class="stat-k">${esc(p3Label)}</span>
                  <span class="stat-v">${esc(r.betting_p3)}</span>
                </div>
                ${violTile}
              </div>
            </article>
          `;
        }).join('')}</section>`;

    els.root.innerHTML = `
      <section class="section-intro">
        <div>
          <h2 class="section-title">${esc(branch.name)} — Final</h2>
          <p class="section-sub">${esc(grade.name)} · Diurutkan sesuai peringkat resmi</p>
        </div>
        ${renderPhaseTabs(grade, branch, 'final')}
      </section>
      ${listHtml}
    `;
    bindPhaseTabs(grade, branch);
  }

  function render() {
    if (!payload) return;

    const grade = state.gradeLevel ? findGrade(state.gradeLevel) : null;
    if (!grade || !grade.active) {
      if (state.gradeLevel !== null) {
        state.gradeLevel = null;
        state.branchCode = null;
        state.phase = null;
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
        state.phase = null;
        writeHash();
      }
      renderCrumbs(grade, null);
      renderBranchPicker(grade);
      return;
    }

    renderCrumbs(grade, branch);
    if (!state.phase) {
      renderPhasePicker(grade, branch);
    } else if (state.phase === 'final') {
      renderFinalScores(grade, branch);
    } else {
      renderPrelimScores(grade, branch);
    }
  }

  // Event listeners
  els.btnHome.addEventListener('click', () => navigate(null, null, null));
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
