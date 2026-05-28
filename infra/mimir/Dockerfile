FROM timberio/vector:0.42.0-distroless-static AS vector

FROM grafana/mimir:3.0.6
USER root
COPY --from=vector /usr/local/bin/vector /usr/bin/vector
COPY --from=vector /var/lib/vector /var/lib/vector
COPY config.yaml /etc/mimir/config.yaml
COPY vector.toml /etc/vector/vector.toml
EXPOSE 9009 9095
ENTRYPOINT ["/usr/bin/vector"]
CMD ["--config", "/etc/vector/vector.toml"]
