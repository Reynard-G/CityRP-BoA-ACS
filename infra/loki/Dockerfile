FROM timberio/vector:0.42.0-distroless-static AS vector

FROM grafana/loki:3.7.2
USER root
COPY --from=vector /usr/local/bin/vector /usr/bin/vector
COPY config.yaml /etc/loki/config.yaml
COPY vector.toml /etc/vector/vector.toml
RUN mkdir -p /var/lib/vector
EXPOSE 3100
ENTRYPOINT ["/usr/bin/vector"]
CMD ["--config", "/etc/vector/vector.toml"]
