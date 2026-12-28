FROM ubuntu:24.04
LABEL org.opencontainers.image.source="https://github.com/xLongLink/vswork"
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates git libatomic1 tini \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /workspace /home/ubuntu/.vswork-server \
    && chown ubuntu:ubuntu /workspace /home/ubuntu/.vswork-server
ARG TARGETARCH
ADD --link VSWork-server-linux-${TARGETARCH}.tar.gz /opt/
USER ubuntu
WORKDIR /workspace
VOLUME ["/workspace", "/home/ubuntu/.vswork-server"]
EXPOSE 8080
ENTRYPOINT ["/usr/bin/tini", "-g", "--", "/opt/vswork-server/bin/work-server", "--host", "0.0.0.0", "--port", "8080", "--default-folder", "/workspace"]
