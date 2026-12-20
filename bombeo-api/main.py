import os
from datetime import datetime
from typing import Any, Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

DATABASE_URL = os.environ.get("DATABASE_URL")
if not DATABASE_URL:
    raise RuntimeError("Falta la variable de entorno DATABASE_URL")

app = FastAPI(title="Bombeo 24H API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # Cuando tengas el dominio de tu PWA, cámbialo al origen exacto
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


def get_conn():
    return psycopg.connect(DATABASE_URL, row_factory=dict_row)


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