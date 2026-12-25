const ENACAL_EXPORT_SEQ = [
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    12, 14, 16, 18, 20,
    25, 30, 35, 40, 45, 50, 55, 60,
    70, 80, 90, 100, 110, 120,
    140, 160, 180, 200, 220, 240, 270, 300, 330, 360,
    420, 480, 540, 600, 720, 840, 960, 1080, 1200, 1320,
    1440, 1560, 1680, 1740, 1800
];

const ENACAL_RECOVERY_FIXED = [
    0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
    12, 14, 16, 18, 20,
    25, 30, 35, 40, 45, 50, 55, 60,
    70, 80, 90, 100, 110, 120
];

const ENACAL_ASSETS = {
    logoEnacalUrl: 'bombeo-api/assets/logo_enacal.png',
    logoGobiernoUrl: 'bombeo-api/assets/logo_gobierno.png'
};

function readMetaVal(id) {
    return document.getElementById(id)?.value?.trim() || '';
}

function readWellInfoSafe() {
    if (typeof getWellInfo === 'function') {
        const info = getWellInfo() || {};
        return {
            wellName: info.wellName || '',
            location: info.location || ''
        };
    }
    return {
        wellName: readMetaVal('metaNombre') || readMetaVal('metaPozoDe') || document.getElementById('wellNameInput')?.value?.trim() || '',
        location: [readMetaVal('metaLocalidad'), readMetaVal('metaMunicipio')].filter(Boolean).join(' / ') ||
            document.getElementById('locationInput')?.value?.trim() || ''
    };
}

function readStartDateTimeSafe() {
    if (typeof getStartDateTimeLabel === 'function') {
        return getStartDateTimeLabel() || '';
    }
    return readMetaVal('metaHoraInicio') || document.getElementById('cronometerStartTime')?.textContent?.trim() || '';
}

function getSafeFileName() {
    const { wellName, location } = readWellInfoSafe();
    const raw = [wellName, location].filter(Boolean).join('_') || 'registro_prueba_bombeo_enacal';
    return raw.toLowerCase().replace(/[^a-z0-9_-]+/g, '_');
}

function parseDateParts(dateStr) {
    const raw = String(dateStr || '').trim();
    let m = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (m) return { day: Number(m[1]), month: Number(m[2]), year: Number(m[3]) };
    m = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (m) return { day: Number(m[3]), month: Number(m[2]), year: Number(m[1]) };
    return null;
}

function parseTimeParts(timeStr) {
    const raw = String(timeStr || '').trim();
    const m12 = raw.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(a\.?\s*m\.?|p\.?\s*m\.?|am|pm)$/i);
    if (m12) {
        let hour = Number(m12[1]) % 12;
        if (/p/i.test(m12[4])) hour += 12;
        return { hour, minute: Number(m12[2]), second: Number(m12[3] || 0) };
    }
    const m24 = raw.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (m24) {
        return { hour: Number(m24[1]), minute: Number(m24[2]), second: Number(m24[3] || 0) };
    }
    return null;
}

function getStartDateObj() {
    if (typeof state !== 'undefined' && state?.startTime instanceof Date && !Number.isNaN(state.startTime.getTime())) {
        return new Date(state.startTime.getTime());
    }

    const fechaMeta = readMetaVal('metaFecha');
    const horaMeta = readStartDateTimeSafe();

    let dParts = parseDateParts(fechaMeta);
    let tParts = parseTimeParts(horaMeta);

    if (!dParts && horaMeta) {
        const dateMatch = horaMeta.match(/(\d{1,2}\/\d{1,2}\/\d{4}|\d{4}-\d{1,2}-\d{1,2})/);
        if (dateMatch) dParts = parseDateParts(dateMatch[1]);
    }

    if (!dParts) {
        const firstRow = document.querySelector('#minuteTableBody tr');
        const firstDate = firstRow?.children?.[0]?.textContent?.trim();
        dParts = parseDateParts(firstDate);
    }

    if (!tParts) {
        const firstRow = document.querySelector('#minuteTableBody tr');
        const firstTime = firstRow?.children?.[1]?.textContent?.trim();
        tParts = parseTimeParts(firstTime);
    }

    if (!dParts) return null;
    return new Date(
        dParts.year,
        dParts.month - 1,
        dParts.day,
        tParts?.hour ?? 0,
        tParts?.minute ?? 0,
        tParts?.second ?? 0,
        0
    );
}

function formatDateDMY(dateObj) {
    const dd = String(dateObj.getDate()).padStart(2, '0');
    const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
    const yyyy = dateObj.getFullYear();
    return `${dd}/${mm}/${yyyy}`;
}

function formatTime12HM(dateObj) {
    const h24 = dateObj.getHours();
    const h12 = String(h24 % 12 || 12).padStart(2, '0');
    const mm = String(dateObj.getMinutes()).padStart(2, '0');
    const suffix = h24 >= 12 ? 'p. m.' : 'a. m.';
    return `${h12}:${mm} ${suffix}`;
}

function normalizeTimeDisplay(rawTime, fallbackDateObj = null) {
    const s = String(rawTime || '').trim();
    if (/(?:a\.?\s*m\.?|p\.?\s*m\.?|am|pm)/i.test(s)) {
        const tp = parseTimeParts(s);
        if (tp) {
            const tmp = new Date(2000, 0, 1, tp.hour, tp.minute, tp.second || 0);
            return formatTime12HM(tmp);
        }
    }
    const tp = parseTimeParts(s);
    if (tp) {
        const tmp = new Date(2000, 0, 1, tp.hour, tp.minute, tp.second || 0);
        return formatTime12HM(tmp);
    }
    return fallbackDateObj ? formatTime12HM(fallbackDateObj) : s;
}

function readCellText(td) {
    if (!td) return '';
    const input = td.querySelector('input, textarea, select');
    if (input) return String(input.value ?? '').trim();
    return String(td.textContent ?? '').trim();
}

function getEnacalRowsData() {
    const domRows = Array.from(document.querySelectorAll('#minuteTableBody tr'));
    const byDescMin = new Map();

    domRows.forEach((tr) => {
        const c = Array.from(tr.children).map(readCellText);
        if (c.length >= 12) {
            const key = String(c[2] ?? tr.dataset.minutes ?? '').trim();
            if (!byDescMin.has(key)) byDescMin.set(key, c);
        }
    });

    const startObj = getStartDateObj();

    return ENACAL_EXPORT_SEQ.map((mins, idx) => {
        const c = byDescMin.get(String(mins)) || [];

        let descDate = idx === 0 ? (c[0] || '') : '';
        let descTime = c[1] || '';
        if (startObj) {
            const dt = new Date(startObj.getTime() + Number(mins) * 60000);
            descDate = idx === 0 ? formatDateDMY(dt) : '';
            descTime = formatTime12HM(dt);
        } else if (descTime) {
            descTime = normalizeTimeDisplay(descTime);
        }

        const recDate = c[5] || '';
        const recTime = c[6] || '';
        const recMin = c[7] || '';
        const calc1Plus1 = c[10] || '';

        return [
            descDate,
            descTime,
            mins,
            c[3] || '',
            c[4] || '',
            recDate,
            recTime,
            recMin,
            c[8] || '',
            c[9] || '',
            calc1Plus1,
            c[11] || ''
        ];
    });
}

async function fetchImageAsBase64(url) {
    try {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) return null;
        const blob = await res.blob();
        return await new Promise((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => {
                const result = String(reader.result || '');
                resolve(result.includes(',') ? result.split(',')[1] : null);
            };
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(blob);
        });
    } catch {
        return null;
    }
}

function applyGridBorder(cell, { top = 'thin', bottom = 'thin', left = 'thin', right = 'thin', color = 'FF4B5563' } = {}) {
    cell.border = {
        top: top ? { style: top, color: { argb: color } } : undefined,
        bottom: bottom ? { style: bottom, color: { argb: color } } : undefined,
        left: left ? { style: left, color: { argb: color } } : undefined,
        right: right ? { style: right, color: { argb: color } } : undefined
    };
}

function collectEnacalPayload() {
    const { wellName, location } = readWellInfoSafe();
    return {
        single_desc_date_only: true,
        clear_recovery_datetime: true,
        clear_recovery_calc_and_water_obs: true,
        metadata: {
            pozo_de: readMetaVal('metaPozoDe') || wellName,
            explotacion: readMetaVal('metaExplotacion'),
            fecha: readMetaVal('metaFecha'),
            localidad: readMetaVal('metaLocalidad') || location,
            municipio: readMetaVal('metaMunicipio'),
            nombre_pozo: readMetaVal('metaNombre') || wellName,
            perforado_por: readMetaVal('metaPerforadoPor'),
            diametro_pozo: readMetaVal('metaDiametroPozo'),
            profundidad_pozo: readMetaVal('metaProfundidad'),
            nivel_estatico: readMetaVal('metaNivelEst'),
            descripcion_lugar: readMetaVal('metaDescripcion'),
            tipo_perforacion: readMetaVal('metaTipoPerf'),
            rejilla_desde: readMetaVal('metaRejillaDesde') || readMetaVal('metaRejilla'),
            rejilla_hasta: readMetaVal('metaRejillaHasta'),
            unidad_impulsora: readMetaVal('metaUnidad'),
            etapas: readMetaVal('metaEtapas'),
            columna_bomba: readMetaVal('metaColumna'),
            tubo_descarga: readMetaVal('metaDescarga'),
            altura_piezometrica: readMetaVal('metaAlturaPiez'),
            caudal_promedio: readMetaVal('metaCaudal'),
            hora_inicio: readStartDateTimeSafe(),
            hora_fin: readMetaVal('metaHoraFin'),
            duracion_horas: readMetaVal('metaDuracion'),
            generador: readMetaVal('metaGenerador'),
            motor_sumergible: readMetaVal('metaMotor'),
            total_horas: readMetaVal('metaTotalHoras'),
            observaciones: readMetaVal('metaObservaciones')
        },
        rows: getEnacalRowsData()
    };
}

function toNumOrText(v) {
    if (v === '' || v === null || v === undefined) return '';
    const s = String(v).trim();
    if (s === '') return '';
    const n = Number(s);
    return Number.isNaN(n) ? s : n;
}

async function buildEnacalWorkbook() {
    if (!window.ExcelJS) {
        throw new Error('ExcelJS no está cargado en Index.html');
    }

    const payload = collectEnacalPayload();
    const m = payload.metadata;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Registro ENACAL', {
        views: [{ showGridLines: false }],
        pageSetup: {
            paperSize: 1,
            orientation: 'portrait',
            fitToPage: true,
            fitToWidth: 1,
            fitToHeight: 1,
            margins: { left: 0.25, right: 0.25, top: 0.25, bottom: 0.25, header: 0.1, footer: 0.1 }
        }
    });

    const colWidths = [12.5, 12.5, 13.5, 12.5, 14.5, 12.5, 12.5, 16.5, 14.0, 14.5, 9.0, 28.0];
    colWidths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });

    const titleLines = [
        [1, 'EMPRESA NICARAGÜENSE DE ACUEDUCTOS Y ALCANTARILLADOS SANITARIO', 11],
        [2, 'ENACAL', 10.5],
        [3, 'GERENCIA DE CONSTRUCCIÓN DE POZOS', 10.5],
        [4, 'REGISTRO DE PRUEBA DE BOMBEO', 10.5]
    ];
    titleLines.forEach(([r, text, sz]) => {
        ws.mergeCells(`C${r}:J${r}`);
        const c = ws.getCell(`C${r}`);
        c.value = text;
        c.font = { name: 'Times New Roman', size: sz, bold: true, color: { argb: 'FF000000' } };
        c.alignment = { horizontal: 'center', vertical: 'middle' };
        ws.getRow(r).height = r === 1 ? 17 : 15;
    });

    ws.mergeCells('A5:E5');
    ws.getCell('A5').value = `POZO DE: ${m.pozo_de || '____________________________________'}`;
    ws.getCell('A5').font = { name: 'Times New Roman', size: 9.5, bold: true };
    ws.getCell('A5').alignment = { horizontal: 'center', vertical: 'middle' };

    ws.mergeCells('F5:L5');
    ws.getCell('F5').value = `EXPLOTACIÓN: ${m.explotacion || '________________________________'}`;
    ws.getCell('F5').font = { name: 'Times New Roman', size: 9.5, bold: true };
    ws.getCell('F5').alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    ws.getRow(5).height = 18;

    const [enacalB64, gobiernoB64] = await Promise.all([
        fetchImageAsBase64(ENACAL_ASSETS.logoEnacalUrl),
        fetchImageAsBase64(ENACAL_ASSETS.logoGobiernoUrl)
    ]);
    if (enacalB64) {
        const id = wb.addImage({ base64: enacalB64, extension: 'png' });
        ws.addImage(id, { tl: { col: 0.15, row: 0.15 }, ext: { width: 128, height: 46 } });
    }
    if (gobiernoB64) {
        const id = wb.addImage({ base64: gobiernoB64, extension: 'png' });
        ws.addImage(id, { tl: { col: 10.15, row: 0.15 }, ext: { width: 152, height: 48 } });
    }

    const metaRows = [
        ['FECHA', m.fecha, 'REJILLA DE', m.rejilla_desde, 'A', 'CAUDAL PROMEDIO', m.caudal_promedio],
        ['LOCALIDAD', m.localidad, '', m.rejilla_hasta, 'A', 'HORA DE INICIO', m.hora_inicio],
        ['MUNICIPIO', m.municipio, 'UNIDAD IMPULSADORA:', m.unidad_impulsora, '', 'HORA DE FIN:', m.hora_fin],
        ['N.° - NOMBRE DEL POZO', m.nombre_pozo, 'N.° DE ETAPAS:', m.etapas, '', 'DURACIÓN DE HORAS:', m.duracion_horas],
        ['PERFORADO POR', m.perforado_por, 'COLUMNA DE BOMBA', m.columna_bomba, '', 'GENERADOR:', m.generador],
        ['Ø DE POZO', m.diametro_pozo, 'Ø TUBO DESCARGA', m.tubo_descarga, '', 'MOTOR SUMERGIBLE:', m.motor_sumergible],
        ['PROFUNDIDAD DE POZO', m.profundidad_pozo, 'ALTURA PIEZOMÉTRICA', m.altura_piezometrica, '', 'TOTAL HORAS TRABAJADAS', m.total_horas],
        ['NIVEL ESTÁTICO', m.nivel_estatico, '', '', '', '', ''],
        ['DESCRIPCIÓN LUGAR DE MEDIDA:', m.descripcion_lugar, '', '', '', '', ''],
        ['TIPO DE PERFORACIÓN Y MÉTODO', m.tipo_perforacion, '', '', '', '', '']
    ];

    metaRows.forEach(([l1, v1, l2, v2, sepA, l3, v3], i) => {
        const r = 6 + i;
        ws.getRow(r).height = 15.5;

        ws.mergeCells(r, 1, r, 2);
        ws.mergeCells(r, 3, r, 4);
        ws.getCell(r, 1).value = l1;
        ws.getCell(r, 1).font = { name: 'Times New Roman', size: 8.5, bold: true };
        ws.getCell(r, 3).value = v1 || '';
        ws.getCell(r, 3).font = { name: 'Times New Roman', size: 8.5 };
        applyGridBorder(ws.getCell(r, 3), { top: null, left: null, right: null, bottom: 'thin' });
        applyGridBorder(ws.getCell(r, 4), { top: null, left: null, right: null, bottom: 'thin' });

        ws.mergeCells(r, 5, r, 6);
        ws.getCell(r, 5).value = l2;
        ws.getCell(r, 5).font = { name: 'Times New Roman', size: 8.5, bold: true };
        if (sepA === 'A') {
            ws.getCell(r, 7).value = v2 || '_____';
            ws.getCell(r, 7).alignment = { horizontal: 'center', vertical: 'middle' };
            ws.getCell(r, 8).value = 'A';
            ws.getCell(r, 8).font = { name: 'Times New Roman', size: 8.5, bold: true };
            ws.getCell(r, 8).alignment = { horizontal: 'center', vertical: 'middle' };
            applyGridBorder(ws.getCell(r, 9), { top: null, left: null, right: null, bottom: 'thin' });
        } else if (l2) {
            ws.getCell(r, 7).value = v2 || '';
            [7, 8, 9].forEach(c => applyGridBorder(ws.getCell(r, c), { top: null, left: null, right: null, bottom: 'thin' }));
        }

        ws.mergeCells(r, 10, r, 11);
        ws.getCell(r, 10).value = l3;
        ws.getCell(r, 10).font = { name: 'Times New Roman', size: 8.5, bold: true };
        if (l3) {
            ws.getCell(r, 12).value = v3 || '';
            applyGridBorder(ws.getCell(r, 12), { top: null, left: null, right: null, bottom: 'thin' });
        }
    });

    for (let r = 1; r <= 15; r++) {
        applyGridBorder(ws.getCell(r, 1), {
            top: r === 1 ? 'medium' : null,
            bottom: r === 15 ? 'medium' : null,
            left: 'medium',
            right: null
        });
        applyGridBorder(ws.getCell(r, 12), {
            top: r === 1 ? 'medium' : null,
            bottom: r === 15 ? 'medium' : (metaRows[r - 6]?.[5] ? 'thin' : null),
            left: null,
            right: 'medium'
        });
    }
    for (let c = 1; c <= 12; c++) {
        applyGridBorder(ws.getCell(1, c), { top: 'medium', bottom: null, left: c === 1 ? 'medium' : null, right: c === 12 ? 'medium' : null });
        applyGridBorder(ws.getCell(15, c), { top: null, bottom: 'medium', left: c === 1 ? 'medium' : null, right: c === 12 ? 'medium' : null });
    }

    ws.mergeCells('A16:E16');
    ws.getCell('A16').value = 'DESCENSO';
    ws.mergeCells('F16:L16');
    ws.getCell('F16').value = 'RECUPERACIÓN';
    ws.getRow(16).height = 17;
    for (let c = 1; c <= 12; c++) {
        const cell = ws.getCell(16, c);
        cell.font = { name: 'Times New Roman', size: 9.5, bold: true };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF9FAFB' } };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
        applyGridBorder(cell, {
            top: 'medium',
            bottom: 'thin',
            left: [1, 6].includes(c) ? 'medium' : 'thin',
            right: [5, 12].includes(c) ? 'medium' : 'thin'
        });
    }

    const headersR17 = [
        'FECHA', 'HORA', 'TIEMPO DE\nBOMBEO\n(MIN)', 'DESCENSO\n(PIES)', 'ALTURA\nPIEZOMÉ-\nTRICA',
        'FECHA', 'HORA', 'TIEMPO DE\nRECUPERACIÓN\n(MINUTOS)', 'DEPRESIÓN\nRESIDUAL\n(PIES)',
        'RECUPERA-\nCIÓN (PIES)', '1/+1', 'OBSERVACIÓN'
    ];
    ws.getRow(17).height = 38;
    headersR17.forEach((h, idx) => {
        const c = idx + 1;
        const cell = ws.getCell(17, c);
        cell.value = h;
        cell.font = { name: 'Times New Roman', size: 8, bold: true };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF9FAFB' } };
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        applyGridBorder(cell, {
            top: 'thin',
            bottom: 'medium',
            left: [1, 6].includes(c) ? 'medium' : 'thin',
            right: [5, 12].includes(c) ? 'medium' : 'thin'
        });
    });

    const startRow = 18;
    const totalRows = ENACAL_EXPORT_SEQ.length;

    payload.rows.forEach((rowVals, i) => {
        const r = startRow + i;
        ws.getRow(r).height = 14.5;

        const descMin = ENACAL_EXPORT_SEQ[i];

        ws.getCell(r, 1).value = i === 0 ? (rowVals[0] || '') : '';
        ws.getCell(r, 2).value = rowVals[1] || '';
        ws.getCell(r, 3).value = descMin;
        ws.getCell(r, 4).value = toNumOrText(rowVals[3]);
        ws.getCell(r, 5).value = toNumOrText(rowVals[4]);
        ws.getCell(r, 6).value = rowVals[5] || '';
        ws.getCell(r, 7).value = rowVals[6] || '';
        ws.getCell(r, 8).value = toNumOrText(rowVals[7]);
        ws.getCell(r, 9).value = toNumOrText(rowVals[8]);

        const v10 = toNumOrText(rowVals[9]);
        ws.getCell(r, 10).value = typeof v10 === 'string' && v10 !== ''
            ? v10
            : { formula: `IF(AND(ISNUMBER(D${r}),ISNUMBER(I${r})),D${r}-I${r},"")` };

        ws.getCell(r, 11).value = toNumOrText(rowVals[10]);
        ws.getCell(r, 12).value = String(rowVals[11] || '').trim();

        const isLast = i === totalRows - 1;
        for (let c = 1; c <= 12; c++) {
            const cell = ws.getCell(r, c);
            cell.font = { name: 'Calibri', size: 8.5 };
            cell.alignment = {
                horizontal: c === 12 ? 'left' : 'center',
                vertical: 'middle',
                indent: c === 12 ? 1 : 0
            };
            if ([4, 5, 9, 10, 11].includes(c) && typeof cell.value === 'number') {
                cell.numFmt = '0.00';
            }
            applyGridBorder(cell, {
                top: 'thin',
                bottom: isLast ? 'medium' : 'thin',
                left: [1, 6].includes(c) ? 'medium' : 'thin',
                right: [5, 12].includes(c) ? 'medium' : 'thin'
            });
        }
    });

    const obsRow = startRow + totalRows;
    ws.mergeCells(obsRow, 1, obsRow, 12);
    const obsCell = ws.getCell(obsRow, 1);
    obsCell.value = m.observaciones ? `OBSERVACIONES : ${m.observaciones}` : 'OBSERVACIONES :';
    obsCell.font = { name: 'Times New Roman', size: 8.5, bold: true };
    obsCell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    ws.getRow(obsRow).height = 20;
    for (let c = 1; c <= 12; c++) {
        applyGridBorder(ws.getCell(obsRow, c), {
            top: 'medium',
            bottom: 'medium',
            left: c === 1 ? 'medium' : 'thin',
            right: c === 12 ? 'medium' : 'thin'
        });
    }

    return { wb, payload };
}

async function exportToExcel() {
    try {
        const { wb } = await buildEnacalWorkbook();
        const buffer = await wb.xlsx.writeBuffer();
        const blob = new Blob([buffer], {
            type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${getSafeFileName()}.xlsx`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
    } catch (err) {
        console.error(err);
        alert('No se pudo generar el Excel ENACAL.');
    }
}

function resolveApiBase() {
    if (['127.0.0.1', 'localhost'].includes(window.location.hostname)) {
        return 'http://127.0.0.1:8000';
    }

    const candidates = [window.BOMBO_API_URL, window.API_BASE_URL];
    for (const val of candidates) {
        if (typeof val === 'string' && /^https?:\/\//i.test(val.trim())) {
            return val.trim().replace(/\/$/, '');
        }
    }

    try {
        const keys = ['bombeo_24h_api_base_v1', 'API_BASE_KEY', 'BOMBO_API_URL', 'API_BASE_URL'];
        for (const k of keys) {
            const raw = localStorage.getItem(k);
            if (!raw) continue;
            const trimmed = raw.trim();
            if (/^https?:\/\//i.test(trimmed)) return trimmed.replace(/\/$/, '');
            try {
                const parsed = JSON.parse(trimmed);
                if (typeof parsed === 'string' && /^https?:\/\//i.test(parsed.trim())) {
                    return parsed.trim().replace(/\/$/, '');
                }
            } catch {
                // Ignorar valores no JSON
            }
        }
    } catch {
        // Ignorar errores de acceso a localStorage
    }

    return '';
}

async function exportToPDF() {
    const apiBase = resolveApiBase();
    if (!apiBase) {
        alert('No hay URL de backend configurada para exportar el PDF.');
        return;
    }

    try {
        const payload = collectEnacalPayload();
        const res = await fetch(`${apiBase}/api/export/enacal/pdf`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (!res.ok) {
            const detail = await res.text().catch(() => '');
            throw new Error(`Backend PDF devolvió estado ${res.status}${detail ? `: ${detail}` : ''}`);
        }

        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${getSafeFileName()}.pdf`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
    } catch (err) {
        console.error(err);
        alert(`No se pudo generar el PDF desde el backend (${apiBase}).`);
    }
}