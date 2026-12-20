let audioCtx = null;
let alarmLoopInterval = null;

function unlockAudioAndPermissions() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass && !audioCtx) audioCtx = new AudioContextClass();
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
}

function playBeepPattern() {
    unlockAudioAndPermissions();
    if (!audioCtx) return;
    const now = audioCtx.currentTime;
    [880, 1174, 880, 1318].forEach((freq, idx) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(freq, now + idx * 0.16);
        gain.gain.setValueAtTime(0.001, now + idx * 0.16);
        gain.gain.exponentialRampToValueAtTime(0.35, now + idx * 0.16 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.16 + 0.14);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(now + idx * 0.16);
        osc.stop(now + idx * 0.16 + 0.15);
    });
}

function triggerCriticalAlert(mins, isTest = false) {
    stopAlert();
    state.activeAlertMilestone = isTest ? null : mins;
    updateQuickLogLabel();

    const { wellName, location } = getWellInfo();
    const placeTag = [wellName, location].filter(Boolean).join(' - ');
    document.getElementById('alertBannerTitle').textContent =
        isTest ? '🔔 PRUEBA DE ALERTA ACTIVA' : `🚨 CONTROL CLAVE: ${mins} MINUTOS`;
    document.getElementById('alertBannerDesc').textContent =
        isTest ? 'Sonido y vibración verificados.' : `${placeTag ? placeTag + ' · ' : ''}Anota dato o toca Listo.`;
    document.getElementById('bannerReadingInput').value = '';
    document.getElementById('alertBanner').classList.add('active');
    syncBotState();
    showBotSpeech(isTest ? 'Probando alerta' : `¡Control ${mins} min!`, 3400);

    playBeepPattern();
    let repeats = 0;
    alarmLoopInterval = setInterval(() => {
        if (++repeats >= 6) return stopAlert();
        playBeepPattern();
        if ('vibrate' in navigator) navigator.vibrate([500, 200, 500, 200, 700]);
    }, 2500);
    if ('vibrate' in navigator) navigator.vibrate([600, 200, 600, 200, 800]);
}

function stopAlert() {
    clearInterval(alarmLoopInterval);
    alarmLoopInterval = null;
    state.activeAlertMilestone = null;
    document.getElementById('alertBanner').classList.remove('active');
    updateQuickLogLabel();
    syncBotState();
    if ('vibrate' in navigator) navigator.vibrate(0);
}

async function requestScreenWakeLock() {
    if (!('wakeLock' in navigator) || !state.isRunningFlag) return;
    try {
        if (!state.wakeLockSentinel || state.wakeLockSentinel.released) {
            state.wakeLockSentinel = await navigator.wakeLock.request('screen');
        }
    } catch {}
}

async function releaseScreenWakeLock() {
    if (state.wakeLockSentinel && !state.wakeLockSentinel.released) {
        try { await state.wakeLockSentinel.release(); } catch {}
    }
    state.wakeLockSentinel = null;
}