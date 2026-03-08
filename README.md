# chuckd-action

GitHub Action to install [chuckd](https://github.com/anentropic/chuckd) — a CLI tool for validating schema compatibility without a Schema Registry.

## Usage

Add chuckd to your CI workflow and validate schema evolution compatibility on every pull request:

```yaml
steps:
  - uses: actions/checkout@v4

  - uses: anentropic/chuckd-action@v1

  - name: Check schema compatibility
    run: |
      chuckd schemas/user-v1.json schemas/user-v2.json \
        --format JSON_SCHEMA \
        --compatibility BACKWARD
```

### With explicit options

```yaml
steps:
  - uses: actions/checkout@v4

  - uses: anentropic/chuckd-action@v1
    with:
      schema-file: schemas/user-v2.json
      previous-schemas: schemas/user-v1.json
      format: JSON_SCHEMA
      compatibility: BACKWARD

  - name: Check schema compatibility
    run: chuckd "${{ env.PREVIOUS_SCHEMAS }}" "${{ env.SCHEMA_FILE }}" --format "${{ env.FORMAT }}" --compatibility "${{ env.COMPATIBILITY }}"
```

### Pin to a specific version

```yaml
- uses: anentropic/chuckd-action@v1
  with:
    version: '1.0.2'
```

## Inputs

| Input | Description | Required | Default |
|-------|-------------|----------|---------|
| `schema-file` | Path to the new schema file being validated | No | — |
| `previous-schemas` | Space-separated paths to previous schema file(s) | No | — |
| `format` | Schema format: `JSON_SCHEMA`, `AVRO`, `PROTOBUF` | No | — |
| `compatibility` | Compatibility mode: `BACKWARD`, `FORWARD`, `FULL`, `NONE` | No | — |
| `log-level` | Log verbosity: `DEBUG`, `INFO`, `WARN`, `ERROR` | No | — |
| `version` | Pin to a specific chuckd version (e.g. `1.0.2`). Must be compatible with `1.0.x`. | No | Latest `1.0.x` |
| `base-ref` | Base git ref for git-compare mode (Phase 4) | No | — |
| `github-token` | GitHub token for API requests and artifact downloads | No | `${{ github.token }}` |

## Supported Platforms

This action downloads pre-built native binaries. The following runner platforms are supported:

| Runner | Architecture | Support |
|--------|-------------|---------|
| `ubuntu-*` | x86_64 | Supported |
| `ubuntu-*` | aarch64 (ARM64) | Supported |

**macOS and Windows are not supported** in v1. The chuckd binary is a native executable compiled for Linux only.

For macOS or Windows CI needs, use the Docker image instead:

```yaml
container:
  image: anentropic/chuckd:latest
```

## Version Compatibility

This action uses an **Advance-and-Declare (A+D)** versioning strategy:

- The action has a hardcoded compatible range: currently `1.0.x`
- **By default**, the action downloads the latest compatible release from GitHub
- **To pin** a specific version, set the `version` input (must be `1.0.x`)
- **Incompatible versions** (e.g. `2.0.0` or `1.1.0`) are rejected with a clear error

When chuckd releases a `2.0.0`, a new major version of this action (`anentropic/chuckd-action@v2`) will be released with the updated compatible range.

### How version resolution works

1. If `version` input is set: validates it starts with `1.0.` and uses it
2. If no `version` input: queries GitHub API (`GET /repos/anentropic/chuckd/releases`) for the latest non-draft, non-prerelease release with a tag starting with `1.0.`

## License

MIT — see [LICENSE](LICENSE)
