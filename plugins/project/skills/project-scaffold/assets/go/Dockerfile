ARG REGISTRY=docker.io
FROM ${REGISTRY}/golang:1.26 AS builder
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
ARG VERSION=dev
ARG TARGETOS
ARG TARGETARCH
RUN CGO_ENABLED=0 GOOS=${TARGETOS:-linux} GOARCH=${TARGETARCH:-amd64} \
    go build -trimpath -ldflags "-s -w -X main.version=${VERSION}" -o /out/server ./cmd/server

ARG DISTROLESS_REGISTRY=gcr.io
FROM ${DISTROLESS_REGISTRY}/distroless/static-debian12:nonroot
WORKDIR /app
COPY --from=builder /out/server /app/server
USER 1001:1001
ENTRYPOINT ["/app/server"]
