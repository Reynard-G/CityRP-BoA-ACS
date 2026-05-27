FROM grafana/alloy:v1.7.5
COPY config.alloy /etc/alloy/config.alloy
EXPOSE 12345
CMD ["run", "--server.http.listen-addr=0.0.0.0:12345", "/etc/alloy/config.alloy"]
