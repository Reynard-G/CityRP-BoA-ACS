FROM grafana/mimir:3.0.6
USER root
COPY config.yaml /etc/mimir/config.yaml
EXPOSE 9009 9095
CMD ["-config.file=/etc/mimir/config.yaml", "-config.expand-env=true"]
