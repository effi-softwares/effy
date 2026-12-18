# Effy - root Makefile
#
# Single operator entry point for the Terraform infrastructure under infra/
# (contract: specs/001-infra-foundation/contracts/makefile-targets.contract.md).
#
# make <target> ENV=<dev|qa|staging|prod> # ENV defaults to dev
#
# Every target wraps the underlying command in AWS_PROFILE=ef so both the AWS
# provider and the S3 state backend resolve the `ef` credentials.
# `apply` / `destroy` keep Terraform's interactive approval - NO -auto-approve
# anywhere; a human always confirms mutating actions.

AWS_PROFILE ?= ef
ENV         ?= dev
AWS_REGION  ?= ap-southeast-2
# = var.amplify_repository_url; named because the git remote is an SSH alias gh cannot resolve.
GH_REPO     ?= effi-softwares/effy

INFRA_DIR     := infra
BOOTSTRAP_DIR := $(INFRA_DIR)/bootstrap
GLOBAL_DIR    := $(INFRA_DIR)/global
ENV_DIR       := $(INFRA_DIR)/envs/$(ENV)
TF            := AWS_PROFILE=$(AWS_PROFILE) terraform

# All Terraform roots (for fmt-check / validate / lint sweeps).
TF_ROOTS := $(BOOTSTRAP_DIR) $(GLOBAL_DIR) $(INFRA_DIR)/envs/dev $(INFRA_DIR)/envs/qa $(INFRA_DIR)/envs/staging $(INFRA_DIR)/envs/prod

.PHONY: customer-iphone driver-iphone cm-ios-version dm-ios-version app-updates app-updates-check legal-docs legal-docs-check licences gateway-usage help bootstrap-init bootstrap-apply init plan apply destroy output amplify-hooks fmt validate lint preflight \
        global-init global-plan global-apply global-output dns-verify mail-verify mail-events-verify edge-health \
        db-new db-status db-up db-up-one db-down db-shopper-role check-goose \
        live-guards toast-guard shop-words-guard driver-words-guard purge-orders reset-dev-data seed-delivery seed-catalogue seed-products reset-shops reset-drivers seed-fleet review-ready review-check review-retire seed-banners wipe-dev create-first-admin load-localities delete-admin edge-install edge-offline edge-test edge-deploy edge-remove \
        verify-pool-credentials \
        bo-dev bo-build bo-lint bo-test \
        shop-dev shop-build shop-lint shop-test \
        cw-dev cw-build cw-lint cw-test cw-e2e cw-gates cw-size cw-depcruise \
        shop-verify-isolation \
        cm-contract-gen cm-contract-check cm-tokens-gen cm-tokens-check cm-guard cm-codegen cm-keystore cm-apk dm-apk cm-ngrok-edge \
        customer-ios customer-android driver-ios driver-android \
        brand-gen brand-check email-gen email-check email-preview \
        dev-status dev-stop dev-start check-dev-park check-no-phantm

help: ## List targets
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-18s\033[0m %s\n", $$1, $$2}'

# # --- One-time state backend (run first, once - see infra/bootstrap/README.md) ---

bootstrap-init: ## Init the bootstrap root (local state)
	cd $(BOOTSTRAP_DIR) && $(TF) init

bootstrap-apply: ## OPERATOR: create the S3 state bucket (one-time, interactive approval)
	cd $(BOOTSTRAP_DIR) && $(TF) apply

# # --- Platform-wide root: the parent DNS zone. Not an environment - no ENV= here. ---

global-init: ## Init the global root (parent hosted zone)
	cd $(GLOBAL_DIR) && $(TF) init

global-plan: ## Preview the global root (never mutates)
	cd $(GLOBAL_DIR) && $(TF) plan -var-file=global.tfvars

global-apply: ## OPERATOR: apply the global root - creates the parent zone (interactive approval)
	@echo "⚠  This root owns effyshopping.com. Destroying it mints NEW name-servers and needs a manual GoDaddy repoint."
	cd $(GLOBAL_DIR) && $(TF) apply -var-file=global.tfvars

global-output: ## Show the parent zone's name-servers (paste these into GoDaddy)
	cd $(GLOBAL_DIR) && $(TF) output

# # --- Per-environment workflow (ENV=dev|qa|staging|prod) ---

init: ## Init an env root (configures the S3 backend)
	cd $(ENV_DIR) && $(TF) init

plan: ## Preview changes for an env (never mutates)
	cd $(ENV_DIR) && $(TF) plan -var-file=$(ENV).tfvars

apply: preflight ## OPERATOR: apply an env (interactive approval - never auto-approved)
	cd $(ENV_DIR) && $(TF) apply -var-file=$(ENV).tfvars

destroy: preflight ## OPERATOR: destroy an env (interactive approval)
	cd $(ENV_DIR) && $(TF) destroy -var-file=$(ENV).tfvars

output: ## Show an env's outputs
	cd $(ENV_DIR) && $(TF) output

amplify-hooks: ## OPERATOR: copy the env's Amplify build webhooks into the repo secret AMPLIFY_WEBHOOKS_<ENV> (needs gh; after apply)
	@hooks=$$(cd $(ENV_DIR) && $(TF) output -raw amplify_build_webhooks) || exit 1; \
	if echo "$$hooks" | grep -q null; then echo "amplify_build_webhooks has nulls - is amplify_build_trigger = webhook applied?"; exit 1; fi; \
	name=AMPLIFY_WEBHOOKS_$$(echo $(ENV) | tr a-z A-Z); \
	printf '%s' "$$hooks" | gh secret set $$name --repo $(GH_REPO) && echo "set $$name on $(GH_REPO)"

# # --- Hygiene (no AWS calls, never applies) ---

fmt: ## Format all Terraform under infra/
	terraform fmt -recursive $(INFRA_DIR)

validate: ## Validate one env root (ENV=...); backend not required
	cd $(ENV_DIR) && $(TF) init -backend=false -input=false > /dev/null && $(TF) validate

store-texts: ## Check the four store review texts (129): limits, no addresses, no codes - docs/store-submission/review/
	@node scripts/check-review-texts.mjs

check-no-phantm: ## ⚠ FAIL if the banned external domain (any subdomain or address) appears anywhere - constitution v1.12.0
	@bash scripts/check-no-phantm.sh

verify-pool-credentials: ## OPERATOR (011 FR-017): assert driver/shop/admin stay passwordless, unfederated, admin-provisioned
	@ENV=$(ENV) AWS_PROFILE=$(AWS_PROFILE) AWS_REGION=$(AWS_REGION) bash scripts/verify-pool-credentials.sh

lint: ## fmt-check + validate every root + tflint + trivy/checkov config scan
	terraform fmt -check -recursive $(INFRA_DIR)
	@for dir in $(TF_ROOTS); do \
		echo "==> validate $$dir"; \
		(cd $$dir && $(TF) init -backend=false -input=false > /dev/null && $(TF) validate) || exit 1; \
	done
	@if command -v tflint > /dev/null 2>&1; then \
		echo "==> tflint"; \
		(cd $(INFRA_DIR) && tflint --init > /dev/null && tflint --recursive --minimum-failure-severity=error --config "$$PWD/.tflint.hcl"); \
	else \
		echo "WARN: tflint not installed - skipping (brew install terraform-linters/tflint/tflint)"; \
	fi
	@if command -v trivy > /dev/null 2>&1; then \
		echo "==> trivy config"; \
		trivy config --exit-code 1 --severity HIGH,CRITICAL $(INFRA_DIR); \
	elif command -v checkov > /dev/null 2>&1; then \
		echo "==> checkov"; \
		checkov --directory $(INFRA_DIR) --quiet --compact; \
	else \
		echo "WARN: trivy/checkov not installed - skipping security scan (brew install trivy)"; \
	fi

# # --- Guardrail (research.md D8 belt-and-braces; skip with SKIP_PREFLIGHT=1) ---

preflight: ## Assert the resolved AWS account matches the env's tfvars before apply/destroy
	@if [ -z "$(SKIP_PREFLIGHT)" ]; then \
		AWS_PROFILE=$(AWS_PROFILE) bash $(INFRA_DIR)/scripts/preflight.sh $(ENV); \
	else \
		echo "WARN: preflight skipped (SKIP_PREFLIGHT=1)"; \
	fi

# # --- Database migrations (goose; specs/003-db-migrations) ---
# DSN is composed at invocation from the platform contract (SSM /effy/<env>/db/* +
# Secrets Manager) by infra/scripts/db-dsn.sh and enters goose only via process env
# never argv, never echoed, never a file. Forward-only platform: db-down is a single-step,
# dev-only iteration convenience; shipped mistakes are fixed by a new forward migration.

MIGRATIONS_DIR := db/migrations
GOOSE_ENV      := GOOSE_DRIVER=postgres GOOSE_MIGRATION_DIR=$(MIGRATIONS_DIR)
DB_DSN_CMD      = AWS_PROFILE=$(AWS_PROFILE) bash $(INFRA_DIR)/scripts/db-dsn.sh $(ENV)

check-goose:
	@command -v goose > /dev/null 2>&1 || { echo "goose not installed - brew install goose"; exit 1; }

db-new: check-goose ## Scaffold a SQL migration: make db-new NAME=snake_case_title
	@test -n "$(name)" || { echo "usage: make db-new name=snake_case_title"; exit 1; }
	@goose -dir $(MIGRATIONS_DIR) create $(name) sql

db-status: check-goose ## Applied vs pending migrations (read-only): make db-status ENV=dev
	@DSN="$$($(DB_DSN_CMD))" || exit 1; \
	$(GOOSE_ENV) GOOSE_DBSTRING="$$DSN" goose status

purge-orders: ## OPERATOR: delete every order + all order-derived data (ENV=dev; DRY_RUN=1 to preview)
	@ENV=$(ENV) AWS_PROFILE=$(AWS_PROFILE) AWS_REGION=$(AWS_REGION) \
		bash scripts/purge-orders.sh $(if $(DRY_RUN),--dry-run,)

reset-dev-data: ## OPERATOR: delete all dev data but back-office staff, shops, shop users and localities; customer + driver Cognito users too (DRY_RUN=1 to preview)
	@ENV=$(ENV) AWS_PROFILE=$(AWS_PROFILE) AWS_REGION=$(AWS_REGION) \
		bash scripts/reset-dev-data.sh $(if $(DRY_RUN),--dry-run,)

seed-delivery: ## OPERATOR: seed the Melbourne delivery setup - day settings, pricing point, postcode list, fee plans, closed dates (ENV=dev only) - docs/runbooks/melbourne-delivery-setup.md
	@test "$(ENV)" = "dev" || { echo "seed-delivery: refusing ENV=$(ENV) - dev only"; exit 1; }
	@DSN="$$($(DB_DSN_CMD))" || exit 1; \
		psql "$$DSN" -v ON_ERROR_STOP=1 -q -f db/seeds/047_delivery_dev.sql

seed-banners: ## OPERATOR: seed four generic Effy information banners in the Home groups (no offers; ENV=dev only) - db/seeds/108_banners_dev.sql
	@test "$(ENV)" = "dev" || { echo "seed-banners: refusing ENV=$(ENV) - dev only"; exit 1; }
	@DSN="$$($(DB_DSN_CMD))" || exit 1; \
		psql "$$DSN" -v ON_ERROR_STOP=1 -q -f db/seeds/108_banners_dev.sql

seed-catalogue: ## OPERATOR: seed the starting category tree + attribute library (replays migration 101's taxonomy; ENV=dev only, refuses while products exist) - db/seeds/101_catalogue_dev.sql
	@test "$(ENV)" = "dev" || { echo "seed-catalogue: refusing ENV=$(ENV) - dev only"; exit 1; }
	@DSN="$$($(DB_DSN_CMD))" || exit 1; \
		psql "$$DSN" -v ON_ERROR_STOP=1 -q -f db/seeds/101_catalogue_dev.sql

review-seed: ## OPERATOR: the demo postcode both review sets deliver to (129; ENV=dev|prod POSTCODE=<4 digits>, idempotent; the demo shops are made by review-ready) - db/seeds/129_review_demo.sql
	@test -n "$(POSTCODE)" || { echo "review-seed: POSTCODE=<four digits> is required - the demo postcode is the operator's choice (one no real address uses)"; exit 1; }
	@echo "$(POSTCODE)" | grep -Eq '^[0-9]{4}$$' || { echo "review-seed: POSTCODE must be four digits"; exit 1; }
	@DSN="$$($(DB_DSN_CMD))" || exit 1; \
		psql "$$DSN" -v ON_ERROR_STOP=1 -v postcode="$(POSTCODE)" -q -f db/seeds/129_review_demo.sql

seed-fleet: ## OPERATOR: the dev vans (and any dev drivers) in db/seeds/fleet_dev.json, through the fleet writers (ENV=dev only; re-runnable)
	@ENV=$(ENV) AWS_PROFILE=$(AWS_PROFILE) AWS_REGION=$(AWS_REGION) bash scripts/review-tools.sh seed-fleet

review-ready: ## OPERATOR: per review set - its demo shop, customer + two drivers, marks, codes, access on until UNTIL, its own vans, one upkeep pass; prints new passwords/codes once (129 B; ENV=… UNTIL=<yyyy-mm-dd> [SET=apple|google|both] [NEW_CODES=1] [NEW_PASSWORDS=1]); review-seed first
	@ENV=$(ENV) AWS_PROFILE=$(AWS_PROFILE) AWS_REGION=$(AWS_REGION) UNTIL=$(UNTIL) SET=$(or $(SET),both) NEW_CODES=$(NEW_CODES) NEW_PASSWORDS=$(NEW_PASSWORDS) \
		bash scripts/review-tools.sh review-ready

review-check: ## OPERATOR: signs in as each store reviewer of the set(s) (asks for the passwords/codes) and checks access, points, address, open driver work and that a set's phone offers only its own drivers - before every submission (129 B; ENV=… [SET=apple|google|both])
	@ENV=$(ENV) AWS_PROFILE=$(AWS_PROFILE) AWS_REGION=$(AWS_REGION) SET=$(or $(SET),both) bash scripts/review-tools.sh review-check

review-retire: ## OPERATOR: unmark and retire every review account at an address no longer in REVIEW_ACCOUNTS - drivers offboarded, customers' logins disabled (129 B; ENV=… [DRY_RUN=1])
	@ENV=$(ENV) AWS_PROFILE=$(AWS_PROFILE) AWS_REGION=$(AWS_REGION) DRY_RUN=$(if $(DRY_RUN),1,0) bash scripts/review-tools.sh review-retire

seed-products: ## OPERATOR: load one product list into several shops via the import's own steps, pictures included (129; SHOPS="NTH01=<code> PTM01=<code> BRU01=<code>" [LIST=…] [MARGIN=percent:25] ENV=dev); re-runnable
	@test -n "$(SHOPS)" || { echo 'seed-products: SHOPS="NTH01=<code> PTM01=<code> BRU01=<code>" is required - the shop codes each supplier group goes to'; exit 1; }
	@ENV=$(ENV) AWS_PROFILE=$(AWS_PROFILE) SHOPS="$(SHOPS)" MARGIN="$(or $(MARGIN),percent:25)" \
		bash scripts/seed-products.sh $(or $(LIST),db/seeds/129_review_catalogue.csv)

reset-shops: ## OPERATOR: replace every dev shop (but the two review sets' demo shops) with db/seeds/shops_dev.json - logins, addresses, products (ENV=dev; DRY_RUN=1 to preview; PRODUCTS=0 skips the products); purge-orders first
	@ENV=$(ENV) AWS_PROFILE=$(AWS_PROFILE) AWS_REGION=$(AWS_REGION) PRODUCTS=$(or $(PRODUCTS),1) \
		bash scripts/reset-shops.sh $(if $(DRY_RUN),--dry-run,)

reset-drivers: ## OPERATOR: delete every dev driver, vehicle and registered phone, and every driver login (ENV=dev; DRY_RUN=1 to preview); purge-orders first
	@ENV=$(ENV) AWS_PROFILE=$(AWS_PROFILE) AWS_REGION=$(AWS_REGION) \
		bash scripts/reset-drivers.sh $(if $(DRY_RUN),--dry-run,)

wipe-dev: check-goose ## OPERATOR: reset dev to empty - DB rebuilt from all migrations, all Cognito users and media deleted
	@ENV=$(ENV) AWS_PROFILE=$(AWS_PROFILE) AWS_REGION=$(AWS_REGION) bash scripts/wipe-dev.sh

db-up: check-goose ## OPERATOR: apply pending migrations (confirm; FORCE=1 skips the commit guard for private dev iteration)
	@if [ -z "$(FORCE)" ] && [ -n "$$(git status --porcelain $(MIGRATIONS_DIR))" ]; then \
		echo "db-up BLOCKED: uncommitted changes under $(MIGRATIONS_DIR) - migrations must be committed before applying"; \
		echo "(FORCE=1 to override while privately iterating on your own latest migration)"; \
		git status --porcelain $(MIGRATIONS_DIR); \
		exit 1; \
	fi
	@DSN="$$($(DB_DSN_CMD))" || exit 1; \
	HOST=$$(printf '%s\n' "$$DSN" | tr ' ' '\n' | sed -n 's/^host=//p'); \
	printf 'goose UP  →  env=%s  host=%s\nContinue? [y/N] ' "$(ENV)" "$$HOST"; \
	read ans; [ "$$ans" = "y" ] || { echo "aborted - nothing applied"; exit 1; }; \
	$(GOOSE_ENV) GOOSE_DBSTRING="$$DSN" goose up

# one migration, not all of them. A feature whose first migration is additive and whose second
# drops what the old code still reads needs a deploy between the two; `db-up` would apply both.
# The process environment reaches goose unchanged - a migration that asks for an operator value
# (`-- +goose ENVSUB ON`) reads it from here and raises when it is missing.
db-up-one: check-goose ## OPERATOR: apply ONE pending migration (confirm; FORCE=1 skips the commit guard)
	@if [ -z "$(FORCE)" ] && [ -n "$$(git status --porcelain $(MIGRATIONS_DIR))" ]; then \
		echo "db-up-one BLOCKED: uncommitted changes under $(MIGRATIONS_DIR) - migrations must be committed before applying"; \
		echo "(FORCE=1 to override while privately iterating on your own latest migration)"; \
		git status --porcelain $(MIGRATIONS_DIR); \
		exit 1; \
	fi
	@DSN="$$($(DB_DSN_CMD))" || exit 1; \
	HOST=$$(printf '%s\n' "$$DSN" | tr ' ' '\n' | sed -n 's/^host=//p'); \
	printf 'goose UP-BY-ONE  →  env=%s  host=%s\nContinue? [y/N] ' "$(ENV)" "$$HOST"; \
	read ans; [ "$$ans" = "y" ] || { echo "aborted - nothing applied"; exit 1; }; \
	$(GOOSE_ENV) GOOSE_DBSTRING="$$DSN" goose up-by-one

# The shopper-facing services (edge storefront + commerce) connect as a connection-limited role
# so a shopper burst cannot starve staff, shop and driver services. The migration creates the role
# with NO password; this gives it one, stores it in Secrets Manager, and enables login. Re-running
# rotates the password. Run after `make db-up` and before `make apply` (which publishes the ARN).
db-shopper-role: ## OPERATOR: set/rotate the shopper DB role's password and store it in Secrets Manager (ENV=dev)
	@printf 'SET PASSWORD for role effy_shopper + write secret /effy/%s/db/shopper  →  env=%s\nContinue? [y/N] ' "$(ENV)" "$(ENV)"; \
	read ans; [ "$$ans" = "y" ] || { echo "aborted - nothing changed"; exit 1; }; \
	AWS_PROFILE=$(AWS_PROFILE) bash $(INFRA_DIR)/scripts/db-shopper-role.sh $(ENV)

db-down: check-goose ## OPERATOR: step back ONE migration - dev-only iteration convenience
	@if [ "$(ENV)" != "dev" ]; then \
		echo "db-down REFUSED for ENV=$(ENV): the platform is forward-only - step-back exists only as a dev iteration convenience."; \
		echo "Shipped mistakes are fixed by a NEW forward migration (constitution / specs/003-db-migrations)."; \
		exit 1; \
	fi
	@DSN="$$($(DB_DSN_CMD))" || exit 1; \
	HOST=$$(printf '%s\n' "$$DSN" | tr ' ' '\n' | sed -n 's/^host=//p'); \
	printf 'goose DOWN (one step)  →  env=%s  host=%s\nContinue? [y/N] ' "$(ENV)" "$$HOST"; \
	read ans; [ "$$ans" = "y" ] || { echo "aborted - nothing changed"; exit 1; }; \
	$(GOOSE_ENV) GOOSE_DBSTRING="$$DSN" goose down

# # --- Backend services ---
# one backend: a family of serverless services under apis/edge-api/<service>; service selects
# one. edge-deploy mutates AWS → operator-run. Configuration reaches a function from the platform
# contract (SSM /effy/<env>/… + Secrets Manager) at deploy and at run time - never a file.
#
# The operator tools below (create-first-admin, delete-admin, load-localities) are TypeScript in
# apis/edge-api/ops, run from a workstation; the DSN and pool id are composed at invocation and passed
# as process env - never a file, never echoed.
# A stack is not always a directory. `inventory` deploys as two stacks from one source
# `inventory` (shop routes, the shared gateway) and `inventory-staff` (back-office routes, the staff
# gateway) - because a stack attaches to exactly one gateway. Service names the stack; the lookup
# below maps it to its directory and config file. Every other service is its own directory.
EDGE_STACK_DIR_inventory-staff    := inventory
EDGE_STACK_CONFIG_inventory-staff := serverless.staff.yml
# Admin's promotion routes, split out at CloudFormation's 500-resource limit. Deploy admin first.
EDGE_STACK_DIR_admin-promotions    := admin
EDGE_STACK_CONFIG_admin-promotions := serverless.promotions.yml
EDGE_STACK_DIR_admin-messages      := admin
EDGE_STACK_CONFIG_admin-messages   := serverless.messages.yml
EDGE_STACK_DIR_admin-team          := admin
EDGE_STACK_DIR_fleet-phones          := fleet
EDGE_STACK_CONFIG_admin-team       := serverless.team.yml
EDGE_STACK_CONFIG_fleet-phones       := serverless.phones.yml
# Settings › Review access (129). Deploy auth and fleet first.
EDGE_STACK_DIR_fleet-review          := fleet
EDGE_STACK_CONFIG_fleet-review       := serverless.review.yml
EDGE_DIR    := apis/edge-api/$(or $(EDGE_STACK_DIR_$(SERVICE)),$(SERVICE))
EDGE_CONFIG := $(or $(EDGE_STACK_CONFIG_$(SERVICE)),serverless.yml)
# Which gateway the stack attaches to, read from the stack file itself - shown in the deploy prompt.
EDGE_GATEWAY = $(shell grep -q '/staff/http_api_id' "$(EDGE_DIR)/$(EDGE_CONFIG)" 2>/dev/null && echo "the STAFF gateway" || { grep -q '/catalogue/http_api_id' "$(EDGE_DIR)/$(EDGE_CONFIG)" 2>/dev/null && echo "the CATALOGUE gateway" || { grep -q '/edge/http_api_id' "$(EDGE_DIR)/$(EDGE_CONFIG)" 2>/dev/null && echo "the SHARED gateway" || echo "no gateway"; }; })

AUTH_PARAM_CMD = AWS_PROFILE=$(AWS_PROFILE) aws ssm get-parameter --region $(AWS_REGION) --query Parameter.Value --output text --name

create-first-admin: ## OPERATOR: create a back-office Administrator (break-glass; the same team record and history as Team and access) (EMAIL=.. NAME=".." ENV=dev) - specs/006, 119
	@test -n "$(EMAIL)" && test -n "$(NAME)" || { echo 'usage: make create-first-admin EMAIL=jane@effy.test NAME="Jane Doe" ENV=dev'; exit 1; }
	@DSN="$$($(DB_DSN_CMD))" || exit 1; \
	POOL_ID="$$($(AUTH_PARAM_CMD) /effy/$(ENV)/auth/back-office/user_pool_id)" || { echo "create-first-admin: cannot read back-office pool id from SSM (001 contract)"; exit 1; }; \
	EFFY_ENV=$(ENV) DB_DSN="$$DSN" BACK_OFFICE_POOL_ID="$$POOL_ID" AWS_REGION=$(AWS_REGION) AWS_PROFILE=$(AWS_PROFILE) \
		pnpm --filter @effy/edge-ops exec tsx src/create-first-admin.ts --email "$(EMAIL)" --name "$(NAME)"




load-localities: ## OPERATOR: load the AU locality reference dataset into public.locality (ENV=dev [CSVREL=path] [REPLACE=1 empties it first]) - specs/047
	@DSN="$$($(DB_DSN_CMD))" || exit 1; \
	EFFY_ENV=$(ENV) DB_DSN="$$DSN" AWS_PROFILE=$(AWS_PROFILE) \
		pnpm --filter @effy/edge-ops exec tsx src/load-localities.ts --csv "$(CURDIR)/$(or $(CSVREL),db/reference/au-localities.csv)" $(if $(REPLACE),--replace,)

delete-admin: ## OPERATOR: disable and remove a back-office admin and delete their sign-in account; the record is kept, marked Removed (EMAIL=.. ENV=dev [FORCE=1]) - specs/006, 119
	@test -n "$(EMAIL)" || { echo 'usage: make delete-admin EMAIL=jane@effy.test ENV=dev [FORCE=1]'; exit 1; }
	@printf 'REMOVE admin %s from %s (deletes the sign-in account; the team record is kept, marked Removed)\nContinue? [y/N] ' "$(EMAIL)" "$(ENV)"; \
	read ans; [ "$$ans" = "y" ] || { echo "aborted - nothing deleted"; exit 1; }
	@DSN="$$($(DB_DSN_CMD))" || exit 1; \
	POOL_ID="$$($(AUTH_PARAM_CMD) /effy/$(ENV)/auth/back-office/user_pool_id)" || { echo "delete-admin: cannot read back-office pool id from SSM (001 contract)"; exit 1; }; \
	EFFY_ENV=$(ENV) DB_DSN="$$DSN" BACK_OFFICE_POOL_ID="$$POOL_ID" AWS_REGION=$(AWS_REGION) AWS_PROFILE=$(AWS_PROFILE) \
		pnpm --filter @effy/edge-ops exec tsx src/delete-admin.ts --email "$(EMAIL)" $(if $(FORCE),--force,)

reapply-erasures: ## OPERATOR: after restoring a database backup, erase again everyone erased since (ENV=dev SINCE=2026-11-01 [APPLY=1]) - docs/runbooks/restore-a-backup.md, specs/122
	@test -n "$(SINCE)" || { echo 'usage: make reapply-erasures ENV=dev SINCE=YYYY-MM-DD [APPLY=1]   (a day before the backup was taken)'; exit 1; }
	@DSN="$$($(DB_DSN_CMD))" || exit 1; \
	EFFY_ENV=$(ENV) DB_DSN="$$DSN" AWS_REGION=$(AWS_REGION) AWS_PROFILE=$(AWS_PROFILE) \
		pnpm --filter @effy/edge-ops exec tsx src/reapply-erasures.ts reapply --env $(ENV) --since $(SINCE) $(if $(APPLY),--apply,)

purge-old-labels: ## OPERATOR: once - delete every stored courier label file (133 removed labels), every version (ENV=dev [APPLY=1]) - specs/122
	@DSN="$$($(DB_DSN_CMD))" || exit 1; \
	EFFY_ENV=$(ENV) DB_DSN="$$DSN" AWS_REGION=$(AWS_REGION) AWS_PROFILE=$(AWS_PROFILE) \
		pnpm --filter @effy/edge-ops exec tsx src/reapply-erasures.ts labels --env $(ENV) $(if $(APPLY),--apply,)

edge-install: ## Install the JS/TS workspace dependencies (pnpm)
	@pnpm install

edge-test: ## typecheck + vitest for every backend service and the shared library
	@pnpm --filter "@effy/edge-*" run typecheck && pnpm --filter "@effy/edge-*" run test

edge-offline: ## Run ONE service locally via serverless-offline (SERVICE=admin|shop|customer|driver|notifications|orders|inventory|storefront|commerce; needs the ef profile)
	@test -n "$(SERVICE)" || { echo "usage: make edge-offline SERVICE=admin|shop|customer|driver|notifications|orders|inventory|storefront|commerce ENV=dev"; exit 1; }
	@cd $(EDGE_DIR) && AWS_PROFILE=$(AWS_PROFILE) pnpm exec serverless offline --config $(EDGE_CONFIG) --stage $(ENV)

edge-deploy: ## OPERATOR: deploy ONE cold-path service to AWS (SERVICE=admin|admin-promotions|admin-messages|admin-team|shop|customer|driver|notifications|orders|inventory|inventory-staff|fleet|fleet-phones|fleet-review|catalog|storefront|commerce|live ENV=dev)
	@test -n "$(SERVICE)" || { echo "usage: make edge-deploy SERVICE=admin|admin-promotions|admin-messages|admin-team|shop|customer|driver|notifications|orders|inventory|inventory-staff|fleet|fleet-phones|fleet-review|catalog|storefront|commerce|live ENV=dev"; exit 1; }
	@test -d "$(EDGE_DIR)" || { echo "edge-deploy: no such service directory: $(EDGE_DIR)"; exit 1; }
	@test -f "$(EDGE_DIR)/$(EDGE_CONFIG)" || { echo "edge-deploy: no stack file: $(EDGE_DIR)/$(EDGE_CONFIG)"; exit 1; }
	@printf 'serverless DEPLOY  →  service=%s stage=%s (%s, attaches to %s, live AWS)\nContinue? [y/N] ' "$(SERVICE)" "$(ENV)" "$(EDGE_DIR)/$(EDGE_CONFIG)" "$(EDGE_GATEWAY)"; \
	read ans; [ "$$ans" = "y" ] || { echo "aborted - nothing deployed"; exit 1; }; \
	cd $(EDGE_DIR) && AWS_PROFILE=$(AWS_PROFILE) pnpm exec serverless deploy --config $(EDGE_CONFIG) --stage $(ENV) --verbose

# Every stack, in the order a deploy must go: admin first (it frees the route keys other stacks may claim,
# and admin-promotions is split from it), then the rest. Override with SERVICES="a b c" to deploy a subset.
EDGE_ALL_SERVICES := admin admin-promotions admin-messages admin-team catalog shop storefront commerce fleet fleet-phones orders auth notifications driver \
	fleet-review customer inventory inventory-staff media live

edge-deploy-all: ## OPERATOR: deploy EVERY edge stack in order, one confirmation (YES=1 skips it; SERVICES="..." for a subset; FROM=<svc> to resume)
	@services="$(or $(SERVICES),$(EDGE_ALL_SERVICES))"; \
	if [ -n "$(FROM)" ]; then \
		case " $$services " in *" $(FROM) "*) ;; *) echo "edge-deploy-all: FROM=$(FROM) is not in: $$services"; exit 1;; esac; \
		rest=""; on=""; for s in $$services; do [ "$$s" = "$(FROM)" ] && on=1; [ -n "$$on" ] && rest="$$rest $$s"; done; \
		services="$${rest# }"; \
	fi; \
	printf 'serverless DEPLOY ALL  →  stage=%s, profile=%s (live AWS), in this order:\n  %s\n' "$(ENV)" "$(AWS_PROFILE)" "$$services"; \
	if [ "$(YES)" != "1" ]; then printf 'Continue? [y/N] '; read ans; [ "$$ans" = "y" ] || { echo "aborted - nothing deployed"; exit 1; }; fi; \
	done=""; \
	for svc in $$services; do \
		echo ""; echo "━━━ $$svc ━━━"; \
		dir="apis/edge-api/$$svc"; config="serverless.yml"; \
		case "$$svc" in \
			inventory-staff) dir="apis/edge-api/inventory"; config="serverless.staff.yml";; \
			admin-promotions) dir="apis/edge-api/admin"; config="serverless.promotions.yml";; \
			admin-messages) dir="apis/edge-api/admin"; config="serverless.messages.yml";; \
			admin-team) dir="apis/edge-api/admin"; config="serverless.team.yml";; \
			fleet-phones) dir="apis/edge-api/fleet"; config="serverless.phones.yml";; \
			fleet-review) dir="apis/edge-api/fleet"; config="serverless.review.yml";; \
		esac; \
		test -f "$$dir/$$config" || { echo "edge-deploy-all: no stack file $$dir/$$config"; exit 1; }; \
		( cd "$$dir" && AWS_PROFILE=$(AWS_PROFILE) pnpm exec serverless deploy --config "$$config" --stage $(ENV) ) || { \
			echo ""; echo "✗ $$svc failed. Deployed so far:$${done:- none}"; \
			echo "  Fix it, then resume with: make edge-deploy-all ENV=$(ENV) FROM=$$svc"; exit 1; }; \
		done="$$done $$svc"; \
	done; \
	echo ""; echo "✓ deployed:$$done"

edge-remove: ## OPERATOR: tear down ONE cold-path service's CloudFormation stack (SERVICE=.. ENV=dev)
	@test -n "$(SERVICE)" || { echo "usage: make edge-remove SERVICE=admin|admin-team|shop|...|fleet ENV=dev"; exit 1; }
	@test -d "$(EDGE_DIR)" || { echo "edge-remove: no such service directory: $(EDGE_DIR)"; exit 1; }
	@printf 'serverless REMOVE  →  service=%s stage=%s (DESTROYS the stack: lambdas, routes, alarms, deployment bucket)\nContinue? [y/N] ' "$(SERVICE)" "$(ENV)"; \
	read ans; [ "$$ans" = "y" ] || { echo "aborted - nothing removed"; exit 1; }; \
	cd $(EDGE_DIR) && AWS_PROFILE=$(AWS_PROFILE) pnpm exec serverless remove --config $(EDGE_CONFIG) --stage $(ENV) --verbose

# --- back-office web: Vite SPA, local-only this slice (no hosted deploy). Runs on
# :5173 against the live dev edge-api + admin Cognito pool. VITE_* config comes from
# apps/back-office/.env.local (git-ignored) per contracts/config.contract.md.
BO_DIR := apps/back-office

bo-dev: ## Run back-office web locally (vite dev on http://localhost:5173)
	@pnpm --filter @effy/back-office dev

bo-build: ## Production build of back-office web
	@pnpm --filter @effy/back-office build

bo-lint: ## back-office typecheck (tsc --noEmit)
	@pnpm --filter @effy/back-office typecheck

bo-test: ## back-office unit/component tests (vitest)
	@pnpm --filter @effy/back-office test

# --- shop web: Vite SPA, local-only this slice (no hosted deploy). Runs on:5174
# (an approved dev CORS origin - infra/envs/dev/edge-gateway.tf) against the live dev
# shop service + shop Cognito pool. VITE_* config comes from apps/shop-web/.env.local
# (git-ignored) per specs/007-shop-web/contracts/config.contract.md.
SHOP_DIR := apps/shop-web

shop-dev: ## Run shop web locally (vite dev on http://localhost:5174)
	@pnpm --filter @effy/shop-web dev

shop-build: ## Production build of shop web
	@pnpm --filter @effy/shop-web build

shop-lint: ## shop-web typecheck (tsc --noEmit)
	@pnpm --filter @effy/shop-web typecheck

shop-test: ## shop-web unit/component tests (vitest)
	@pnpm --filter @effy/shop-web test

# --- customer storefront - the platform's first public surface. SSR-first, guest-first.
# It runs against the live dev backend gateway (or `make edge-offline SERVICE=…` for one service).
cw-dev: ## Run the customer storefront locally (next dev on http://localhost:3043)
	@pnpm --filter @effy/customer-web dev

cw-build: ## Production build of the customer storefront
	@pnpm --filter @effy/customer-web build

cw-lint: ## customer-web typecheck (tsc --noEmit)
	@pnpm --filter @effy/customer-web typecheck

cw-test: ## customer-web unit tests (vitest - async Server Components are E2E-tested, not unit-tested)
	@pnpm --filter @effy/customer-web test

cw-e2e: ## customer-web E2E (playwright) - SSR/SEO/auth/isolation. Proves what units cannot.
	@pnpm --filter @effy/customer-web e2e

# --- the three gates. These fail the build; they do not warn.
cw-gates: ## customer-web: the two build-failing gates (Amplify quarantine + guest bundle budget)
	@pnpm --filter @effy/customer-web depcruise
	@pnpm --filter @effy/customer-web size

cw-size: ## customer-web bundle budget - every guest route MUST stay <= 174 KB gzipped first-load JS
	@pnpm --filter @effy/customer-web size

cw-depcruise: ## customer-web: FAIL if any guest route imports aws-amplify (the quarantine, FR-006)
	@pnpm --filter @effy/customer-web depcruise

# --- customer-mobile. Principle-II codegen (committed + drift-guarded) + the build-failing guard.
cm-contract-gen: ## customer-mobile: regenerate the Kotlin DTOs (auth + commerce) from @effy/shared-types (013 D15)
	@pnpm --filter @effy/shared-types contract:gen
	@pnpm --filter @effy/shared-types commerce-contract:gen
cm-contract-check: ## customer-mobile: FAIL if the committed Kotlin DTOs drift from the TS source (Principle II)
	@pnpm --filter @effy/shared-types contract:check
	@pnpm --filter @effy/shared-types commerce-contract:check
cm-tokens-gen: ## customer-mobile: regenerate the Compose theme from tokens.css (013 D16)
	@pnpm --filter @effy/design-system tokens:gen
cm-tokens-check: ## customer-mobile: FAIL if the committed Compose theme drifts from tokens.css (Principle II)
	@pnpm --filter @effy/design-system tokens:check
cm-guard: ## customer-mobile: the build-failing guard - escape-hatch ban (FR-024) + no secret-shaped keys (FR-042)
	@bash scripts/mobile-guard.sh
cm-codegen: cm-contract-check cm-tokens-check ## customer-mobile: both Principle-II drift checks together

# --- customer-mobile: shareable dev apk. A DEV keystore + a signed release APK you can sideload on a
# real Android phone. The keystore and its passwords are git-ignored (keystore.properties / keystore/),
# exactly like secrets.properties. This is a DEV signing key for internal test builds - not a store key.
CM_KEYSTORE       ?= keystore/customer-dev.jks
CM_KEY_ALIAS      ?= effy-customer-dev
CM_KEYSTORE_PASS  ?= effydevkeystore
cm-keystore: ## customer-mobile: generate the git-ignored DEV signing keystore (idempotent - skips if present)
	@cd apps/customer-mobile && if [ -f "$(CM_KEYSTORE)" ]; then \
	  echo "cm-keystore: $(CM_KEYSTORE) already exists - leaving it in place"; \
	else \
	  mkdir -p "$$(dirname $(CM_KEYSTORE))"; \
	  keytool -genkeypair -v -keystore "$(CM_KEYSTORE)" -alias "$(CM_KEY_ALIAS)" \
	    -keyalg RSA -keysize 2048 -validity 10000 \
	    -storepass "$(CM_KEYSTORE_PASS)" -keypass "$(CM_KEYSTORE_PASS)" \
	    -dname "CN=Effy Customer Dev, OU=Development, O=Effy, L=Sydney, ST=NSW, C=AU"; \
	  echo "cm-keystore: created $(CM_KEYSTORE) - ensure keystore.properties points at it"; \
	fi
cm-apk: ## customer-mobile: signed DEV release APK, build number +1 (BUMP=patch|minor|major also raises the version)
	@test -f apps/customer-mobile/secrets.properties || { echo "cm-apk: apps/customer-mobile/secrets.properties missing - copy secrets.properties.example and fill from 'make output ENV=dev'"; exit 1; }
	@test -f apps/customer-mobile/keystore.properties || { echo "cm-apk: apps/customer-mobile/keystore.properties missing - run 'make cm-keystore' then create it (see keystore.properties)"; exit 1; }
	@bash scripts/bump-version.sh apps/customer-mobile/version.properties $(BUMP)
	@cd apps/customer-mobile && ./gradlew :androidApp:assembleRelease
	@apk=$$(bash scripts/name-apk.sh apps/customer-mobile/androidApp customer-app) && echo "" && \
	  echo "cm-apk: APK ready → $$apk" && \
	  echo "        install:  adb install -r '$$apk'   (or share the file and open it on the phone)"

# --- driver-mobile: signed release APK for sideloading. Signed with release/effy-driver-release.jks through the
# git-ignored keystore.properties (keystore.properties.example); every update must use that same key.
dm-apk: ## driver-mobile: signed release APK, build number +1 (BUMP=patch|minor|major also raises the version)
	@test -f apps/driver-mobile/secrets.properties || { echo "dm-apk: apps/driver-mobile/secrets.properties missing - copy secrets.properties.example and fill from 'make output ENV=dev'"; exit 1; }
	@test -f apps/driver-mobile/keystore.properties || { echo "dm-apk: apps/driver-mobile/keystore.properties missing - copy keystore.properties.example and fill it in"; exit 1; }
	@bash scripts/bump-version.sh apps/driver-mobile/version.properties $(BUMP)
	@cd apps/driver-mobile && ./gradlew :androidApp:assembleRelease
	@apk=$$(bash scripts/name-apk.sh apps/driver-mobile/androidApp driver-app) && echo "" && \
	  echo "dm-apk: APK ready → $$apk" && \
	  echo "        install:  adb install -r '$$apk'   (or share the file and open it on the phone)"

# --- 121: the iOS app's own version (iosApp/Configuration/Version.xcconfig), independent of Android's version.properties.
# Run before an Xcode archive - App Store Connect refuses a build number it has seen. Commit the file after.
cm-ios-version: ## customer-mobile iOS: build number +1 before an archive (BUMP=patch|minor|major also raises the version)
	@bash scripts/bump-ios-version.sh apps/customer-mobile/iosApp/Configuration/Version.xcconfig $(BUMP)
	@echo "cm-ios-version: commit apps/customer-mobile/iosApp/Configuration/Version.xcconfig"
dm-ios-version: ## driver-mobile iOS: build number +1 before an archive (BUMP=patch|minor|major also raises the version)
	@bash scripts/bump-ios-version.sh apps/driver-mobile/iosApp/Configuration/Version.xcconfig $(BUMP)
	@echo "dm-ios-version: commit apps/driver-mobile/iosApp/Configuration/Version.xcconfig"

# --- 121: the apps' update settings (config/app-updates/<env>/<app>.json → https://media.<zone>/app-updates/<app>.json).
# Edit, commit, publish. The publish refuses an invalid or uncommitted file. Guide: config/app-updates/README.md.
app-updates-check: ## Validate every app update settings file and both apps' version files (no AWS)
	@pnpm --filter @effy/edge-ops exec tsx src/publish-app-updates.ts check
	@bash scripts/check-app-versions.sh
app-updates: preflight ## OPERATOR: publish the app update settings for ENV (APP=customer|driver for one) to the media CDN
	@AWS_PROFILE=$(AWS_PROFILE) pnpm --filter @effy/edge-ops exec tsx src/publish-app-updates.ts publish --env $(ENV) $(if $(APP),--app $(APP),)

# --- 128: the apps' documents (packages/legal-content Markdown → https://media.<zone>/legal-documents/<audience>.json).
# Edit, commit, push (the website deploys), then publish. Refuses - listing every problem - an uncommitted or broken
# document, Markdown that differs from the website's branch, a dropped document, a lower version, and in prod an
# unfilled gap or a rewording under the same version and date. Dev also publishes itself on a push
# (.github/workflows/legal-documents.yml). Contract: specs/128-in-app-documents/contracts/publish-command.md.
legal-docs-check: ## Check what a document publish would refuse (no AWS, no git)
	@pnpm --filter @effy/edge-ops exec tsx src/publish-legal-documents.ts check
legal-docs: preflight ## OPERATOR: publish the apps' documents for ENV to the media CDN (128)
	@AWS_PROFILE=$(AWS_PROFILE) pnpm --filter @effy/edge-ops exec tsx src/publish-legal-documents.ts publish --env $(ENV)
licences: ## Make each app's open-source licences document from its build (Gradle + Swift packages; needs the network) (128 A)
	@node packages/legal-content/scripts/licences.mjs
	@pnpm --filter @effy/legal-content legal:gen

# --- run the mobile apps: pick a simulator, emulator or phone from a numbered list (Enter = the default),
# then the debug build is built, installed and launched, and the app's output streams here until Ctrl+C
# stops it. IOS_SIMULATOR="<name or udid>" / ANDROID_DEVICE=<avd or serial> skip the question.
customer-ios: ## customer app on an iOS simulator you pick, its output in this terminal ([IOS_SIMULATOR="iPhone Air"])
	@sh scripts/mobile/ios.sh customer
customer-iphone: ## customer app on the iPhone connected to this Mac (signed), its output in this terminal ([IOS_DEVICE="name"])
	@sh scripts/mobile/ios-device.sh customer
customer-android: ## customer app on an Android emulator/phone you pick, its output in this terminal ([ANDROID_DEVICE=Pixel_7_Pro])
	@sh scripts/mobile/android.sh customer
driver-ios: ## driver app on an iOS simulator you pick, its output in this terminal ([IOS_SIMULATOR="iPhone Air"])
	@sh scripts/mobile/ios.sh driver
driver-iphone: ## driver app on the iPhone connected to this Mac (signed), its output in this terminal ([IOS_DEVICE="name"])
	@sh scripts/mobile/ios-device.sh driver
driver-android: ## driver app on an Android emulator/phone you pick, its output in this terminal ([ANDROID_DEVICE=Pixel_7_Pro])
	@sh scripts/mobile/android.sh driver

# --- brand marks. One authored vector -> every icon/splash/favicon on all six surfaces.
# Same shape as the tokens generator above: an authored source, committed derived artifacts, and a
# drift check that fails when they diverge. brand-check also rides `pnpm test` (turbo run test) via
# @effy/brand's own test script - `make lint` is Terraform-only and never runs it.
brand-gen: ## brand: regenerate every icon/splash/favicon from packages/brand/src/logo.svg (024)
	@pnpm --filter @effy/brand brand:gen
brand-check: ## brand: FAIL if any committed brand asset drifts from the authored mark (024 SC-008)
	@pnpm --filter @effy/brand brand:check

# --- Email templates -----------------------------------------------------------------
# email-kit (https://email-kit.dev): packages/emails/templates, compiled into the committed templates/_generated.
email-gen: ## email: compile every template (packages/emails/templates) into templates/_generated - commit the result
	@pnpm --filter @effy/emails email:gen
email-check: ## email: FAIL on drift, contrast, size, accessibility, legal footer, text part or links (email-kit check)
	@pnpm --filter @effy/emails email:check
email-preview: ## email: render every fixture to packages/emails/preview/index.html (no cloud)
	@pnpm --filter @effy/emails email:preview

brand-guards: ## brand: FAIL if any RETIRED brand palette (Jade, Effy Emerald) survives in live source
	@bash scripts/check-no-jade.sh
	@bash scripts/check-no-emerald.sh
	@bash scripts/check-no-phantm.sh

live-guards: ## live updates: FAIL if any screen in the six apps refreshes its data on a timer (071 FR-009)
	@bash scripts/check-no-refresh-timers.sh

toast-guard: ## toasts: FAIL if sonner, a second toast store or an app's own toast region comes back - one toast (120)
	@bash scripts/check-one-toast.sh

shop-words-guard: ## shop surfaces: FAIL if a shop screen says "same-day" or "standard" - the customer's words (079 FR-028)
	@bash scripts/check-shop-delivery-words.sh

driver-words-guard: ## driver + dispatch surfaces: FAIL if a screen says "same-day" or "standard" - the customer's words (082 FR-012)
	@bash scripts/check-driver-delivery-words.sh

# --- expose a local backend to a physical phone via an ngrok static domain (013 quickstart § 0 Path A).
# A phone cannot reach localhost; ngrok gives a stable public https URL to put in secrets.properties.
# The static domain is reserved on your ngrok account - pass it in (or export it); nothing is hardcoded.
# Port: serverless-offline = 3000 (make edge-offline SERVICE=…). A free ngrok account has one static
# domain, so one service at a time.
NGROK_EDGE_PORT   ?= 3000
NGROK_STATIC_DOMAIN ?=

cm-ngrok-edge: ## Expose local edge-api on your ngrok static domain (NGROK_STATIC_DOMAIN=<name>.ngrok-free.app) → EDGE_API_BASE_URL
	@test -n "$(NGROK_STATIC_DOMAIN)" || { echo "usage: make cm-ngrok-edge NGROK_STATIC_DOMAIN=<your-static>.ngrok-free.app  (run 'make edge-offline SERVICE=customer' first)"; exit 1; }
	@command -v ngrok >/dev/null || { echo "cm-ngrok-edge: ngrok not found - install it and reserve a static domain first"; exit 1; }
	ngrok http $(NGROK_EDGE_PORT) --domain=$(NGROK_STATIC_DOMAIN)

# --- shop slice verification. SC-004 and SC-005a are enforced structurally (gateway JWT
# authorizers) and relationally (a SQL join) - they cannot be unit-tested, so they are scripted
# here and run against the real gateway. See specs/007-shop-web/research.md R9.
shop-verify-isolation: ## OPERATOR: cross-pool isolation at BOTH gateways (SHOP_TOKEN=.. BO_TOKEN=.. [CUSTOMER_TOKEN=..] [DRIVER_TOKEN=..])
	@test -n "$(SHOP_TOKEN)" && test -n "$(BO_TOKEN)" || { echo 'usage: make shop-verify-isolation SHOP_TOKEN=eyJ... BO_TOKEN=eyJ... [CUSTOMER_TOKEN=eyJ...] [DRIVER_TOKEN=eyJ...] ENV=dev'; exit 1; }
	@SHARED="$$($(AUTH_PARAM_CMD) /effy/$(ENV)/edge/api_endpoint)" || exit 1; \
	STAFF="$$($(AUTH_PARAM_CMD) /effy/$(ENV)/staff/api_endpoint)" || exit 1; \
	SHARED_API="$$SHARED" STAFF_API="$$STAFF" SHOP_TOKEN="$(SHOP_TOKEN)" BO_TOKEN="$(BO_TOKEN)" \
	CUSTOMER_TOKEN="$(CUSTOMER_TOKEN)" DRIVER_TOKEN="$(DRIVER_TOKEN)" bash scripts/verify-cross-pool.sh

# --- domain slice verification. A DNS delegation, a TLS chain, and a DKIM signature cannot
# honestly be unit-tested - they are properties of the live internet. Scripted here instead.
dns-verify: ## SC-001/002/004: delegation live, branded API trusted, raw URL still works
	@ROOT_DOMAIN="$${ROOT_DOMAIN:-effyshopping.com}" ENV="$(ENV)" \
	API_URL="$$($(AUTH_PARAM_CMD) /effy/$(ENV)/edge/api_endpoint)" \
	RAW_URL="$$($(AUTH_PARAM_CMD) /effy/$(ENV)/edge/api_default_endpoint)" \
	STAFF_API_URL="$$($(AUTH_PARAM_CMD) /effy/$(ENV)/staff/api_endpoint 2>/dev/null || true)" \
	STAFF_RAW_URL="$$($(AUTH_PARAM_CMD) /effy/$(ENV)/staff/api_default_endpoint 2>/dev/null || true)" \
		bash scripts/dns-verify.sh

# Each service is probed on the gateway it is attached to.
EDGE_HEALTH_SHARED := shop customer storefront commerce driver inventory
EDGE_HEALTH_STAFF  := admin fleet orders
EDGE_HEALTH_CATALOGUE := catalog inventory-staff
edge-health: ## Probe every service on its own gateway: healthz + readyz. Public, no token.
	@SHARED="$$($(AUTH_PARAM_CMD) /effy/$(ENV)/edge/api_endpoint)" || exit 1; \
	STAFF="$$($(AUTH_PARAM_CMD) /effy/$(ENV)/staff/api_endpoint)" || exit 1; \
	CATALOGUE="$$($(AUTH_PARAM_CMD) /effy/$(ENV)/catalogue/api_endpoint)" || exit 1; \
	TARGETS="$$SHARED=$(EDGE_HEALTH_SHARED);$$STAFF=$(EDGE_HEALTH_STAFF);$$CATALOGUE=$(EDGE_HEALTH_CATALOGUE)" bash scripts/edge-health.sh

gateway-usage: ## How full is each API gateway - routes and integrations of 300 (BY=1 lists routes per service). Read-only.
	@ENV="$(ENV)" AWS_REGION="$(AWS_REGION)" AWS_PROFILE="$(AWS_PROFILE)" BY_SERVICE="$(BY)" bash scripts/gateway-usage.sh

# 010 SC-001/002/004 + 037 FR-001/FR-017: is the platform authorized to send as its namespace?
mail-verify: ## Mail is authorized: DKIM/SPF/DMARC published, SES identity verified, sender configured
	@ROOT_DOMAIN="$${ROOT_DOMAIN:-effyshopping.com}" ENV="$(ENV)" AWS_PROFILE="$(AWS_PROFILE)" \
	AWS_REGION="$(AWS_REGION)" bash scripts/mail-verify.sh

# 037 SC-010/SC-014/SC-020: is the outcome pipeline running? Configured and running are two facts,
# and the gap between them is precisely the blindness this feature exists to remove.
mail-events-verify: ## Delivery outcomes flow: consumer subscribed + erroring?, log hygiene, alarms wired
	@ENV="$(ENV)" AWS_PROFILE="$(AWS_PROFILE)" AWS_REGION="$(AWS_REGION)" \
	bash scripts/mail-events-verify.sh

# # --- Dev cost control: stop the DB while you're not developing ---
# the DB instance is the one big always-on dev cost (the bulk of the ≈US$22/mo; its
# ~US$2.5/mo storage still bills while stopped). Everything else is pay-per-use ≈ $0
# idle, except edge-api's Secrets Manager interface endpoint (~US$9/mo) - deliberately
# left always-on for now. Caveat: AWS auto-restarts a stopped RDS instance after
# 7 days - check dev-status and re-run dev-stop if you stay away longer.

DB_INSTANCE_ID = effy-$(ENV)-db
RDS_CMD        = AWS_PROFILE=$(AWS_PROFILE) aws rds --region $(AWS_REGION)
DB_STATUS_CMD  = $(RDS_CMD) describe-db-instances --db-instance-identifier $(DB_INSTANCE_ID) --query 'DBInstances[0].DBInstanceStatus' --output text

check-dev-park:
	@if [ "$(ENV)" != "dev" ]; then \
		echo "dev-stop/dev-start REFUSED for ENV=$(ENV): the stop lever is a dev-only cost convenience."; \
		exit 1; \
	fi

dev-status: check-dev-park ## Is the dev DB billing right now? (instance state)
	@printf 'db (%s): ' "$(DB_INSTANCE_ID)"; \
	$(DB_STATUS_CMD) 2>/dev/null || echo "not found"
	@echo "(a stopped DB auto-restarts after 7 days - AWS behaviour, not ours)"

dev-stop: check-dev-park ## OPERATOR: stop the dev DB instance (compute stops billing)
	@printf 'STOP RDS %s\nContinue? [y/N] ' "$(DB_INSTANCE_ID)"; \
	read ans; [ "$$ans" = "y" ] || { echo "aborted - nothing changed"; exit 1; }
	@status=$$($(DB_STATUS_CMD)) || exit 1; \
	if [ "$$status" = "available" ]; then \
		AWS_PROFILE=$(AWS_PROFILE) bash $(INFRA_DIR)/scripts/db-schedules.sh pause $(ENV); \
		$(RDS_CMD) stop-db-instance --db-instance-identifier $(DB_INSTANCE_ID) --query 'DBInstance.DBInstanceStatus' --output text; \
		echo "db: stopping (takes a few minutes; AWS auto-restarts it after 7 days)"; \
	else \
		echo "db: status '$$status' - not running, nothing to stop"; \
	fi

dev-start: check-dev-park ## OPERATOR: start the dev DB instance and wait until it's usable
	@status=$$($(DB_STATUS_CMD)) || exit 1; \
	if [ "$$status" = "stopped" ]; then \
		$(RDS_CMD) start-db-instance --db-instance-identifier $(DB_INSTANCE_ID) --query 'DBInstance.DBInstanceStatus' --output text; \
	else \
		echo "db: status '$$status' - not stopped, nothing to start"; \
	fi; \
	echo "waiting for the DB to become available (usually 3-8 min)…"; \
	$(RDS_CMD) wait db-instance-available --db-instance-identifier $(DB_INSTANCE_ID); \
	AWS_PROFILE=$(AWS_PROFILE) bash $(INFRA_DIR)/scripts/db-schedules.sh resume $(ENV); \
	echo "db: available"
