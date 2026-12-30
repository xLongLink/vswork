# SPDX-License-Identifier: MIT

.PHONY: web api install install-web install-api contract check test build clean

export WORKSPACE ?= $(CURDIR)

web: install-web
	bun run --cwd web dev

api: install-api
	LIFECYCLE="$${LIFECYCLE:-managed}" bun api/src/server.ts "$$WORKSPACE"

install: install-web install-api

install-web:
	bun install --cwd web --frozen-lockfile

install-api:
	bun install --cwd api --frozen-lockfile

contract: install-api
	bun run --cwd api contract
	cp api/src/protocol.d.ts web/src/protocol.d.ts
	bun api/build/validators.ts

check: install
	bun run --cwd api check
	bun run --cwd web check

test: install
	bun run --cwd api test
	bun run --cwd web test

build: install
	bun run --cwd api build
	bun run --cwd web build

clean:
	rm -rf api/dist web/dist web/.build
