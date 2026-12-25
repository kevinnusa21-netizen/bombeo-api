import io
import os
import shutil
import subprocess
import tempfile
from datetime import datetime
from pathlib import Path
from typing import Any, Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel, Field
import openpyxl
from openpyxl.drawing.image import Image as XLImage
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

DATABASE_URL = os.environ.get("DATABASE_URL")
if not DATABASE_URL:
    raise RuntimeError("Falta la variable de entorno DATABASE_URL")

BASE_DIR = Path(__file__).resolve().parent
ASSETS_DIR = BASE_DIR / "assets"
LOGO_ENACAL_PATH = ASSETS_DIR / "logo_enacal.png"
LOGO_GOBIERNO_PATH = ASSETS_DIR / "logo_gobierno.png"

DESCENSO_SEQ = [
    0, 1, 2, 3, 4, 5, 7, 8, 9, 10,
    12, 14, 16, 18, 20, 25, 35, 40, 45, 50, 50,
    70, 80, 90, 100, 110, 120,
    140, 160, 180, 200, 220, 240, 270, 330, 360,
    420, 480, 540, 600, 720, 960, 1080, 1200, 1320,
    1440, 1560, 1680,
]

RECUPERACION_SEQ = [
    0, 1, 2, 3, 4, 5, 7, 8, 9, 10,
    12, 14, 16, 18, 20, 25, 35, 40, 45, 50, 55,
    70, 80, 90, 100, 110, 120,
]

OBS_WATER_QUALITY = {
    45: "CONDUCTIVIDAD:",
    46: "TEMPERATURA:",
    47: "PH:",
    48: "TURBIDEZ:",
}

app = FastAPI(title="Bombeo 24H API", version="1.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ReadingIn(BaseModel):
    minute_mark: int = Field(..., ge=0, le=1800)
    reading_text: str = Field(..., min_length=1)


class TestCreateIn(BaseModel):
    well_name: str = Field(..., min_length=1)
    location: str = Field(..., min_length=1)
    started_at: Optional[datetime] = None
    elapsed_seconds: int = Field(0, ge=0)
    auto_finished: bool = False
    readings: list[ReadingIn] = Field(default_factory=list)
    meta: dict[str, Any] = Field(default_factory=dict)
    tableRows: list[dict[str, Any]] = Field(default_factory=list)


class SessionUpsertIn(BaseModel):
    device_key: str = Field(..., min_length=1)
    payload_json: dict[str, Any]


class EnacalExportIn(BaseModel):
    metadata: dict[str, Any] = Field(default_factory=dict)
    rows: list[list[Any]] = Field(default_factory=list)
    single_desc_date_only: bool = True
    clear_recovery_datetime: bool = True
    clear_recovery_calc_and_water_obs: bool = True


def get_conn():
    return psycopg.connect(DATABASE_URL, row_factory=dict_row)


def _to_num_or_text(val: Any):
    if val is None:
        return ""
    s = str(val).strip()
    if s == "":
        return ""
    try:
        return float(s)
    except (TypeError, ValueError):
        return s


def build_enacal_xlsx_bytes(
    metadata: dict[str, Any],
    rows: list[list[Any]],
    single_desc_date_only: bool = True,
    clear_recovery_datetime: bool = True,
    clear_recovery_calc_and_water_obs: bool = True,
) -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Registro ENACAL"

    ws.page_setup.orientation = ws.ORIENTATION_PORTRAIT
    ws.page_setup.paperSize = ws.PAPERSIZE_LETTER
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 1
    ws.views.sheetView[0].showGridLines = False

    ws.page_margins.left = 0.25
    ws.page_margins.right = 0.25
    ws.page_margins.top = 0.25
    ws.page_margins.bottom = 0.25
    ws.page_margins.header = 0.1
    ws.page_margins.footer = 0.1

    thin_gray = Side(border_style="thin", color="4B5563")
    med_black = Side(border_style="medium", color="1F2937")
    white_fill = PatternFill("solid", fgColor="FFFFFF")
    header_fill = PatternFill("solid", fgColor="F9FAFB")
    bottom_line = Border(bottom=thin_gray)

    col_widths = {
        1: 11.5, 2: 8.5, 3: 13.5, 4: 12.0, 5: 13.5, 6: 11.5,
        7: 8.5, 8: 15.0, 9: 13.5, 10: 13.5, 11: 8.5, 12: 26.0,
    }
    for c, cw in col_widths.items():
        ws.column_dimensions[get_column_letter(c)].width = cw

    for r in range(1, 6):
        for c in range(1, 13):
            ws.cell(r, c).fill = white_fill

    ws.row_dimensions[1].height = 17
    ws.row_dimensions[2].height = 15
    ws.row_dimensions[3].height = 15
    ws.row_dimensions[4].height = 15
    ws.row_dimensions[5].height = 18

    titles = [
        ("C1:J1", "EMPRESA NICARAGÜENSE DE ACUEDUCTOS Y ALCANTARILLADOS SANITARIO", 11),
        ("C2:J2", "ENACAL", 10.5),
        ("C3:J3", "GERENCIA DE CONSTRUCCIÓN DE POZOS", 10.5),
        ("C4:J4", "REGISTRO DE PRUEBA DE BOMBEO", 10.5),
    ]
    for rng, text, sz in titles:
        ws.merge_cells(rng)
        cell = ws[rng.split(":")[0]]
        cell.value = text
        cell.font = Font(name="Times New Roman", size=sz, bold=True, color="000000")
        cell.alignment = Alignment(horizontal="center", vertical="center")

    pozo = str(metadata.get("pozo_de") or "").strip()
    explot = str(metadata.get("explotacion") or "").strip()

    ws.merge_cells("A5:E5")
    ws["A5"] = f"POZO DE: {pozo or '____________________________________'}"
    ws["A5"].font = Font(name="Times New Roman", size=9.5, bold=True)
    ws["A5"].alignment = Alignment(horizontal="center", vertical="center")

    ws.merge_cells("F5:L5")
    ws["F5"] = f"EXPLOTACIÓN: {explot or '________________________________'}"
    ws["F5"].font = Font(name="Times New Roman", size=9.5, bold=True)
    ws["F5"].alignment = Alignment(horizontal="left", vertical="center", indent=1)

    if LOGO_ENACAL_PATH.exists():
        img_l = XLImage(str(LOGO_ENACAL_PATH))
        img_l.width = 128
        img_l.height = 46
        ws.add_image(img_l, "A1")

    if LOGO_GOBIERNO_PATH.exists():
        img_r = XLImage(str(LOGO_GOBIERNO_PATH))
        img_r.width = 152
        img_r.height = 48
        ws.add_image(img_r, "K1")

    meta_rows = [
        ("FECHA", metadata.get("fecha", ""), "REJILLA DE", metadata.get("rejilla_desde", ""), "A", "CAUDAL PROMEDIO", metadata.get("caudal_promedio", "")),
        ("LOCALIDAD", metadata.get("localidad", ""), "", metadata.get("rejilla_hasta", ""), "A", "HORA DE INICIO", metadata.get("hora_inicio", "")),
        ("MUNICIPIO", metadata.get("municipio", ""), "UNIDAD IMPULSADORA:", metadata.get("unidad_impulsora", ""), "", "HORA DE FIN:", metadata.get("hora_fin", "")),
        ("N.° - NOMBRE DEL POZO", metadata.get("nombre_pozo", ""), "N.° DE ETAPAS:", metadata.get("etapas", ""), "", "DURACIÓN DE HORAS:", metadata.get("duracion_horas", "")),
        ("PERFORADO POR", metadata.get("perforado_por", ""), "COLUMNA DE BOMBA", metadata.get("columna_bomba", ""), "", "GENERADOR:", metadata.get("generador", "")),
        ("Ø DE POZO", metadata.get("diametro_pozo", ""), "Ø TUBO DESCARGA", metadata.get("tubo_descarga", ""), "", "MOTOR SUMERGIBLE:", metadata.get("motor_sumergible", "")),
        ("PROFUNDIDAD DE POZO", metadata.get("profundidad_pozo", ""), "ALTURA PIEZOMÉTRICA", metadata.get("altura_piezometrica", ""), "", "TOTAL HORAS TRABAJADAS", metadata.get("total_horas", "")),
        ("NIVEL ESTÁTICO", metadata.get("nivel_estatico", ""), "", "", "", "", ""),
        ("DESCRIPCIÓN LUGAR DE MEDIDA:", metadata.get("descripcion_lugar", ""), "", "", "", "", ""),
        ("TIPO DE PERFORACIÓN Y MÉTODO", metadata.get("tipo_perforacion", ""), "", "", "", "", ""),
    ]

    for idx, (l1, v1, l2, v2, sep_a, l3, v3) in enumerate(meta_rows, start=6):
        ws.row_dimensions[idx].height = 15.5
        ws.merge_cells(start_row=idx, start_column=1, end_row=idx, end_column=2)
        ws.merge_cells(start_row=idx, start_column=3, end_row=idx, end_column=4)
        c_l1 = ws.cell(idx, 1, l1)
        c_l1.font = Font(name="Times New Roman", size=8.5, bold=True)
        c_l1.alignment = Alignment(horizontal="left", vertical="center")
        if v1:
            ws.cell(idx, 3, str(v1)).font = Font(name="Times New Roman", size=8.5)
        for cc in (3, 4):
            ws.cell(idx, cc).border = bottom_line

        ws.merge_cells(start_row=idx, start_column=5, end_row=idx, end_column=6)
        c_l2 = ws.cell(idx, 5, l2)
        c_l2.font = Font(name="Times New Roman", size=8.5, bold=True)
        c_l2.alignment = Alignment(horizontal="left", vertical="center")
        if sep_a == "A":
            ws.cell(idx, 7, str(v2) if v2 else "_____").alignment = Alignment(horizontal="center", vertical="center")
            ws.cell(idx, 8, "A").font = Font(name="Times New Roman", size=8.5, bold=True)
            ws.cell(idx, 8).alignment = Alignment(horizontal="center", vertical="center")
            ws.cell(idx, 9).border = bottom_line
        elif l2:
            if v2:
                ws.cell(idx, 7, str(v2)).font = Font(name="Times New Roman", size=8.5)
            for cc in (7, 8, 9):
                ws.cell(idx, cc).border = bottom_line

        ws.merge_cells(start_row=idx, start_column=10, end_row=idx, end_column=11)
        c_l3 = ws.cell(idx, 10, l3)
        c_l3.font = Font(name="Times New Roman", size=8.5, bold=True)
        c_l3.alignment = Alignment(horizontal="left", vertical="center")
        if l3:
            if v3:
                ws.cell(idx, 12, str(v3)).font = Font(name="Times New Roman", size=8.5)
            ws.cell(idx, 12).border = bottom_line

    for r in range(1, 16):
        ws.cell(r, 1).border = Border(
            left=med_black,
            top=med_black if r == 1 else ws.cell(r, 1).border.top,
            bottom=med_black if r == 15 else ws.cell(r, 1).border.bottom,
            right=ws.cell(r, 1).border.right,
        )
        ws.cell(r, 12).border = Border(
            right=med_black,
            top=med_black if r == 1 else ws.cell(r, 12).border.top,
            bottom=med_black if r == 15 else ws.cell(r, 12).border.bottom,
            left=ws.cell(r, 12).border.left,
        )
    for c in range(1, 13):
        ws.cell(1, c).border = Border(
            top=med_black, left=ws.cell(1, c).border.left,
            right=ws.cell(1, c).border.right, bottom=ws.cell(1, c).border.bottom,
        )
        ws.cell(15, c).border = Border(
            bottom=med_black, left=ws.cell(15, c).border.left,
            right=ws.cell(15, c).border.right, top=ws.cell(15, c).border.top,
        )

    ws.merge_cells("A16:E16")
    ws["A16"] = "DESCENSO"
    ws.merge_cells("F16:L16")
    ws["F16"] = "RECUPERACIÓN"
    ws.row_dimensions[16].height = 17
    for c in range(1, 13):
        cell = ws.cell(16, c)
        cell.font = Font(name="Times New Roman", size=9.5, bold=True)
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center", vertical="center")
        cell.border = Border(
            left=med_black if c in (1, 6) else thin_gray,
            right=med_black if c in (5, 12) else thin_gray,
            top=med_black, bottom=thin_gray,
        )

    headers_r17 = [
        "FECHA", "HORA", "TIEMPO DE\nBOMBEO\n(MIN)", "DESCENSO\n(PIES)", "ALTURA\nPIEZOMÉ-\nTRICA",
        "FECHA", "HORA", "TIEMPO DE\nRECUPERACIÓN\n(MINUTOS)", "DEPRESIÓN\nRESIDUAL\n(PIES)",
        "RECUPERA-\nCIÓN (PIES)", "1/+1", "OBSERVACIÓN",
    ]
    ws.row_dimensions[17].height = 36
    for c, h in enumerate(headers_r17, start=1):
        cell = ws.cell(17, c, h)
        cell.font = Font(name="Times New Roman", size=8, bold=True)
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = Border(
            left=med_black if c in (1, 6) else thin_gray,
            right=med_black if c in (5, 12) else thin_gray,
            top=thin_gray, bottom=med_black,
        )

    start_row = 18
    total_rows = len(DESCENSO_SEQ)
    for i, desc_min in enumerate(DESCENSO_SEQ):
        r = start_row + i
        ws.row_dimensions[r].height = 14.5
        row_vals = rows[i] if i < len(rows) else []

        def _get(idx: int) -> Any:
            return row_vals[idx] if idx < len(row_vals) else ""

        desc_date = (_get(0) or "") if (not single_desc_date_only or i == 0) else ""
        c1 = ws.cell(r, 1, desc_date)
        if isinstance(desc_date, (int, float)) or (isinstance(desc_date, str) and "/" in desc_date):
            c1.number_format = "DD/MM/YYYY"

        desc_time = str(_get(1) or "").strip()
        c2 = ws.cell(r, 2, desc_time)
        if ":" in desc_time and "m." not in desc_time.lower():
            c2.number_format = "HH:MM"

        c3 = ws.cell(r, 3, desc_min)
        c3.number_format = "0"

        v4 = _to_num_or_text(_get(3))
        c4 = ws.cell(r, 4, v4)
        if isinstance(v4, (int, float)):
            c4.number_format = "0.00"

        v5 = _to_num_or_text(_get(4))
        c5 = ws.cell(r, 5, v5)
        if isinstance(v5, (int, float)):
            c5.number_format = "0.00"

        rec_date = "" if clear_recovery_datetime else str(_get(5) or "").strip()
        c6 = ws.cell(r, 6, rec_date)
        if "/" in rec_date:
            c6.number_format = "DD/MM/YYYY"

        rec_time = "" if clear_recovery_datetime else str(_get(6) or "").strip()
        c7 = ws.cell(r, 7, rec_time)
        if ":" in rec_time and "m." not in rec_time.lower():
            c7.number_format = "HH:MM"

        v8_raw = _to_num_or_text(_get(7))
        if v8_raw != "":
            c8 = ws.cell(r, 8, v8_raw)
            if isinstance(v8_raw, (int, float)):
                c8.number_format = "0"
        elif not clear_recovery_calc_and_water_obs and i < len(RECUPERACION_SEQ):
            c8 = ws.cell(r, 8, RECUPERACION_SEQ[i])
            c8.number_format = "0"
        else:
            c8 = ws.cell(r, 8, "")

        v9 = _to_num_or_text(_get(8))
        c9 = ws.cell(r, 9, v9)
        if isinstance(v9, (int, float)):
            c9.number_format = "0.00"

        v10_raw = _to_num_or_text(_get(9))
        if isinstance(v10_raw, str) and v10_raw != "":
            c10 = ws.cell(r, 10, v10_raw)
        else:
            c10 = ws.cell(r, 10, f'=IF(AND(ISNUMBER(D{r}),ISNUMBER(I{r})),D{r}-I{r},"")')
            c10.number_format = "0.00"

        v11_raw = _to_num_or_text(_get(10))
        if v11_raw != "":
            c11 = ws.cell(r, 11, v11_raw)
            if isinstance(v11_raw, (int, float)):
                c11.number_format = "0.00"
        elif clear_recovery_calc_and_water_obs:
            c11 = ws.cell(r, 11, "")
        else:
            c11 = ws.cell(r, 11, f'=IF(AND(ISNUMBER(C{r}),ISNUMBER(H{r}),H{r}>0),(C{r}+H{r})/H{r},"")')
            c11.number_format = "0.00"

        existing_obs = str(_get(11) or "").strip()
        water_label = None if clear_recovery_calc_and_water_obs else OBS_WATER_QUALITY.get(r)
        obs_val = f"{water_label} {existing_obs}".strip() if water_label else existing_obs
        c12 = ws.cell(r, 12, obs_val)
        c12.font = Font(
            name="Times New Roman" if water_label else "Calibri",
            size=7.5 if water_label else 8.5,
            bold=bool(water_label),
        )
        c12.alignment = Alignment(horizontal="left", vertical="center", indent=1)

        is_last = i == total_rows - 1
        for c in range(1, 13):
            cell = ws.cell(r, c)
            cell.border = Border(
                left=med_black if c in (1, 6) else thin_gray,
                right=med_black if c in (5, 12) else thin_gray,
                top=thin_gray,
                bottom=med_black if is_last else thin_gray,
            )
            if c in (1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11):
                cell.font = Font(name="Calibri", size=8.5)
                cell.alignment = Alignment(horizontal="center", vertical="center")

    obs_row = start_row + total_rows
    ws.merge_cells(start_row=obs_row, start_column=1, end_row=obs_row, end_column=12)
    obs_text = str(metadata.get("observaciones") or "").strip()
    obs_cell = ws.cell(obs_row, 1, f"OBSERVACIONES : {obs_text}".strip())
    obs_cell.font = Font(name="Times New Roman", size=8.5, bold=True)
    obs_cell.alignment = Alignment(horizontal="left", vertical="center", indent=1)
    ws.row_dimensions[obs_row].height = 20
    for c in range(1, 13):
        ws.cell(obs_row, c).border = Border(
            top=med_black,
            bottom=med_black,
            left=med_black if c == 1 else thin_gray,
            right=med_black if c == 12 else thin_gray,
        )

    out = io.BytesIO()
    wb.save(out)
    return out.getvalue()


def xlsx_bytes_to_pdf_bytes(xlsx_bytes: bytes) -> bytes:
    soffice = shutil.which("soffice") or shutil.which("libreoffice")
    if not soffice:
        raise HTTPException(
            status_code=503,
            detail="LibreOffice no está instalado en el servidor para convertir el .xlsx a PDF idéntico.",
        )

    with tempfile.TemporaryDirectory() as tmpdir:
        tmp_path = Path(tmpdir)
        xlsx_path = tmp_path / "enacal.xlsx"
        pdf_path = tmp_path / "enacal.pdf"
        xlsx_path.write_bytes(xlsx_bytes)

        proc = subprocess.run(
            [soffice, "--headless", "--convert-to", "pdf", "--outdir", str(tmp_path), str(xlsx_path)],
            capture_output=True,
            text=True,
            timeout=60,
        )
        if proc.returncode != 0 or not pdf_path.exists():
            raise HTTPException(status_code=500, detail=f"Error convirtiendo a PDF: {proc.stderr}")

        return pdf_path.read_bytes()


@app.post("/api/export/enacal/excel")
def export_enacal_excel(body: EnacalExportIn):
    xlsx_bytes = build_enacal_xlsx_bytes(
        body.metadata,
        body.rows,
        single_desc_date_only=body.single_desc_date_only,
        clear_recovery_datetime=body.clear_recovery_datetime,
        clear_recovery_calc_and_water_obs=body.clear_recovery_calc_and_water_obs,
    )
    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="registro_enacal.xlsx"'},
    )


@app.post("/api/export/enacal/pdf")
def export_enacal_pdf(body: EnacalExportIn):
    xlsx_bytes = build_enacal_xlsx_bytes(
        body.metadata,
        body.rows,
        single_desc_date_only=body.single_desc_date_only,
        clear_recovery_datetime=body.clear_recovery_datetime,
        clear_recovery_calc_and_water_obs=body.clear_recovery_calc_and_water_obs,
    )
    pdf_bytes = xlsx_bytes_to_pdf_bytes(xlsx_bytes)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": 'attachment; filename="registro_enacal.pdf"'},
    )


@app.get("/health")
def health():
    with get_conn() as conn:
        conn.execute("SELECT 1")
    return {"status": "ok", "database": "bombeo_24h"}


@app.get("/tests")
def list_tests(limit: int = 50):
    with get_conn() as conn:
        tests = conn.execute(
            """
            SELECT
                id,
                well_name,
                location,
                started_at,
                elapsed_seconds,
                auto_finished,
                created_at,
                meta_json AS meta,
                table_rows_json AS "tableRows"
            FROM pumping_tests
            ORDER BY created_at DESC
            LIMIT %s
            """,
            (limit,),
        ).fetchall()
    return {"tests": tests}


@app.post("/tests", status_code=201)
def create_test(body: TestCreateIn):
    with get_conn() as conn:
        row = conn.execute(
            """
            INSERT INTO pumping_tests (
                well_name,
                location,
                started_at,
                elapsed_seconds,
                auto_finished,
                meta_json,
                table_rows_json
            )
            VALUES (%s, %s, %s, %s, %s, %s::jsonb, %s::jsonb)
            RETURNING
                id,
                well_name,
                location,
                started_at,
                elapsed_seconds,
                auto_finished,
                created_at,
                meta_json AS meta,
                table_rows_json AS "tableRows"
            """,
            (
                body.well_name.strip(),
                body.location.strip(),
                body.started_at,
                body.elapsed_seconds,
                body.auto_finished,
                Jsonb(body.meta),
                Jsonb(body.tableRows),
            ),
        ).fetchone()

        for r in body.readings:
            conn.execute(
                """
                INSERT INTO milestone_readings (test_id, minute_mark, reading_text)
                VALUES (%s, %s, %s)
                ON CONFLICT (test_id, minute_mark)
                DO UPDATE SET reading_text = EXCLUDED.reading_text, recorded_at = NOW()
                """,
                (row["id"], r.minute_mark, r.reading_text.strip()),
            )
        conn.commit()
    return {"test": row}


@app.put("/sessions")
def upsert_session(body: SessionUpsertIn):
    with get_conn() as conn:
        row = conn.execute(
            """
            INSERT INTO active_sessions (device_key, payload_json, updated_at)
            VALUES (%s, %s::jsonb, NOW())
            ON CONFLICT (device_key)
            DO UPDATE SET payload_json = EXCLUDED.payload_json, updated_at = NOW()
            RETURNING device_key, updated_at
            """,
            (body.device_key.strip(), Jsonb(body.payload_json)),
        ).fetchone()
        conn.commit()
    return {"session": row}


@app.get("/sessions/{device_key}")
def get_session(device_key: str):
    with get_conn() as conn:
        row = conn.execute(
            "SELECT device_key, payload_json, updated_at FROM active_sessions WHERE device_key = %s",
            (device_key,),
        ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Sesión no encontrada")
    return row