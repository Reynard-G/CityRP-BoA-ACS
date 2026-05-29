FROM timberio/vector:0.55.0-distroless-static AS vector

FROM grafana/grafana-image-renderer:v5.8.8
USER root
COPY --from=vector /usr/local/bin/vector /usr/bin/vector
COPY vector.toml /etc/vector/vector.toml
RUN mkdir -p /var/lib/vector && chown -R 65532:0 /var/lib/vector
USER 65532
EXPOSE 8081
ENTRYPOINT ["/usr/bin/vector"]
CMD ["--config", "/etc/vector/vector.toml"]
