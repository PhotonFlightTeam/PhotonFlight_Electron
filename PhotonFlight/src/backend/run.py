"""Entry point for the packaged backend.

PyInstaller compiles this into resources/run/main.exe, which main.js starts with no
arguments in packaged builds. Dev mode keeps using `python -m uvicorn app.main:app`.
"""
import uvicorn

from app.main import app

if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=8000)
