#!/usr/bin/env bash

set -euo pipefail

# GITHUB_TOKEN in hosted or Codespaces environments can override gh's interactive
# account. This script intentionally uses the locally authenticated gh account,
# not an unrelated integration token.
unset GITHUB_TOKEN

usage() {
  cat <<'EOF'
Usage:
  scripts/deploy-release.sh <environment> <action> [service@version ...]

Environments:
  dev
  staging
  production

Actions:
  list
  all
  release

Examples:
  scripts/deploy-release.sh dev list
  scripts/deploy-release.sh staging all
  scripts/deploy-release.sh production release payment-service@v1.2.0
  scripts/deploy-release.sh production release payment-service@v1.2.0 user-service@v1.2.0
EOF
}

if [[ "${1:-}" == "-h" || "${1:-}" == "--help" ]]; then
  usage
  exit 0
fi

for command in gh jq; do
  if ! command -v "$command" >/dev/null 2>&1; then
    echo "ERROR: $command is required." >&2
    exit 1
  fi
done

ENVIRONMENT="${1:-}"
ACTION="${2:-}"

if [[ -z "$ENVIRONMENT" ]]; then
  echo "Choose an environment:"
  echo "  1) dev"
  echo "  2) staging"
  echo "  3) production"
  read -r -p "Environment [1-3]: " environment_choice
  case "$environment_choice" in
    1) ENVIRONMENT="dev" ;;
    2) ENVIRONMENT="staging" ;;
    3) ENVIRONMENT="production" ;;
    *) echo "ERROR: Invalid environment." >&2; exit 1 ;;
  esac
fi

case "$ENVIRONMENT" in
  dev) WORKFLOW="deploy-dev.yaml" ;;
  staging) WORKFLOW="deploy-staging.yaml" ;;
  production) WORKFLOW="deploy-production.yaml" ;;
  *) echo "ERROR: Environment must be dev, staging, or production." >&2; usage >&2; exit 1 ;;
esac

if [[ -z "$ACTION" ]]; then
  echo "Choose an action:"
  echo "  1) list available releases"
  echo "  2) deploy the latest release of every service"
  echo "  3) deploy specific service releases"
  read -r -p "Action [1-3]: " action_choice
  case "$action_choice" in
    1) ACTION="list" ;;
    2) ACTION="all" ;;
    3) ACTION="release" ;;
    *) echo "ERROR: Invalid action." >&2; exit 1 ;;
  esac
fi

case "$ACTION" in
  list)
    SELECTION_MODE=""
    RELEASE_TAGS=""
    ;;
  all)
    SELECTION_MODE="all"
    RELEASE_TAGS=""
    ;;
  release)
    shift 2 || true
    RELEASE_TAGS_INPUT=("$@")

    if [[ ${#RELEASE_TAGS_INPUT[@]} -eq 0 ]]; then
      read -r -p "Service releases separated by commas (service@version): " release_tags_input
      IFS=',' read -r -a RELEASE_TAGS_INPUT <<< "$release_tags_input"
    fi

    if [[ ${#RELEASE_TAGS_INPUT[@]} -eq 0 ]]; then
      echo "ERROR: At least one service@version is required." >&2
      exit 1
    fi

    normalized_ids=()
    for release_tag in "${RELEASE_TAGS_INPUT[@]}"; do
      release_tag="${release_tag//[[:space:]]/}"
      if [[ ! "$release_tag" =~ ^[a-z0-9]+(-[a-z0-9]+)*@v[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
        echo "ERROR: Invalid release tag '$release_tag'; use service@version." >&2
        exit 1
      fi
      normalized_ids+=("$release_tag")
    done

    if [[ ${#normalized_ids[@]} -eq 0 ]]; then
      echo "ERROR: At least one service@version is required." >&2
      exit 1
    fi

    SELECTION_MODE="specific"
    RELEASE_TAGS=$(IFS=,; echo "${normalized_ids[*]}")
    ;;
  *)
    echo "ERROR: Action must be list, all, or release." >&2
    usage >&2
    exit 1
    ;;
esac

gh auth status >/dev/null

if ! REPOSITORY=$(gh repo view --json nameWithOwner --jq '.nameWithOwner'); then
  echo "ERROR: Could not identify the current GitHub repository." >&2
  exit 1
fi

if [[ "$ACTION" == "list" ]]; then
  echo "Listing available releases for $ENVIRONMENT..."
  if ! gh workflow run "$WORKFLOW" --repo "$REPOSITORY" --ref develop -f action=list; then
    echo "ERROR: GitHub rejected the workflow dispatch." >&2
    echo "The account must be able to dispatch workflows for $REPOSITORY." >&2
    echo "Run 'gh auth refresh -h github.com -s repo,workflow,read:org' and verify organization SSO authorization." >&2
    exit 1
  fi
else
  echo "Dispatching $ENVIRONMENT deployment..."
  if ! gh workflow run "$WORKFLOW" --repo "$REPOSITORY" --ref develop \
    -f action=deploy \
    -f selection_mode="$SELECTION_MODE" \
    -f "release_tags=$RELEASE_TAGS"; then
    echo "ERROR: GitHub rejected the workflow dispatch." >&2
    echo "The account must be able to dispatch workflows for $REPOSITORY." >&2
    echo "Run 'gh auth refresh -h github.com -s repo,workflow,read:org' and verify organization SSO authorization." >&2
    exit 1
  fi
fi

echo "The workflow run will appear at:"
echo "  $(gh repo view --json url --jq '.url')/actions/workflows/$WORKFLOW"
