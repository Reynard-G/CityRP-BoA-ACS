FROM grafana/loki:3.4.3
USER root
COPY config.yaml /etc/loki/config.yaml
EXPOSE 3100
CMD ["-config.file=/etc/loki/config.yaml", "-config.expand-env=true"]
