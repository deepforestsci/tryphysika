FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    MPLBACKEND=Agg \
    MPLCONFIGDIR=/opt/mpl \
    PYTHONPATH=/opt/physika

WORKDIR /app

RUN pip install torch==2.16.0 --index-url https://download.pytorch.org/whl/cpu
COPY requirements.txt .
RUN pip install -r requirements.txt

# Physika runs from a source checkout: its wheel omits packages that have no
# __init__.py (physika.core, physika.utils.cic_utils) and the std/*.phyk files.
# CI passes the latest commit of Physika's main; this default is for local builds.
ARG PHYSIKA_REF=9a91767fca124ac37a26bae71ff982a737935f5c
ADD https://github.com/deepforestsci/physika/archive/${PHYSIKA_REF}.tar.gz /tmp/physika.tar.gz
# The editable install only adds dependencies that requirements.txt lacks.
# The root filesystem is read-only at runtime, so generate the parser tables,
# matplotlib font cache and bytecode now.
RUN mkdir -p /opt/physika /opt/mpl \
    && tar -xzf /tmp/physika.tar.gz -C /opt/physika --strip-components=1 \
    && rm /tmp/physika.tar.gz \
    && pip install -e /opt/physika \
    && python -m physika.execute /opt/physika/examples/example_strings.phyk >/dev/null \
    && python -c "import matplotlib.pyplot" \
    && python -m compileall -q /opt/physika/physika \
    && chmod -R a+rX /opt/physika /opt/mpl

COPY samples /tmp/samples
RUN python /tmp/samples/build.py /opt/physika samples.json \
    && python /tmp/samples/symbols.py symbols.json
COPY sandbox ./sandbox
COPY server.py ./
ENV PHYSIKA_REF=${PHYSIKA_REF}

# Starts as root only so it can drop each program to its own unprivileged uid.
# deploy/compose.yaml strips every capability not needed for that.
EXPOSE 8000
CMD ["uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8000"]
