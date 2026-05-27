FROM grafana/loki:3.4.3
USER root
RUN mkdir -p /data/loki && chown -R 10001:10001 /data
USER 10001
COPY config.yaml /etc/loki/config.yaml
EXPOSE 3100
CMD ["-config.file=/etc/loki/config.yaml", "-config.expand-env=true"]
