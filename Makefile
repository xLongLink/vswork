# SPDX-License-Identifier: MIT

.PHONY: web desktop install check test build

PORT ?= 8080-8090

web:
	bun run --cwd api/server dev --host localhost --port "$(PORT)" --launch

desktop:
	bun run --cwd web/desktop dev $(ARGS)

install:
	bun run setup

check:
	bun run check
	bun run lint

test: build
	bun run test:electron $(ARGS)

build:
	bun run build
