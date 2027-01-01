.DEFAULT_GOAL := help
BIN := node_modules/.bin
VERSION = $(shell node -p "require('./package.json').version")

.PHONY: help install browser build watch test e2e typecheck lint format format-check check package policies clean

help: ## Show this list
	@grep -E '^[a-z0-9-]+:.*## ' $(MAKEFILE_LIST) | awk -F ':.*## ' '{printf "  make %-13s %s\n", $$1, $$2}'

node_modules: package.json package-lock.json
	npm ci
	@touch node_modules

install: node_modules browser ## Install packages and the test browser

browser: node_modules
	$(BIN)/playwright install chromium

build: node_modules ## Build the extension into dist/
	node scripts/build.mjs

watch: node_modules ## Rebuild on every change
	node scripts/build.mjs --watch

test: node_modules ## Run unit tests
	$(BIN)/vitest run

e2e: build ## Run tests in a real browser
	$(BIN)/playwright test

typecheck: node_modules ## Check types
	$(BIN)/tsc

lint: node_modules ## Check code rules
	$(BIN)/eslint .

format: node_modules ## Format all files
	$(BIN)/prettier --write .

format-check: node_modules
	$(BIN)/prettier --check .

check: typecheck lint format-check test e2e ## Run every check (add -j4 to go faster)

package: build ## Zip the extension into release/
	@mkdir -p release
	@rm -f release/read-share-$(VERSION).zip
	cd ./dist && zip -qr ../release/read-share-$(VERSION).zip .
	@echo "release/read-share-$(VERSION).zip"

policies: ## Print the AWS policies: make policies BUCKET=my-bucket
	@test -n "$(BUCKET)" || { echo "Usage: make policies BUCKET=my-bucket"; exit 1; }
	@echo "# Bucket policy"
	@sed 's/BUCKET_NAME/$(BUCKET)/' infra/bucket-policy.json
	@echo "# IAM policy: create the bucket (remove it after setup)"
	@sed 's/BUCKET_NAME/$(BUCKET)/' infra/iam-create-bucket-policy.json
	@echo "# IAM policy: add pages"
	@sed 's/BUCKET_NAME/$(BUCKET)/' infra/iam-policy.json

clean: ## Delete build and test output
	rm -rf dist release test-results playwright-report
