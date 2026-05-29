FROM grafana/alloy:v1.16.1
COPY config.alloy /etc/alloy/config.alloy
COPY postgres_queries.yaml /etc/alloy/postgres_queries.yaml
EXPOSE 12345 4317 4318
CMD ["run", "--server.http.listen-addr=0.0.0.0:12345", "/etc/alloy/config.alloy"]
