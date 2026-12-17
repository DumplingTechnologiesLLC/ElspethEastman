FROM mcr.microsoft.com/playwright:v1.65.1-noble@sha256:1507cbfc550a63a6b7396791ca4f00df17beb56342d2447b3f106c306f525579
# Use the browser image's installed Python without upgrading system packages.
COPY --from=ghcr.io/astral-sh/uv:0.13.16@sha256:492bbd8e3e2c99944a4c1d7b27710e89394d969552b744997797029223094c09 /uv /usr/local/bin/uv
RUN uv venv --no-cache --seed --python /usr/bin/python3 /opt/poetry \
    && /opt/poetry/bin/pip install --no-cache-dir poetry==2.5.1 \
    && uv venv --no-cache --seed --python /usr/bin/python3 /opt/e2e-python
WORKDIR /app
COPY pyproject.toml poetry.lock ./
RUN VIRTUAL_ENV=/opt/e2e-python POETRY_VIRTUALENVS_CREATE=false /opt/poetry/bin/poetry sync --only main
ENV E2E_PYTHON=/opt/e2e-python/bin/python
