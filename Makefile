# SPDX-License-Identifier: MIT

.PHONY: web desktop install check test build

PM := $(shell node -p "require('./package.json').packageManager.split('@')[0]")
PORT ?= 8080-8090

web: build
	./build/scripts/code-server.sh --host localhost --port "$(PORT)" --launch

desktop: build
	./build/scripts/code.sh

install:
	$(PM) install --frozen-lockfile

check:
	$(PM) run typecheck-client
	$(PM) run oxlint

test: build
	./build/scripts/test.sh $(ARGS)

build:
	$(PM) run build-fast
