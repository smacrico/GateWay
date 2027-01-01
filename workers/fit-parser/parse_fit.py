"""
GateWay Python 3.12+ .FIT Archive Parser Worker

Safely extracts original Garmin .ZIP/.FIT archives (read-only against data/raw/fit/),
enforces zip-bomb member limits, extracts device_info cutover markers, laps, and 1Hz
record metadata, and emits structured JSONL to stdout.

Requires:
  pip install fitdecode
"""

from __future__ import annotations

import hashlib
import io
import json
import sys
import zipfile
from pathlib import Path
from typing import Any

MAX_ZIP_MEMBER_BYTES = 50 * 1024 * 1024  # 50 MB decompression guard
PARSER_VERSION = "fit-parser-v1.0.0"


def _sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def parse_fit_zip(zip_path: Path) -> dict[str, Any]:
    if not zip_path.exists() or not zip_path.is_file():
        return {"status": "failed", "error": f"File not found: {zip_path.name}", "parser_version": PARSER_VERSION}

    raw_zip = zip_path.read_bytes()
    zip_sha = _sha256_bytes(raw_zip)

    # Validate ZIP magic header (PK) vs raw .FIT header
    fit_bytes: bytes | None = None
    if raw_zip[:2] == b"PK":
        try:
            with zipfile.ZipFile(io.BytesIO(raw_zip), "r") as zf:
                fit_members = [m for m in zf.infolist() if m.filename.lower().endswith(".fit")]
                if not fit_members:
                    return {
                        "status": "unsupported_format",
                        "zip_sha256": zip_sha,
                        "error": "ZIP archive contains no .fit member",
                        "parser_version": PARSER_VERSION,
                    }
                member = fit_members[0]
                if member.file_size > MAX_ZIP_MEMBER_BYTES:
                    return {
                        "status": "failed",
                        "zip_sha256": zip_sha,
                        "error": "FIT member exceeds safety decompression cap",
                        "parser_version": PARSER_VERSION,
                    }
                fit_bytes = zf.read(member)
        except zipfile.BadZipFile as exc:
            return {"status": "failed", "zip_sha256": zip_sha, "error": f"Corrupt ZIP: {exc}", "parser_version": PARSER_VERSION}
    elif len(raw_zip) >= 12 and raw_zip[8:12] == b".FIT":
        fit_bytes = raw_zip
    else:
        return {
            "status": "unsupported_format",
            "zip_sha256": zip_sha,
            "error": "Unrecognized archive header (neither PK zip nor .FIT)",
            "parser_version": PARSER_VERSION,
        }

    fit_sha = _sha256_bytes(fit_bytes)

    try:
        import fitdecode  # type: ignore[import-not-found]
    except ImportError:
        return {
            "status": "pending",
            "zip_sha256": zip_sha,
            "fit_sha256": fit_sha,
            "byte_length": len(fit_bytes),
            "note": "Install fitdecode (`pip install fitdecode`) to decode binary records.",
            "parser_version": PARSER_VERSION,
        }

    device_serial: str | None = None
    device_product: str | None = None
    software_version: str | None = None
    laps: list[dict[str, Any]] = []
    record_count = 0

    with fitdecode.FitReader(io.BytesIO(fit_bytes), check_crc=fitdecode.CrcCheck.ENABLED) as fit:
        for frame in fit:
            if not isinstance(frame, fitdecode.FitDataMessage):
                continue
            if frame.name == "device_info" and device_serial is None:
                device_serial = str(frame.get_value("serial_number", fallback="")) or None
                device_product = str(frame.get_value("product", fallback="")) or None
                sw = frame.get_value("software_version", fallback=None)
                software_version = str(sw) if sw is not None else None
            elif frame.name == "lap":
                laps.append(
                    {
                        "lap_index": len(laps),
                        "start_time_utc": str(frame.get_value("start_time", fallback="")) or None,
                        "distance_m": frame.get_value("total_distance", fallback=None),
                        "duration_sec": frame.get_value("total_elapsed_time", fallback=None),
                        "avg_speed_mps": frame.get_value("avg_speed", fallback=None),
                        "avg_hr_bpm": frame.get_value("avg_heart_rate", fallback=None),
                        "max_hr_bpm": frame.get_value("max_heart_rate", fallback=None),
                        "avg_cadence_spm": frame.get_value("avg_running_cadence", fallback=None),
                        "avg_power_w": frame.get_value("avg_power", fallback=None),
                        "elevation_gain_m": frame.get_value("total_ascent", fallback=None),
                        "lap_trigger": str(frame.get_value("lap_trigger", fallback="")) or None,
                    }
                )
            elif frame.name == "record":
                record_count += 1

    return {
        "status": "parsed",
        "zip_sha256": zip_sha,
        "fit_sha256": fit_sha,
        "byte_length": len(fit_bytes),
        "device_serial": device_serial,
        "device_product": device_product,
        "software_version": software_version,
        "record_count": record_count,
        "laps": laps,
        "parser_version": PARSER_VERSION,
    }


def main() -> None:
    if len(sys.argv) < 2:
        print(json.dumps({"error": "Usage: python parse_fit.py <path-to-archive.zip|.fit>"}))
        sys.exit(2)
    result = parse_fit_zip(Path(sys.argv[1]))
    print(json.dumps(result))


if __name__ == "__main__":
    main()
