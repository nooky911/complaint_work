FROM python:3.11-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    libpq-dev \
    tzdata \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt .
RUN python -m pip install --no-cache-dir --upgrade pip==26.3.1 setuptools==84.2.1 \
    && python -m pip install --no-cache-dir -r requirements.txt

COPY myapp/ ./myapp/
COPY scripts/ ./scripts/
COPY template_excel/ ./template_excel/

CMD ["uvicorn", "myapp.main:app", "--host", "0.0.0.0", "--port", "8000", "--timeout-graceful-shutdown", "10"]
