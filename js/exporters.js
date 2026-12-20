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
    const raw = [wellName, location].filter(Boolean).join('_') || 'registro_enacal';
    return raw.toLowerCase().replace(/[^a-z0-9_-]+/g, '_');
}

function getEnacalRowsData() {
    const domRows = Array.from(document.querySelectorAll('#minuteTableBody tr'));
    if (domRows.length > 0 && domRows[0].children.length === 12) {
        return domRows.map((tr, idx) => {
            const c = Array.from(tr.children).map(td => td.textContent.trim());
            const recMin = ENACAL_RECOVERY_FIXED[idx] !== undefined
                ? ENACAL_RECOVERY_FIXED[idx]
                : (c[7] || '');
            return [
                c[0] || '',
                c[1] || '',
                c[2] !== '' ? c[2] : (ENACAL_EXPORT_SEQ[idx] ?? ''),
                c[3] || '',
                c[4] || '',
                c[5] || '',
                c[6] || '',
                recMin,
                c[8] || '',
                c[9] || '',
                c[10] || '',
                c[11] || ''
            ];
        });
    }

    const legacy = typeof getCurrentRowsData === 'function' ? getCurrentRowsData() : [];
    return ENACAL_EXPORT_SEQ.map((mins, idx) => {
        const match = legacy.find(r => Number(r.minutos) === mins) || {};
        const recMin = ENACAL_RECOVERY_FIXED[idx] !== undefined ? ENACAL_RECOVERY_FIXED[idx] : '';
        return [
            '',
            match.hora || '',
            mins,
            match.lectura || '',
            '',
            '',
            '',
            recMin,
            '',
            '',
            '',
            match.tipo || ''
        ];
    });
}

function svgElementToPngBase64(svgEl, width = 440, height = 160) {
    return new Promise((resolve) => {
        if (!svgEl) return resolve(null);
        const serializer = new XMLSerializer();
        const svgStr = serializer.serializeToString(svgEl);
        const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const img = new Image();

        img.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, width, height);
            ctx.drawImage(img, 0, 0, width, height);
            URL.revokeObjectURL(url);
            resolve(canvas.toDataURL('image/png').split(',')[1]);
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            resolve(null);
        };
        img.src = url;
    });
}

function applyThinBorder(cell) {
    cell.border = {
        top: { style: 'thin', color: { argb: 'FF94A3B8' } },
        bottom: { style: 'thin', color: { argb: 'FF94A3B8' } },
        left: { style: 'thin', color: { argb: 'FF94A3B8' } },
        right: { style: 'thin', color: { argb: 'FF94A3B8' } }
    };
}

async function exportToExcel() {
    if (!window.ExcelJS) {
        if (typeof XLSX !== 'undefined') {
            alert('Agrega ExcelJS en Index.html para incluir los logos incrustados en el .xlsx.');
        }
        return;
    }

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Formato ENACAL', {
        views: [{ showGridLines: true }]
    });

    const colWidths = [15, 11, 18, 16, 19, 15, 11, 20, 19, 18, 10, 30];
    colWidths.forEach((w, i) => {
        ws.getColumn(i + 1).width = w;
    });

    // Encabezado (filas 1-5)
    const titleLines = [
        [1, 'EMPRESA NICARAGÜENSE DE ACUEDUCTOS Y ALCANTARILLADOS SANITARIO', 11],
        [2, 'ENACAL', 11],
        [3, 'GERENCIA DE CONSTRUCCIÓN DE POZOS', 10],
        [4, 'REGISTRO DE PRUEBA DE BOMBEO', 10],
        [5, 'EXPLOTACIÓN:', 10]
    ];
    titleLines.forEach(([r, text, sz]) => {
        ws.mergeCells(`C${r}:J${r}`);
        const c = ws.getCell(`C${r}`);
        c.value = text;
        c.font = { name: 'Arial', size: sz, bold: true, color: { argb: 'FF0F172A' } };
        c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        ws.getRow(r).height = 20;
    });

    ws.mergeCells('A1:B5');
    ws.mergeCells('K1:L5');

    // Convertir los 2 SVGs del DOM a PNG e incrustarlos
    const logoBoxes = document.querySelectorAll('.enacal-logo-box svg');
    const leftLogoBase64 = await svgElementToPngBase64(logoBoxes[0], 440, 160);
    const rightLogoBase64 = await svgElementToPngBase64(logoBoxes[1], 480, 160);

    if (leftLogoBase64) {
        const imgId = wb.addImage({ base64: leftLogoBase64, extension: 'png' });
        ws.addImage(imgId, { tl: { col: 0.1, row: 0.15 }, ext: { width: 215, height: 92 } });
    }
    if (rightLogoBase64) {
        const imgId = wb.addImage({ base64: rightLogoBase64, extension: 'png' });
        ws.addImage(imgId, { tl: { col: 10.1, row: 0.15 }, ext: { width: 235, height: 92 } });
    }

    // Ficha técnica (filas 7-13)
    const metaRows = [
        [7,  'POZO DE:',               readMetaVal('metaPozoDe'),       'REJILLA DE:',          readMetaVal('metaRejilla'),    'CAUDAL PROMEDIO:',       readMetaVal('metaCaudal')],
        [8,  'FECHA:',                 readMetaVal('metaFecha'),        'UNIDAD IMPULSADORA:',  readMetaVal('metaUnidad'),     'HORA DE INICIO:',        readStartDateTimeSafe()],
        [9,  'LOCALIDAD:',             readMetaVal('metaLocalidad'),    'N.º DE ETAPAS:',       readMetaVal('metaEtapas'),     'HORA DE FIN:',           readMetaVal('metaHoraFin')],
        [10, 'MUNICIPIO:',             readMetaVal('metaMunicipio'),    'COLUMNA DE BOMBA:',    readMetaVal('metaColumna'),    'DURACIÓN DE HORAS:',     readMetaVal('metaDuracion')],
        [11, 'N.º - NOMBRE DEL POZO:', readMetaVal('metaNombre'),       'TUBO DESCARGA:',       readMetaVal('metaDescarga'),   'GENERADOR:',             readMetaVal('metaGenerador')],
        [12, 'PERFORADO POR:',         readMetaVal('metaPerforadoPor'), 'ALTURA PIEZOMÉTRICA:', readMetaVal('metaAlturaPiez'), 'MOTOR SUMERGIBLE:',      readMetaVal('metaMotor')],
        [13, 'PROFUNDIDAD DEL POZO:',  readMetaVal('metaProfundidad'),  'NIVEL ESTÁTICO:',      readMetaVal('metaNivelEst'),   'TOTAL HORAS TRABAJADAS:', readMetaVal('metaTotalHoras')]
    ];

    metaRows.forEach(([r, l1, v1, l2, v2, l3, v3]) => {
        ws.mergeCells(`B${r}:C${r}`);
        ws.mergeCells(`E${r}:H${r}`);
        ws.mergeCells(`J${r}:L${r}`);

        const cells = [
            [1, l1, true], [2, v1, false],
            [4, l2, true], [5, v2, false],
            [9, l3, true], [10, v3, false]
        ];
        cells.forEach(([col, val, bold]) => {
            const cell = ws.getCell(r, col);
            cell.value = val;
            cell.font = { name: 'Arial', size: 9, bold, color: { argb: 'FF0F172A' } };
            cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
        });
        for (let col = 1; col <= 12; col++) applyThinBorder(ws.getCell(r, col));
        ws.getRow(r).height = 20;
    });

    // Bloques combinados (filas 14-15)
    ws.mergeCells('A14:E14');
    ws.mergeCells('F14:L14');
    ws.mergeCells('A15:E15');
    ws.mergeCells('F15:L15');

    ws.getCell('A14').value = `DESCRIPCIÓN LUGAR DE MEDIDA: ${readMetaVal('metaDescripcion')}`;
    ws.getCell('A15').value = `TIPO DE PERFORACIÓN Y MÉTODO: ${readMetaVal('metaTipoPerf')}`;
    [14, 15].forEach((r) => {
        const c = ws.getCell(r, 1);
        c.font = { name: 'Arial', size: 9, bold: true, color: { argb: 'FF0F172A' } };
        c.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
        for (let col = 1; col <= 12; col++) applyThinBorder(ws.getCell(r, col));
        ws.getRow(r).height = 20;
    });

    // Cabeceras duales (filas 16-17)
    ws.mergeCells('A16:E16');
    ws.mergeCells('F16:L16');
    const descHdr = ws.getCell('A16');
    descHdr.value = 'DESCENSO';
    descHdr.font = { name: 'Arial', size: 10, bold: true };
    descHdr.alignment = { horizontal: 'center', vertical: 'middle' };
    descHdr.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDBEAFE' } };

    const recHdr = ws.getCell('F16');
    recHdr.value = 'RECUPERACIÓN';
    recHdr.font = { name: 'Arial', size: 10, bold: true };
    recHdr.alignment = { horizontal: 'center', vertical: 'middle' };
    recHdr.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFDCFCE7' } };
    for (let col = 1; col <= 12; col++) applyThinBorder(ws.getCell(16, col));
    ws.getRow(16).height = 22;

    const headers = [
        'FECHA', 'HORA', 'TIEMPO DE BOMBEO (MIN)', 'DESCENSO (PIES)', 'ALTURA PIEZOMÉTRICA',
        'FECHA', 'HORA', 'TIEMPO DE RECUPERACIÓN (MINUTOS)', 'DEPRESIÓN RESIDUAL (PIES)',
        'RECUPERACIÓN (PIES)', '1/+1', 'OBSERVACIÓN'
    ];
    headers.forEach((h, idx) => {
        const cell = ws.getCell(17, idx + 1);
        cell.value = h;
        cell.font = { name: 'Arial', size: 8.5, bold: true };
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };
        applyThinBorder(cell);
    });
    ws.getRow(17).height = 34;

    // Datos de tabla (filas 18-72)
    const rowsData = getEnacalRowsData();
    ENACAL_EXPORT_SEQ.forEach((mins, idx) => {
        const r = 18 + idx;
        const rowVals = rowsData[idx] || [];
        const recFixed = ENACAL_RECOVERY_FIXED[idx] !== undefined ? ENACAL_RECOVERY_FIXED[idx] : '';
        const pumpMin = rowVals[2] !== '' && !Number.isNaN(Number(rowVals[2])) ? Number(rowVals[2]) : mins;

        const values = [
            rowVals[0] || '',
            rowVals[1] || '',
            pumpMin,
            rowVals[3] || '',
            rowVals[4] || '',
            rowVals[5] || '',
            rowVals[6] || '',
            recFixed,
            rowVals[8] || '',
            rowVals[9] || '',
            rowVals[10] || '',
            rowVals[11] || ''
        ];

        values.forEach((v, colIdx) => {
            const cell = ws.getCell(r, colIdx + 1);
            cell.value = v;
            cell.font = {
                name: 'Arial',
                size: 9,
                bold: colIdx === 2 || (colIdx === 7 && recFixed !== '')
            };
            cell.alignment = {
                horizontal: colIdx === 11 ? 'left' : 'center',
                vertical: 'middle',
                wrapText: true
            };
            applyThinBorder(cell);
        });
        ws.getRow(r).height = 19;
    });

    // Parámetros finales (L62:L65) y observaciones (A74:L74)
    const chemParams = [
        [62, 'CONDUCTIVIDAD:'],
        [63, 'TEMPERATURA:'],
        [64, 'PH:'],
        [65, 'TURBIDEZ:']
    ];
    chemParams.forEach(([r, label]) => {
        const cell = ws.getCell(r, 12);
        const existing = String(cell.value || '').trim();
        cell.value = existing ? `${label} ${existing}` : label;
        cell.font = { name: 'Arial', size: 9, bold: true };
        cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    });

    ws.mergeCells('A74:L74');
    const obsCell = ws.getCell('A74');
    obsCell.value = 'OBSERVACIONES:';
    obsCell.font = { name: 'Arial', size: 9, bold: true };
    obsCell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
    for (let col = 1; col <= 12; col++) applyThinBorder(ws.getCell(74, col));
    ws.getRow(74).height = 24;

    // Bordes del encabezado
    for (let r = 1; r <= 5; r++) {
        for (let c = 1; c <= 12; c++) applyThinBorder(ws.getCell(r, c));
    }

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
}

function exportToPDF() {
    if (!window.jspdf || !window.jspdf.jsPDF) return;

    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
    const { wellName, location } = readWellInfoSafe();
    const startLabel = readStartDateTimeSafe();
    const timerText = document.getElementById('timer')?.textContent?.trim() || '00:00:00';

    doc.setFontSize(12).text('ENACAL — GERENCIA DE CONSTRUCCIÓN DE POZOS', 36, 30);
    doc.setFontSize(10).text(
        `REGISTRO DE PRUEBA DE BOMBEO | Pozo: ${wellName || 'No especificado'} | Ubicación: ${location || 'No especificado'}`,
        36,
        46
    );
    doc.setFontSize(9).text(`Inicio: ${startLabel || 'No especificado'} | Cronómetro: ${timerText}`, 36, 60);

    doc.autoTable({
        startY: 70,
        margin: { left: 24, right: 24 },
        styles: { fontSize: 7, cellPadding: 3, halign: 'center', valign: 'middle' },
        head: [
            [
                { content: 'DESCENSO', colSpan: 5 },
                { content: 'RECUPERACIÓN', colSpan: 7 }
            ],
            [
                'FECHA',
                'HORA',
                'TIEMPO BOMBEO (MIN)',
                'DESCENSO (PIES)',
                'ALT. PIEZOMÉTRICA',
                'FECHA',
                'HORA',
                'TIEMPO RECUP. (MIN)',
                'DEPRESIÓN RESIDUAL',
                'RECUPERACIÓN (PIES)',
                '1/+1',
                'OBSERVACIÓN'
            ]
        ],
        body: getEnacalRowsData()
    });

    doc.save(`${getSafeFileName()}.pdf`);
}