function pad(n) { return n < 10 ? '0' + n : n; }
function escapeHtml(s) { return s.replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m])); }
function formatSeconds(t) { return `${pad(Math.floor(t / 3600))}:${pad(Math.floor((t % 3600) / 60))}:${pad(t % 60)}`; }
function getFormatted12HourTime(d) { return `${d.getHours() % 12 || 12}:${pad(d.getMinutes())} ${d.getHours() < 12 ? 'AM' : 'PM'}`; }
function getWellInfo() { return { wellName: document.getElementById('wellNameInput').value.trim(), location: document.getElementById('locationInput').value.trim() }; }
function getStartDateTimeLabel() {
    if (!state.startTime) return 'No iniciada';
    return `${state.startTime.toLocaleDateString('es-NI', { day: '2-digit', month: '2-digit', year: 'numeric' })} ${getFormatted12HourTime(state.startTime)}`;
}

function persistActiveSession() {
    const { wellName, location } = getWellInfo();
    const payload = {
        wellName, location, seconds: state.seconds, accelerated: state.accelerated,
        isRunningFlag: state.isRunningFlag, autoSavedOnFinish: state.autoSavedOnFinish,
        startTimeIso: state.startTime ? state.startTime.toISOString() : null,
        startTimestamp: state.startTimestamp,
        alertedMilestones: Array.from(state.alertedMilestones),
        milestoneReadings: state.milestoneReadings, updatedAt: Date.now()
    };
    localStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(payload));
    if (wellName || location || state.startTime || state.seconds > 0) {
        queueNeonRequest('PUT', '/sessions', { device_key: getDeviceKey(), payload_json: payload });
    }
}

function restoreActiveSession() {
    const raw = JSON.parse(localStorage.getItem(ACTIVE_SESSION_KEY) || 'null');
    if (!raw) return false;
    document.getElementById('wellNameInput').value = raw.wellName || '';
    document.getElementById('locationInput').value = raw.location || '';
    state.accelerated = Boolean(raw.accelerated);
    state.autoSavedOnFinish = Boolean(raw.autoSavedOnFinish);
    state.milestoneReadings = raw.milestoneReadings || {};
    state.startTime = raw.startTimeIso ? new Date(raw.startTimeIso) : null;
    state.seconds = Number(raw.seconds) || 0;
    state.isRunningFlag = Boolean(raw.isRunningFlag);
    state.startTimestamp = raw.startTimestamp ? Number(raw.startTimestamp) : null;
    state.alertedMilestones = new Set(raw.alertedMilestones || []);
    buildTable(state.startTime);
    if (state.startTime) document.getElementById('cronometerStartTime').textContent = `Iniciado a las ${getFormatted12HourTime(state.startTime)}`;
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
    const wellName = wellInput.value.trim(), location = locInput.value.trim();
    wellInput.classList.toggle('field-error', !wellName);
    locInput.classList.toggle('field-error', !location);
    if (!wellName || !location) { alert('Debe escribir Nombre del pozo y Ciudad o departamento.'); return false; }
    return true;
}

function startTimer() {
    if (!validateRequiredFields() || state.isRunningFlag) return;
    unlockAudioAndPermissions();
    if (!state.startTime) {
        state.startTime = new Date(); state.startTime.setSeconds(0);
        state.milestoneReadings = {}; state.alertedMilestones.clear(); state.autoSavedOnFinish = false;
        buildTable(state.startTime);
        document.getElementById('cronometerStartTime').textContent = `Iniciado a las ${getFormatted12HourTime(state.startTime)}`;
    }
    const factor = state.accelerated ? 100 : 1;
    state.startTimestamp = Date.now() - (state.seconds * 1000) / factor;
    state.isRunningFlag = true;
    persistActiveSession(); requestScreenWakeLock(); setStatus(true); syncBotState();
    state.timer = setInterval(() => syncElapsedFromRealClock(true), state.accelerated ? 50 : 500);
}

function syncElapsedFromRealClock(canTriggerAlert = true) {
    if (!state.isRunningFlag || !state.startTimestamp) return;
    const factor = state.accelerated ? 100 : 1;
    state.seconds = Math.min(MAX_SECONDS, Math.max(0, Math.floor(((Date.now() - state.startTimestamp) / 1000) * factor)));
    let latest = null;
    for (const m of MILESTONES) if (state.seconds >= m * 60 && !state.alertedMilestones.has(m)) { state.alertedMilestones.add(m); latest = m; }
    if (state.seconds >= MAX_SECONDS) {
        clearInterval(state.timer); state.isRunningFlag = false; releaseScreenWakeLock(); setStatus(false, 'Ciclo 24h guardado');
        if (!state.autoSavedOnFinish) { state.autoSavedOnFinish = true; saveCurrentTest(true); }
    }
    updateTimerDisplay(); updateTableHighlights(); updateNextMilestoneLabel(); updateQuickLogLabel(); syncBotState(); persistActiveSession();
    if (canTriggerAlert && latest !== null) triggerCriticalAlert(latest, false);
}

function saveCurrentTest(silentAuto = false) {
    const { wellName, location } = getWellInfo();
    const now = new Date();
    const title = wellName || `Pozo ${now.toLocaleDateString('es-NI')} ${getFormatted12HourTime(now)}`;
    const readings = Object.entries(state.milestoneReadings).map(([k, v]) => ({ minute_mark: Number(k), reading_text: String(v) }));
    const record = {
        id: Date.now(), wellName: title, location, autoFinished: Boolean(silentAuto),
        savedAt: now.toISOString(), startTimeIso: state.startTime ? state.startTime.toISOString() : null,
        seconds: state.seconds, milestoneReadings: { ...state.milestoneReadings }, rows: getCurrentRowsData()
    };
    setSavedTests([record, ...getSavedTests()]);
    renderSavedTests();
    queueNeonRequest('POST', '/tests', {
        well_name: title, location: location || 'No especificado',
        started_at: state.startTime ? state.startTime.toISOString() : null,
        elapsed_seconds: state.seconds, auto_finished: Boolean(silentAuto), readings
    });
    if (!silentAuto) alert(`"${title}" guardada.`);
}

function getCurrentRowsData() {
    const base = state.startTime || new Date();
    return SEQUENCE.map((mins) => ({
        hora: state.startTime ? getFormatted12HourTime(new Date(base.getTime() + mins * 60000)) : '--:-- --',
        minutos: mins, tipo: MILESTONES.includes(mins) ? 'Control clave' : 'Lectura',
        lectura: state.milestoneReadings[mins] || '', completado: Boolean(state.startTime && state.seconds >= mins * 60)
    }));
}

function buildTable(baseTime) {
    const tbody = document.getElementById('minuteTableBody');
    tbody.innerHTML = SEQUENCE.map((mins) => {
        const hora = baseTime ? getFormatted12HourTime(new Date(baseTime.getTime() + mins * 60000)) : '--:-- --';
        const badge = MILESTONES.includes(mins) ? '<span class="badge-hito">🔔 Control clave</span>' : '<span class="badge-hito">Lectura</span>';
        const note = state.milestoneReadings[mins] ? `<span class="reading-note">✓ ${escapeHtml(state.milestoneReadings[mins])}</span>` : '';
        return `<tr data-minutes="${mins}"><td>${hora}</td><td>${mins} min</td><td>${badge}${note}</td></tr>`;
    }).join('');
}

function updateTableHighlights() {
    document.querySelectorAll('#minuteTableBody tr').forEach((row) => {
        const mins = Number(row.dataset.minutes);
        row.classList.toggle('gray-cell', Boolean(state.startTime && MILESTONES.includes(mins) && state.seconds >= mins * 60));
    });
}

function updateTimerDisplay() {
    document.getElementById('timer').textContent = formatSeconds(state.seconds);
    const pct = Math.min(100, (state.seconds / MAX_SECONDS) * 100);
    document.getElementById('progressFill').style.width = `${pct.toFixed(2)}%`;
    document.getElementById('progressPercent').textContent = `${Math.floor(pct)}%`;
}

function updateNextMilestoneLabel() {
    const next = MILESTONES.find((m) => state.seconds < m * 60);
    const pill = document.getElementById('nextMilestonePill');
    pill.textContent = !next ? 'Claves completados ✓' : (state.startTime ? `Próximo: ${next} min (${getFormatted12HourTime(new Date(state.startTime.getTime() + next * 60000))})` : `Próximo clave: ${next} min`);
}

function updateQuickLogLabel() {
    const target = state.activeAlertMilestone || MILESTONES.find((m) => state.seconds >= m * 60 && !state.milestoneReadings[m]) || MILESTONES.find((m) => state.seconds < m * 60) || 600;
    document.getElementById('quickLogLabel').textContent = `✏️ Lectura rápida · Control ${target} min`;
}

function saveQuickMilestoneReading(fromBanner = false) {
    const target = state.activeAlertMilestone || MILESTONES.find((m) => state.seconds >= m * 60 && !state.milestoneReadings[m]) || MILESTONES.find((m) => state.seconds < m * 60) || 600;
    const el = document.getElementById(fromBanner ? 'bannerReadingInput' : 'quickReadingInput');
    state.milestoneReadings[target] = (el.value || '').trim() || 'Listo';
    el.value = '';
    if (fromBanner) stopAlert();
    buildTable(state.startTime); updateTableHighlights(); updateQuickLogLabel(); persistActiveSession();
}

function saveBannerReading() { saveQuickMilestoneReading(true); }
function setStatus(run, txt) { document.getElementById('statusBadge').classList.toggle('running', run); document.getElementById('statusText').textContent = txt || (run ? 'En ejecución' : 'En espera'); }
function onMetaInputChange() { document.getElementById('activeTestLabel').textContent = [getWellInfo().wellName, getWellInfo().location].filter(Boolean).join(' · ') || 'Secuencia hasta 1,440 min (24 horas)'; persistActiveSession(); }
function toggleTechDrawer() { const o = document.getElementById('techBody').classList.toggle('open'); document.getElementById('techToggleArrow').textContent = o ? '▴' : '▾'; }
function toggleDrawer(force) {
    const p = document.getElementById('drawerPanel'), b = document.getElementById('drawerBackdrop');
    const open = typeof force === 'boolean' ? force : !p.classList.contains('open');
    p.classList.toggle('open', open); b.classList.toggle('open', open);
    if (open) { renderSavedTests(); syncSavedTestsFromCloud().then(renderSavedTests); }
}
function toggleDarkMode() { const l = document.body.classList.toggle('light-mode'); document.getElementById('toggleModeBtn').textContent = l ? '🌙' : '☀️'; }
function scrollToNextMilestone() { const m = MILESTONES.find((x) => state.seconds < x * 60); if (m) document.querySelector(`#minuteTableBody tr[data-minutes="${m}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }); }
function accelerateTime() { state.accelerated = !state.accelerated; document.getElementById('accelerateBtn').classList.toggle('active', state.accelerated); if (state.isRunningFlag) { state.startTimestamp = Date.now() - (state.seconds * 1000) / (state.accelerated ? 100 : 1); clearInterval(state.timer); state.timer = setInterval(() => syncElapsedFromRealClock(true), state.accelerated ? 50 : 500); } persistActiveSession(); }
function handleResetClick() { if (!state.resetArmed && (state.startTime || state.seconds > 0)) { state.resetArmed = true; document.getElementById('resetBtn').textContent = '⚠️ Confirmar Reiniciar'; setTimeout(() => { state.resetArmed = false; document.getElementById('resetBtn').textContent = '↺ Reiniciar'; }, 4000); return; } resetTimer(); }
function resetTimer() { clearInterval(state.timer); releaseScreenWakeLock(); stopAlert(); Object.assign(state, { timer: null, isRunningFlag: false, startTimestamp: null, autoSavedOnFinish: false, milestoneReadings: {}, seconds: 0, accelerated: false, startTime: null, resetArmed: false }); state.alertedMilestones.clear(); localStorage.removeItem(ACTIVE_SESSION_KEY); buildTable(null); updateTimerDisplay(); setStatus(false); syncBotState(); }
function updateSavedCountLabel() { const c = getSavedTests().length; document.getElementById('topbarSavedCount').textContent = `${c} ${c === 1 ? 'prueba guardada' : 'pruebas guardadas'} aquí`; }
function deleteSavedTest(id) { setSavedTests(getSavedTests().filter((t) => String(t.id) !== String(id))); renderSavedTests(); }
function loadSavedTest(id) {
    const f = getSavedTests().find((t) => String(t.id) === String(id));
    if (!f) return;
    resetTimer();
    state.seconds = f.elapsedSeconds ?? f.seconds ?? 0;
    state.startTime = (f.startedAt || f.startTimeIso) ? new Date(f.startedAt || f.startTimeIso) : null;
    state.milestoneReadings = { ...(f.milestoneReadings || {}) };
    document.getElementById('wellNameInput').value = f.wellName || '';
    document.getElementById('locationInput').value = f.location || '';
    buildTable(state.startTime); updateTableHighlights(); updateTimerDisplay(); setStatus(false, 'Cargada'); toggleDrawer(false);
}
function renderSavedTests() {
    const tests = getSavedTests();
    document.getElementById('savedTestsList').innerHTML = tests.length
        ? tests.map((t) => `<div class="saved-item"><div class="saved-item-title">${escapeHtml(t.wellName)}</div><div class="saved-item-meta">${formatSeconds(t.elapsedSeconds ?? t.seconds ?? 0)}</div><div class="saved-item-actions"><button class="mini-btn load" onclick="loadSavedTest('${escapeHtml(String(t.id))}')">Abrir tabla</button><button class="mini-btn del" onclick="deleteSavedTest('${escapeHtml(String(t.id))}')">Borrar</button></div></div>`).join('')
        : '<p class="table-subtitle">Aún no has guardado pruebas.</p>';
}

document.getElementById('apiBaseInput').value = getApiBase();
if (!restoreActiveSession()) buildTable(null);
updateSavedCountLabel(); updateNextMilestoneLabel(); updateQuickLogLabel(); syncBotState(); moveBotToSafeSpot(); startBotRoaming(); flushSyncQueue();
syncSavedTestsFromCloud().then(renderSavedTests);
document.addEventListener('visibilitychange', () => { if (document.hidden) { persistActiveSession(); releaseScreenWakeLock(); } else if (state.isRunningFlag) { requestScreenWakeLock(); syncElapsedFromRealClock(true); flushSyncQueue(); } });
window.addEventListener('resize', moveBotToSafeSpot);