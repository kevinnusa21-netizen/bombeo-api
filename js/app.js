const ENACAL_ROWS_KEY = 'enacal_table_rows_v1';
const USE_24H_TIME = true;

function pad(n) { return n < 10 ? '0' + n : n; }
function escapeHtml(s) { return String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])); }
function formatSeconds(t) { return `${pad(Math.floor(t / 3600))}:${pad(Math.floor((t % 3600) / 60))}:${pad(t % 60)}`; }
function formatDateDMY(d) { return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`; }
function getFormatted12HourTime(d) { return `${d.getHours() % 12 || 12}:${pad(d.getMinutes())} ${d.getHours() < 12 ? 'AM' : 'PM'}`; }
function getFormatted24HourTime(d) { return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
function formatClockTime(d) { return USE_24H_TIME ? getFormatted24HourTime(d) : getFormatted12HourTime(d); }
function getWellInfo() { return { wellName: document.getElementById('wellNameInput')?.value.trim() || '', location: document.getElementById('locationInput')?.value.trim() || '' }; }
function getStartDateTimeLabel() {
    if (!state.startTime) return 'No iniciada';
    return `${formatDateDMY(state.startTime)} ${formatClockTime(state.startTime)}`;
}

function getEnacalMetaSnapshot() {
    const ids = [
        'metaPozoDe', 'metaFecha', 'metaLocalidad', 'metaMunicipio', 'metaNombre',
        'metaPerforadoPor', 'metaProfundidad', 'metaDescripcion', 'metaTipoPerf',
        'metaRejilla', 'metaUnidad', 'metaEtapas', 'metaColumna', 'metaDescarga',
        'metaAlturaPiez', 'metaNivelEst', 'metaCaudal', 'metaHoraInicio',
        'metaHoraFin', 'metaDuracion', 'metaGenerador', 'metaMotor', 'metaTotalHoras'
    ];
    const out = {};
    ids.forEach((id) => {
        out[id] = document.getElementById(id)?.value?.trim() || '';
    });
    return out;
}

function applyEnacalMetaSnapshot(meta = {}) {
    Object.entries(meta).forEach(([id, val]) => {
        const el = document.getElementById(id);
        if (el) el.value = val || '';
    });
}

function captureEnacalTableRows() {
    const rows = [];
    document.querySelectorAll('#minuteTableBody tr').forEach((tr) => {
        const tds = Array.from(tr.children);
        if (tds.length !== 12) return;
        rows.push({
            minutes: Number(tr.dataset.minutes),
            cells: tds.map((td) => td.textContent)
        });
    });
    return rows;
}

function restoreEnacalTableRows(fallbackRows = null) {
    try {
        let rows = JSON.parse(localStorage.getItem(ENACAL_ROWS_KEY) || 'null');
        if ((!Array.isArray(rows) || !rows.length) && Array.isArray(fallbackRows)) {
            rows = fallbackRows;
        }
        if (!Array.isArray(rows) || !rows.length) return false;
        const byMin = new Map(rows.map((r) => [Number(r.minutes), r.cells]));
        const trs = document.querySelectorAll('#minuteTableBody tr');
        if (!trs.length) return false;

        trs.forEach((tr) => {
            const mins = Number(tr.dataset.minutes);
            const savedCells = byMin.get(mins);
            if (!savedCells || savedCells.length !== 12) return;
            const tds = Array.from(tr.children);
            tds.forEach((td, idx) => {
                if (idx === 2 || idx === 7) return;
                if (savedCells[idx] !== undefined && savedCells[idx] !== '') {
                    td.textContent = savedCells[idx];
                }
            });
        });
        return true;
    } catch (_) {
        return false;
    }
}

function persistActiveSession() {
    const { wellName, location } = getWellInfo();
    const tableRows = captureEnacalTableRows();
    const payload = {
        wellName, location, seconds: state.seconds, accelerated: state.accelerated,
        isRunningFlag: state.isRunningFlag, autoSavedOnFinish: state.autoSavedOnFinish,
        startTimeIso: state.startTime ? state.startTime.toISOString() : null,
        startTimestamp: state.startTimestamp,
        alertedMilestones: Array.from(state.alertedMilestones),
        milestoneReadings: state.milestoneReadings,
        meta: getEnacalMetaSnapshot(),
        tableRows,
        updatedAt: Date.now()
    };
    localStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(payload));
    try {
        if (tableRows.length) localStorage.setItem(ENACAL_ROWS_KEY, JSON.stringify(tableRows));
    } catch (_) {}
    if (wellName || location || state.startTime || state.seconds > 0) {
        queueNeonRequest('PUT', '/sessions', { device_key: getDeviceKey(), payload_json: payload });
    }
}

function restoreActiveSession() {
    const raw = JSON.parse(localStorage.getItem(ACTIVE_SESSION_KEY) || 'null');
    if (!raw) return false;
    if (raw.meta) applyEnacalMetaSnapshot(raw.meta);
    const wellInput = document.getElementById('wellNameInput');
    const locInput = document.getElementById('locationInput');
    if (wellInput) wellInput.value = raw.wellName || document.getElementById('metaNombre')?.value || '';
    if (locInput) locInput.value = raw.location || document.getElementById('metaMunicipio')?.value || '';
    state.accelerated = Boolean(raw.accelerated);
    state.autoSavedOnFinish = Boolean(raw.autoSavedOnFinish);
    state.milestoneReadings = raw.milestoneReadings || {};
    state.startTime = raw.startTimeIso ? new Date(raw.startTimeIso) : null;
    state.seconds = Number(raw.seconds) || 0;
    state.isRunningFlag = Boolean(raw.isRunningFlag);
    state.startTimestamp = raw.startTimestamp ? Number(raw.startTimestamp) : null;
    state.alertedMilestones = new Set(raw.alertedMilestones || []);
    buildTable(state.startTime);
    restoreEnacalTableRows(raw.tableRows);
    const startEl = document.getElementById('cronometerStartTime');
    if (state.startTime && startEl) startEl.textContent = `Iniciado a las ${formatClockTime(state.startTime)}`;
    if (state.isRunningFlag && state.startTimestamp) {
        syncElapsedFromRealClock(false);
        state.timer = setInterval(() => syncElapsedFromRealClock(true), state.accelerated ? 50 : 500);
        requestScreenWakeLock();
    } else {
        updateTimerDisplay(); updateTableHighlights(); setStatus(false, state.seconds > 0 ? 'Recuperada' : 'En espera');
    }
    return true;
}

function validateRequiredFields() {
    const wellInput = document.getElementById('wellNameInput');
    const locInput = document.getElementById('locationInput');
    const wellName = (wellInput?.value || document.getElementById('metaNombre')?.value || '').trim();
    const location = (locInput?.value || document.getElementById('metaMunicipio')?.value || '').trim();
    wellInput?.classList.toggle('field-error', !wellName);
    locInput?.classList.toggle('field-error', !location);
    if (!wellName || !location) {
        alert('Debe escribir Nombre del pozo y Ciudad o departamento (o usa "Nueva prueba de bombeo").');
        return false;
    }
    return true;
}

function startTimer() {
    if (!validateRequiredFields() || state.isRunningFlag) return;
    unlockAudioAndPermissions();
    if (!state.startTime) {
        state.startTime = new Date(); state.startTime.setSeconds(0, 0);
        state.milestoneReadings = {}; state.alertedMilestones.clear(); state.autoSavedOnFinish = false;
        const fechaEl = document.getElementById('metaFecha');
        if (fechaEl && !fechaEl.value.trim()) fechaEl.value = formatDateDMY(state.startTime);
        const horaInicioEl = document.getElementById('metaHoraInicio');
        if (horaInicioEl && !horaInicioEl.value.trim()) horaInicioEl.value = formatClockTime(state.startTime);
        buildTable(state.startTime);
        const startEl = document.getElementById('cronometerStartTime');
        if (startEl) startEl.textContent = `Iniciado a las ${formatClockTime(state.startTime)}`;
    }
    const factor = state.accelerated ? 100 : 1;
    state.startTimestamp = Date.now() - (state.seconds * 1000) / factor;
    state.isRunningFlag = true;
    persistActiveSession(); requestScreenWakeLock(); setStatus(true); syncBotState();
    state.timer = setInterval(() => syncElapsedFromRealClock(true), state.accelerated ? 50 : 500);
}

function pauseTimer() {
    if (state.timer) {
        clearInterval(state.timer);
        state.timer = null;
    }
    state.isRunningFlag = false;
    state.startTimestamp = null;
    releaseScreenWakeLock();
}

function finalizeAndAutoSaveTest(statusLabel, isAutoFinish) {
    const now = new Date();
    const horaFinEl = document.getElementById('metaHoraFin');
    if (horaFinEl && !horaFinEl.value.trim()) horaFinEl.value = getFormatted24HourTime(now);

    const durEl = document.getElementById('metaDuracion');
    if (durEl && !durEl.value.trim()) durEl.value = (state.seconds / 3600).toFixed(2);

    setStatus(false, statusLabel);
    updateTimerDisplay();
    updateTableHighlights();
    syncBotState();
    persistActiveSession();
    saveCurrentTest(true);

    const info = document.getElementById('infoMessage');
    if (info) {
        info.textContent = `✅ Prueba guardada automáticamente (${statusLabel}).`;
    }
    if (isAutoFinish) {
        state.autoSavedOnFinish = true;
    }
}

function stopPumpTest() {
    pauseTimer();
    if (typeof stopAlert === 'function') stopAlert();
    finalizeAndAutoSaveTest('Detenida (Stop)', false);
}

function syncElapsedFromRealClock(canTriggerAlert = true) {
    if (!state.isRunningFlag || !state.startTimestamp) return;
    const factor = state.accelerated ? 100 : 1;
    state.seconds = Math.min(MAX_SECONDS, Math.max(0, Math.floor(((Date.now() - state.startTimestamp) / 1000) * factor)));
    let latest = null;
    for (const m of MILESTONES) {
        if (state.seconds >= m * 60 && !state.alertedMilestones.has(m)) {
            state.alertedMilestones.add(m);
            latest = m;
        }
    }
    if (state.seconds >= MAX_SECONDS) {
        pauseTimer();
        if (!state.autoSavedOnFinish) {
            finalizeAndAutoSaveTest('Ciclo finalizado y guardado', true);
        }
    }
    updateTimerDisplay(); updateTableHighlights(); updateNextMilestoneLabel(); updateQuickLogLabel(); syncBotState(); persistActiveSession();
    if (canTriggerAlert && latest !== null) triggerCriticalAlert(latest, false);
}

function saveCurrentTest(silentAuto = false) {
    const { wellName, location } = getWellInfo();
    const now = new Date();
    const title = wellName || `Pozo ${formatDateDMY(now)} ${formatClockTime(now)}`;
    const readings = Object.entries(state.milestoneReadings).map(([k, v]) => ({ minute_mark: Number(k), reading_text: String(v) }));
    const meta = getEnacalMetaSnapshot();
    const tableRows = captureEnacalTableRows();
    const record = {
        id: Date.now(), wellName: title, location, autoFinished: Boolean(silentAuto),
        savedAt: now.toISOString(), startTimeIso: state.startTime ? state.startTime.toISOString() : null,
        seconds: state.seconds, milestoneReadings: { ...state.milestoneReadings }, meta, tableRows, rows: getCurrentRowsData()
    };
    setSavedTests([record, ...getSavedTests()]);
    updateSavedCountLabel();
    renderSavedTests();
    queueNeonRequest('POST', '/tests', {
        well_name: title, location: location || 'No especificado',
        started_at: state.startTime ? state.startTime.toISOString() : null,
        elapsed_seconds: state.seconds, auto_finished: Boolean(silentAuto), readings, meta, tableRows
    });
    if (!silentAuto) alert(`"${title}" guardada.`);
}

function getCurrentRowsData() {
    const base = state.startTime || new Date();
    return SEQUENCE.map((mins) => {
        const dt = new Date(base.getTime() + mins * 60000);
        return {
            fecha: state.startTime ? formatDateDMY(dt) : '--/--/----',
            hora: state.startTime ? formatClockTime(dt) : '--:--',
            minutos: mins, tipo: MILESTONES.includes(mins) ? 'Control clave' : 'Lectura',
            lectura: state.milestoneReadings[mins] || '', completado: Boolean(state.startTime && state.seconds >= mins * 60)
        };
    });
}

function buildTable(baseTime) {
    const tbody = document.getElementById('minuteTableBody');
    if (!tbody || tbody.dataset.enacalManaged === '1') return;
    tbody.innerHTML = SEQUENCE.map((mins) => {
        const dt = baseTime ? new Date(baseTime.getTime() + mins * 60000) : null;
        const fecha = dt ? formatDateDMY(dt) : '--/--/----';
        const hora = dt ? formatClockTime(dt) : '--:--';
        const badge = MILESTONES.includes(mins) ? '<span class="badge-hito">🔔 Control clave</span>' : '<span class="badge-hito">Lectura</span>';
        const note = state.milestoneReadings[mins] ? `<span class="reading-note">✓ ${escapeHtml(state.milestoneReadings[mins])}</span>` : '';
        return `<tr data-minutes="${mins}"><td>${fecha}</td><td>${hora}</td><td>${mins} min</td><td>${badge}${note}</td></tr>`;
    }).join('');
}

function updateTableHighlights() {
    document.querySelectorAll('#minuteTableBody tr').forEach((row) => {
        const mins = Number(row.dataset.minutes);
        row.classList.toggle('gray-cell', Boolean(state.startTime && MILESTONES.includes(mins) && state.seconds >= mins * 60));
    });
}

function updateTimerDisplay() {
    const timerEl = document.getElementById('timer');
    if (timerEl) timerEl.textContent = formatSeconds(state.seconds);
    const pct = Math.min(100, (state.seconds / MAX_SECONDS) * 100);
    const fill = document.getElementById('progressFill');
    const pctEl = document.getElementById('progressPercent');
    if (fill) fill.style.width = `${pct.toFixed(2)}%`;
    if (pctEl) pctEl.textContent = `${Math.floor(pct)}%`;
}

function updateNextMilestoneLabel() {
    const next = MILESTONES.find((m) => state.seconds < m * 60);
    const pill = document.getElementById('nextMilestonePill');
    if (!pill) return;
    pill.textContent = !next
        ? 'Claves completados ✓'
        : (state.startTime ? `Próximo: ${next} min (${formatClockTime(new Date(state.startTime.getTime() + next * 60000))})` : `Próximo clave: ${next} min`);
}

function updateQuickLogLabel() {
    const target = state.activeAlertMilestone || MILESTONES.find((m) => state.seconds >= m * 60 && !state.milestoneReadings[m]) || MILESTONES.find((m) => state.seconds < m * 60) || 600;
    const lbl = document.getElementById('quickLogLabel');
    if (lbl) lbl.textContent = `✏️ Lectura rápida · Control ${target} min`;
}

function saveQuickMilestoneReading(fromBanner = false) {
    const target = state.activeAlertMilestone || MILESTONES.find((m) => state.seconds >= m * 60 && !state.milestoneReadings[m]) || MILESTONES.find((m) => state.seconds < m * 60) || 600;
    const el = document.getElementById(fromBanner ? 'bannerReadingInput' : 'quickReadingInput');
    if (!el) return;
    state.milestoneReadings[target] = (el.value || '').trim() || 'Listo';
    el.value = '';
    if (fromBanner && typeof stopAlert === 'function') stopAlert();
    buildTable(state.startTime); updateTableHighlights(); updateQuickLogLabel(); persistActiveSession();
}

function saveBannerReading() { saveQuickMilestoneReading(true); }
function setStatus(run, txt) {
    document.getElementById('statusBadge')?.classList.toggle('running', run);
    const st = document.getElementById('statusText');
    if (st) st.textContent = txt || (run ? 'En ejecución' : 'En espera');
}
function onMetaInputChange() {
    const active = document.getElementById('activeTestLabel');
    if (active) active.textContent = [getWellInfo().wellName, getWellInfo().location].filter(Boolean).join(' · ') || 'Secuencia hasta 1,440 min (24 horas)';
    persistActiveSession();
}
function toggleTechDrawer() {
    const o = document.getElementById('techBody')?.classList.toggle('open');
    const arr = document.getElementById('techToggleArrow');
    if (arr) arr.textContent = o ? '▴' : '▾';
}
function toggleDrawer(force) {
    const p = document.getElementById('drawerPanel'), b = document.getElementById('drawerBackdrop');
    if (!p || !b) return;
    const open = typeof force === 'boolean' ? force : !p.classList.contains('open');
    p.classList.toggle('open', open); b.classList.toggle('open', open);
    if (open) { renderSavedTests(); syncSavedTestsFromCloud().then(renderSavedTests); }
}
function toggleDarkMode() {
    const l = document.body.classList.toggle('light-mode');
    const btn = document.getElementById('toggleModeBtn');
    if (btn) btn.textContent = l ? '🌙' : '☀️';
}
function scrollToNextMilestone() {
    const m = MILESTONES.find((x) => state.seconds < x * 60);
    if (m) document.querySelector(`#minuteTableBody tr[data-minutes="${m}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
}
function accelerateTime() {
    state.accelerated = !state.accelerated;
    document.getElementById('accelerateBtn')?.classList.toggle('active', state.accelerated);
    if (state.isRunningFlag) {
        state.startTimestamp = Date.now() - (state.seconds * 1000) / (state.accelerated ? 100 : 1);
        clearInterval(state.timer);
        state.timer = setInterval(() => syncElapsedFromRealClock(true), state.accelerated ? 50 : 500);
    }
    persistActiveSession();
}
function handleResetClick() {
    if (!state.resetArmed && (state.startTime || state.seconds > 0)) {
        state.resetArmed = true;
        const btn = document.getElementById('resetBtn');
        if (btn) btn.textContent = '⚠️ Confirmar Reiniciar';
        setTimeout(() => {
            state.resetArmed = false;
            if (btn) btn.textContent = '↺ Reiniciar';
        }, 4000);
        return;
    }
    resetTimer();
}
function resetTimer(skipRebuild = false) {
    pauseTimer();
    if (typeof stopAlert === 'function') stopAlert();
    Object.assign(state, {
        timer: null, isRunningFlag: false, startTimestamp: null,
        autoSavedOnFinish: false, milestoneReadings: {}, seconds: 0,
        accelerated: false, startTime: null, resetArmed: false
    });
    state.alertedMilestones.clear();
    localStorage.removeItem(ACTIVE_SESSION_KEY);
    try { localStorage.removeItem(ENACAL_ROWS_KEY); } catch (_) {}
    if (!skipRebuild) buildTable(null);
    updateTimerDisplay();
    setStatus(false);
    syncBotState();
}
function updateSavedCountLabel() {
    const c = getSavedTests().length;
    const lbl = document.getElementById('topbarSavedCount');
    if (lbl) lbl.textContent = `${c} ${c === 1 ? 'prueba guardada' : 'pruebas guardadas'} aquí`;
}
function deleteSavedTest(id) {
    setSavedTests(getSavedTests().filter((t) => String(t.id) !== String(id)));
    updateSavedCountLabel();
    renderSavedTests();
}
function loadSavedTest(id) {
    const f = getSavedTests().find((t) => String(t.id) === String(id));
    if (!f) return;
    resetTimer();
    state.seconds = f.elapsedSeconds ?? f.seconds ?? 0;
    state.startTime = (f.startedAt || f.startTimeIso) ? new Date(f.startedAt || f.startTimeIso) : null;
    state.milestoneReadings = { ...(f.milestoneReadings || {}) };
    if (f.meta) applyEnacalMetaSnapshot(f.meta);
    const wellInput = document.getElementById('wellNameInput');
    const locInput = document.getElementById('locationInput');
    if (wellInput) wellInput.value = f.wellName || '';
    if (locInput) locInput.value = f.location || '';
    buildTable(state.startTime);
    restoreEnacalTableRows(f.tableRows);
    updateTableHighlights(); updateTimerDisplay(); setStatus(false, 'Cargada'); toggleDrawer(false);
    persistActiveSession();
}
function renderSavedTests() {
    const tests = getSavedTests();
    const list = document.getElementById('savedTestsList');
    if (!list) return;
    list.innerHTML = tests.length
        ? tests.map((t) => `<div class="saved-item"><div class="saved-item-title">${escapeHtml(t.wellName)}</div><div class="saved-item-meta">${formatSeconds(t.elapsedSeconds ?? t.seconds ?? 0)}</div><div class="saved-item-actions"><button class="mini-btn load" onclick="loadSavedTest('${escapeHtml(String(t.id))}')">Abrir tabla</button><button class="mini-btn del" onclick="deleteSavedTest('${escapeHtml(String(t.id))}')">Borrar</button></div></div>`).join('')
        : '<p class="table-subtitle">Aún no has guardado pruebas.</p>';
}

const apiInput = document.getElementById('apiBaseInput');
if (apiInput) apiInput.value = getApiBase();
if (!restoreActiveSession()) buildTable(null);
updateSavedCountLabel(); updateNextMilestoneLabel(); updateQuickLogLabel(); syncBotState(); moveBotToSafeSpot(); startBotRoaming(); flushSyncQueue();
syncSavedTestsFromCloud().then(() => { updateSavedCountLabel(); renderSavedTests(); });

document.addEventListener('input', (e) => {
    if (e.target.closest('#minuteTableBody') || e.target.closest('.enacal-meta-grid')) {
        persistActiveSession();
    }
}, true);
document.addEventListener('blur', (e) => {
    if (e.target.closest('#minuteTableBody') || e.target.closest('.enacal-meta-grid')) {
        persistActiveSession();
    }
}, true);
window.addEventListener('beforeunload', () => {
    persistActiveSession();
});
document.addEventListener('visibilitychange', () => {
    if (document.hidden) { persistActiveSession(); releaseScreenWakeLock(); }
    else if (state.isRunningFlag) { requestScreenWakeLock(); syncElapsedFromRealClock(true); flushSyncQueue(); }
});
window.addEventListener('resize', moveBotToSafeSpot);