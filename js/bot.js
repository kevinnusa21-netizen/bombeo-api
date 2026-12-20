let botRoamInterval = null, botSpeechTimeout = null, botGreetTimeout = null;

function syncBotState() {
    const bot = document.getElementById('telemetryBot');
    if (!bot) return;
    const hasAlert = document.getElementById('alertBanner').classList.contains('active');
    bot.classList.toggle('is-alert', hasAlert);
    bot.classList.toggle('is-running', !hasAlert && state.isRunningFlag);
}

function showBotSpeech(text, durationMs = 2800) {
    const bubble = document.getElementById('botSpeech');
    if (!bubble) return;
    bubble.textContent = text;
    bubble.classList.add('visible');
    clearTimeout(botSpeechTimeout);
    botSpeechTimeout = setTimeout(() => bubble.classList.remove('visible'), durationMs);
}

function moveBotToSafeSpot() {
    const bot = document.getElementById('telemetryBot');
    if (!bot) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        return (bot.style.transform = 'translate3d(0, 0, 0)');
    }
    const isCompact = window.innerWidth < 600;
    const margin = isCompact ? 12 : 20;
    const botSize = isCompact ? 54 : 66;
    const topSafe = isCompact ? 76 : 86;
    const maxX = Math.max(0, window.innerWidth - botSize - margin * 2);
    const maxY = Math.max(0, window.innerHeight - botSize - margin - topSafe);
    const spots = [
        { x: -maxX, y: 0 }, { x: 0, y: 0 },
        { x: -maxX, y: -Math.min(maxY * 0.35, isCompact ? 130 : 220) },
        { x: 0, y: -Math.min(maxY * 0.35, isCompact ? 130 : 220) }
    ];
    const pick = spots[Math.floor(Math.random() * spots.length)];
    bot.style.transform = `translate3d(${Math.round(pick.x)}px, ${Math.round(pick.y)}px, 0)`;
}

function startBotRoaming() {
    clearInterval(botRoamInterval);
    botRoamInterval = setInterval(moveBotToSafeSpot, 5200);
}

function onBotClick() {
    const bot = document.getElementById('telemetryBot');
    if (bot) {
        bot.classList.remove('bot-greet');
        void bot.offsetWidth;
        bot.classList.add('bot-greet');
        clearTimeout(botGreetTimeout);
        botGreetTimeout = setTimeout(() => bot.classList.remove('bot-greet'), 420);
    }
    const nextMins = MILESTONES.find((m) => state.seconds < m * 60);
    showBotSpeech(nextMins ? `Próximo control: ${nextMins} min` : '¡Controles clave listos!', 2600);
    if (nextMins) scrollToNextMilestone();
}