# SPDX-License-Identifier: MIT

.PHONY: web desktop install check test build

PORT ?= 8080-8090

web:
	bun run --cwd src/server dev --host localhost --port "$(PORT)" --launch

desktop:
	bun run --cwd src/desktop dev $(ARGS)

install:
	bun run setup

check:
	bun run check
	bun run lint

test: build
	./build/scripts/test.sh $(ARGS)

build:
	bun run build
