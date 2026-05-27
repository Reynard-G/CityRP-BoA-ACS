FROM grafana/loki:3.7.2
USER root
COPY config.yaml /etc/loki/config.yaml
EXPOSE 3100
CMD ["-config.file=/etc/loki/config.yaml", "-config.expand-env=true"]
