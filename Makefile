# SPDX-License-Identifier: MIT

.PHONY: web desktop install check test build

PORT ?= 8080-8090

web: build
	./build/scripts/code-server.sh --host localhost --port "$(PORT)" --launch

desktop: build
	./build/scripts/code.sh

install:
	bun install --frozen-lockfile

check:
	bun run check
	bun run lint

test: build
	./build/scripts/test.sh $(ARGS)

build:
	bun run build
