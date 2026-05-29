FROM timberio/vector:0.55.0-distroless-static AS vector

FROM grafana/grafana:13.0.1-security-01
USER root
COPY --from=vector /usr/local/bin/vector /usr/bin/vector
COPY provisioning/datasources/datasources.yaml /etc/grafana/provisioning/datasources/datasources.yaml
COPY provisioning/dashboards/dashboards.yaml /etc/grafana/provisioning/dashboards/dashboards.yaml
COPY dashboards/ /etc/grafana/dashboards/
COPY vector.toml /etc/vector/vector.toml
RUN mkdir -p /var/lib/vector && chown -R grafana:root /var/lib/vector
EXPOSE 3000
ENTRYPOINT ["/usr/bin/vector"]
CMD ["--config", "/etc/vector/vector.toml"]
