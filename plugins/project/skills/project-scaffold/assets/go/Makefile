GO ?= go
GOFLAGS ?=

.PHONY: fmt fmt-check vet build test test-race lint cover check build-server build-cli migrate-up migrate-down sqlc generate

fmt:            ## 就地格式化
	gofmt -w .

fmt-check:      ## CI/Gate：有未格式化文件即失败
	@out=$$(gofmt -l .); \
	if [ -n "$$out" ]; then echo "$$out"; echo "gofmt needed"; exit 1; fi

vet:
	$(GO) vet ./...

build:
	$(GO) build ./...

test:
	$(GO) test ./...

test-race:
	$(GO) test -race ./...

lint:           ## 项目有 golangci-lint 才保留此目标
	golangci-lint run ./...

cover:
	$(GO) test -race -coverprofile=coverage.out -coverpkg=./internal/...,./pkg/... ./...
	$(GO) tool cover -func=coverage.out | tail -1

check: fmt-check vet build test-race

VERSION ?= $(shell git describe --tags --always --dirty 2>/dev/null || echo dev)
COMMIT  ?= $(shell git rev-parse --short HEAD 2>/dev/null || echo unknown)
LDFLAGS := -X main.version=$(VERSION) -X main.commit=$(COMMIT)

build-server:
	$(GO) build -trimpath -ldflags "$(LDFLAGS)" -o bin/server ./cmd/server

build-cli:
	$(GO) build -trimpath -ldflags "$(LDFLAGS)" -o bin/cli ./cmd/cli

migrate-up:
	$(GO) run ./cmd/migrate up

migrate-down:
	$(GO) run ./cmd/migrate down

sqlc:
	$(GO) run github.com/sqlc-dev/sqlc/cmd/sqlc@vX.Y.Z generate

generate:
	$(GO) generate ./...
