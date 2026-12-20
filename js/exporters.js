function getSafeFileName() {
    const { wellName, location } = getWellInfo();
    const raw = [wellName, location].filter(Boolean).join('_') || 'prueba_bombeo';
    return raw.toLowerCase().replace(/[^a-z0-9_-]+/g, '_');
}

function exportToExcel() {
    const { wellName, location } = getWellInfo();
    const rows = [
        ['Nombre del Pozo', wellName || 'No especificado'],
        ['Ciudad / Departamento', location || 'No especificado'],
        ['Fecha y Hora de Inicio', getStartDateTimeLabel()],
        ['Tiempo Transcurrido', document.getElementById('timer').textContent],
        [],
        ['Hora', 'Tiempo (min)', 'Control', 'Lectura / Observación', 'Completado'],
        ...getCurrentRowsData().map((r) => [r.hora, r.minutos, r.tipo, r.lectura, r.completado ? 'Si' : 'No'])
    ];
    const ws = XLSX.utils.aoa_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Bombeo_24H');
    XLSX.writeFile(wb, `${getSafeFileName()}.xlsx`);
}

function exportToPDF() {
    const { jsPDF } = window.jspdf;
    const doc = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    const { wellName, location } = getWellInfo();
    doc.setFontSize(14).text(`Pozo: ${wellName || 'No especificado'}`, 40, 38);
    doc.setFontSize(11).text(`Ciudad / Departamento: ${location || 'No especificado'}`, 40, 56);
    doc.setFontSize(10).text(`Inicio: ${getStartDateTimeLabel()} | Cronómetro: ${document.getElementById('timer').textContent}`, 40, 74);
    doc.autoTable({
        startY: 88,
        head: [['Hora', 'Tiempo', 'Control', 'Lectura', 'Completado']],
        body: getCurrentRowsData().map((r) => [r.hora, `${r.minutos} min`, r.tipo, r.lectura || '-', r.completado ? 'Si' : 'No'])
    });
    doc.save(`${getSafeFileName()}.pdf`);
}