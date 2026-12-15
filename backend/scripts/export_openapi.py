"""Exports the FastAPI OpenAPI schema to backend/openapi.json for Orval code generation."""

from __future__ import annotations

import json
from pathlib import Path

from vulnscanner_api.app import create_app


def main() -> None:
    app = create_app()
    schema = app.openapi()
    out_path = Path(__file__).resolve().parents[1] / "openapi.json"
    out_path.write_text(json.dumps(schema, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote OpenAPI schema to {out_path}")


if __name__ == "__main__":
    main()
