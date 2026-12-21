# server.py
import subprocess, tempfile, os
from fastapi import FastAPI
from pydantic import BaseModel
from fastapi.responses import FileResponse

from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

app = FastAPI()

class Code(BaseModel):
    source: str


app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],   # fine for local testing only
    allow_methods=["*"],
    allow_headers=["*"],
)


app.mount("/static", StaticFiles(directory="static"), name="static")

@app.get("/")
def home():
    return FileResponse("index.html")

@app.post("/run")
def run(code: Code):
    with tempfile.TemporaryDirectory() as d:
        path = os.path.join(d, "main.phyk")
        with open(path, "w") as f:
            f.write(code.source)
        try:
            r = subprocess.run(
                ["physika", path],   # same as your CLI command
                capture_output=True, text=True,
                timeout=10, cwd=d,
            )
            return {"stdout": r.stdout, "stderr": r.stderr}
        except subprocess.TimeoutExpired:
            return {"stdout": "", "stderr": "Timed out (10s limit)"}
    