FROM golang:1.23-alpine AS base
WORKDIR /src
COPY go.mod ./
COPY *.go ./
RUN go mod tidy

# CI: gofmt check, go vet and unit tests.
FROM base AS test
RUN test -z "$(gofmt -l .)" && go vet ./... && go test ./...

FROM base AS build
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/server .

FROM alpine:3.20 AS runtime
RUN adduser -S -u 10001 app
COPY --from=build /out/server /server
USER app
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --retries=10 --start-period=15s CMD wget -qO- http://127.0.0.1:8080/health || exit 1
CMD ["/server"]
