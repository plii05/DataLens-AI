FROM python:3.12-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY datalens datalens
COPY dist dist
COPY README.md README.en.md LICENSE CHANGELOG.md Dockerfile package.json requirements*.txt ./
COPY tests tests
COPY scripts scripts
COPY docs docs
RUN useradd --create-home datalens && install -d -o datalens -g datalens /home/datalens/.datalens-ai
USER datalens
EXPOSE 8000
CMD ["python", "-m", "uvicorn", "datalens.api:app", "--host", "0.0.0.0", "--port", "8000"]
