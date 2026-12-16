# PayPal Developer CLI

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)

The PayPal Developer CLI (`paypal`) helps you build and test PayPal integrations from your terminal:
scaffold a PayPal v6 Web SDK sample app, connect sandbox credentials, work with sandbox webhooks,
and install PayPal skills for AI coding agents.

- [Requirements](#requirements)
- [Install](#install) · [Verify](#verify) · [Update](#update) · [Uninstall](#uninstall)
- [Quick start](#quick-start)
- [Telemetry](#telemetry)
- [Webhook assets](#webhook-assets)
- [Submit issues & feedback](#submit-issues--feedback)

## Requirements

- macOS on Apple Silicon (`arm64`) or Intel (`x64`)
- Node.js 20.19.0 or later for the npm install. The Homebrew and GitHub Releases builds include Node.js.

## Install

Pick one channel. Installing from more than one puts several `paypal` executables on your `PATH`;
[Verify](#verify) shows which one runs.

### Homebrew

```bash
brew install paypal/tools/developer-cli
```

### npm

```bash
npm install -g @paypal/developer-cli
```

To run it once without installing: `npx @paypal/developer-cli@latest --help`.

### GitHub Releases

Each [release](https://github.com/paypal/developer-cli/releases/latest) has a tarball per Mac
architecture:

| Mac | Asset |
|---|---|
| Apple Silicon | `paypal-v<version>-darwin-arm64.tar.gz` |
| Intel | `paypal-v<version>-darwin-x64.tar.gz` |

Download and install into `~/.local`:

```bash
VERSION=<version>                         # e.g. 1.2.0, no leading v
ARCH=$(uname -m | sed 's/x86_64/x64/')
FILE="paypal-v${VERSION}-darwin-${ARCH}.tar.gz"
BASE="https://github.com/paypal/developer-cli/releases/download/v${VERSION}"

curl -fLO "$BASE/$FILE"
mkdir -p ~/.local/share ~/.local/bin
rm -rf ~/.local/share/paypal
tar -xzf "$FILE" -C ~/.local/share                     # unpacks to ~/.local/share/paypal
ln -sf ~/.local/share/paypal/bin/paypal ~/.local/bin/paypal
```

If `~/.local/bin` isn't on your `PATH`, add it (zsh):
`echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.zshrc`, then open a new terminal.

## Verify

```bash
paypal version                  # CLI version, Node.js version, platform and arch
realpath "$(which paypal)"      # where the active paypal really lives
which -a paypal                 # every paypal on PATH
```

The `realpath` output tells you the channel:

| Path contains | Channel |
|---|---|
| `/Cellar/developer-cli/` | Homebrew |
| `/node_modules/@paypal/developer-cli/` or `~/.paypal/versions/` | npm |
| `~/.local/share/paypal/` | GitHub Releases |

To check that the download wasn't tampered with:

| Channel | Check |
|---|---|
| Homebrew | Automatic: Homebrew checks the formula's SHA-256 on every install and upgrade. |
| npm | Run `npm audit signatures` in a project that depends on the CLI to check the registry signature. |
| GitHub Releases | Each release also has a `sha256sums.txt`. In the folder and terminal you ran the install in, run `curl -fLO "$BASE/sha256sums.txt" && shasum -a 256 -c --ignore-missing sha256sums.txt`. It must print `<file>: OK`. If it prints `FAILED`, delete the download and the install. |

## Update

```bash
paypal version --check-update
```

| Installed with | Update with |
|---|---|
| Homebrew | `brew update && brew upgrade paypal/tools/developer-cli` |
| npm, global | `paypal update` or `npm install -g @paypal/developer-cli@latest` |
| npm, project dependency | `paypal update` or `npm install @paypal/developer-cli@latest` |
| npx | `npx @paypal/developer-cli@latest` always fetches the latest |
| GitHub Releases | Repeat the [GitHub Releases install](#github-releases) with the new version |

`paypal update` updates npm installs only. For other channels it prints the command to use instead.
Preview with `paypal update --dry-run`. Never run it with `sudo`; it refuses to run as root.
Run `paypal version` afterwards to confirm the new version.

## Uninstall

First run `paypal project disconnect` in each connected project. Uninstalling the CLI doesn't
remove the sandbox credentials and signing secret it stored in the macOS Keychain.

| Installed with | Remove with |
|---|---|
| Homebrew | `brew uninstall developer-cli` |
| npm | `npm uninstall -g @paypal/developer-cli` |
| GitHub Releases | `rm -rf ~/.local/share/paypal ~/.local/bin/paypal` |

Optionally remove cached samples, skills, settings and versions installed by `paypal update`:
`rm -rf ~/.paypal`.

## Quick start

```bash
paypal init                  # Scaffold the v6 Web SDK sample into ./paypal/v6-web-sdk/
cd paypal/v6-web-sdk
npm install
cp .env.example .env         # Set PAYPAL_CLIENT_ID and PAYPAL_CLIENT_SECRET
paypal project connect       # Store the same sandbox credentials in the macOS Keychain
paypal dev -- npm start      # Run the sample at http://localhost:8080
```

In a second terminal, send a signed test event to the sample's webhook handler:

```bash
paypal webhook trigger PAYMENT.CAPTURE.COMPLETED --mode local \
  --forward-to http://localhost:8080/paypal-api/webhooks/events
```

Run `paypal help` or `paypal <command> --help` for every command and flag. The project, webhook,
events and dev commands use the PayPal **sandbox** only.

On first use the CLI asks you to accept the
[PayPal Developer Agreement](https://www.paypal.com/us/legalhub/paypal/xdeveloper-full) and
[Privacy Statement](https://www.paypal.com/us/legalhub/paypal/privacy-full). It collects usage
telemetry; see [Telemetry](#telemetry) for every field, and set `DO_NOT_TRACK=1` to turn it off.

## Telemetry

The CLI collects usage data to help us improve it. This section lists every field it can send.

- **Turn it off:** set `DO_NOT_TRACK=1`. The CLI then sends no usage telemetry and never creates a
  device ID. Commands still make the PayPal API requests they need.
- **On by default:** the first-run prompt is for the Developer Agreement and Privacy Statement, not
  for telemetry. Until you accept them, or if you decline, the CLI sends only the two anonymous
  events in [Before you accept](#before-you-accept), with no device ID. After you accept, it sends
  the fields below.
- **Never collected:** credentials, tokens, file contents, `.env` values, payloads, full webhook
  URLs or stack traces. Fields hold fixed values, yes/no flags, counts, exit codes, versions or
  random IDs. The one exception is [`webhook_domain`](#project-id-and-webhook-domain), taken from a
  webhook URL you supply, which can be your own domain.
- **Persistent IDs:** `device_id` and `project_id` are stored on your machine and reused, so events
  from the same machine or project can be linked. Neither is derived from your hardware, account,
  name or folder path.

### Common fields

Any command can send these after you accept. Some appear only when relevant, such as `error_code`
on a failure.

| Field | What it holds |
|---|---|
| `command_name` | The command run, for example `init` or `webhook_create` |
| `status` | `success`, `failed` or `cancelled` |
| `error_code` | One of the CLI's fixed error codes, for example `AUTH_REQUIRED` |
| `lifecycle_stage` | `started`, `completed`, `failed`, `cancelled`, `shown` or `cli_prompt` (a prompt answer) |
| `reason` | Why a run was cancelled: `interactive` (Ctrl+C or a cancelled prompt), `force_quit` (a second Ctrl+C), `sighup` or `sigterm` |
| `duration_ms` | How long the command took |
| `cli_prompt`, `cli_prompt_source` | With `lifecycle_stage` `cli_prompt`: the choice asked (`features`, `sample` or `scope`) and how it was answered (`default`, `flag`, `interactive` or `non_interactive`) |
| `options_offered` | How many options a prompt offered |
| `invoked_as` | Whether you typed the command's full name or an alias |
| `app_name`, `app_version`, `channel` | The CLI's name, version and release channel (`dev`, `alpha`, `beta` or `release`) |
| `os`, `platform`, `architecture` | OS display name (for example `macOS`), Node.js platform ID (`darwin`) and CPU architecture (`arm64`) |
| `node_version` | Your Node.js version |
| `ai_agent` | The AI coding agent running the CLI, if any: `amp`, `claude-code`, `codex`, `copilot-cli`, `gemini-cli`, `opencode` or `other` |
| `device_id` | A random ID created after you accept and reused on every later run |
| `invocation_id`, `event_id` | Random IDs for one run and one event |
| `timestamp` | When the event happened |
| `tool`, `event_category`, `event_schema_version` | Fixed labels: `cli`; `command` or `consent`; `1` |

### Before you accept

| Event | Fields |
|---|---|
| A command run before acceptance | `app_name`, `app_version`, `channel`, `command_name`, `os`, `invocation_id`, `event_id`, `timestamp` and the fixed labels. No device ID |
| The consent screen | The same, minus `command_name`, plus `consent_stage` (`presented`, `declined` or `accepted`). `device_id` is added only on `accepted` |

### Project ID and webhook domain

**`project_id`** is a random ID created with the project's `.paypal/config.json` (by `paypal init`
or `paypal project connect`), stored in that file and reused on every run in the project. Sent by
the project, webhook, events, `init` and `dev` commands.

**`webhook_domain`** is the registrable domain of a webhook URL you supply: the label just before a
public suffix on the ICANN list (such as `.com` or `.io`), plus that suffix. The name you choose on
a hosting platform is dropped, but your own domain is sent. Sent by `webhook create`, `update`,
`get`, `trigger` and `listen`.

| Webhook URL | Sent as |
|---|---|
| `https://abc123.ngrok.io/webhooks` | `ngrok.io` |
| `https://myapp.vercel.app/hook` | `vercel.app` |
| `https://api.example.com/hook` | `example.com` |
| An IP address, or a local or internal host (for example `.local` or `.internal`) | Nothing |

The full URL, the rest of the hostname, the port, path and query are never sent.

### Per command

Each command can also send these. `paypal update` and `paypal version` send only the common fields.

| Command | Yes/no flags | Fields with values | Counts |
|---|---|---|---|
| `init` | `forced`<br>`skipped_sync` | `sample_id`: which bundled sample<br>`sample_type`: `scaffold` or `single-stack`<br>`sync_strategy`<br>`fetch_failure`: for example `network` or `timeout`<br>`source_pin`: `bundled` or `published`<br>`source_sha`: the public sample commit used | `feature_count`<br>`files_written` |
| `dev` | `child_spawn_failed` | `mode`: `run` or `print_secret`<br>`child_exit_code`: your app's numeric exit code | — |
| `project connect` | `credentials_stored`<br>`project_created`<br>`replaced_existing`<br>`migrated` | `credential_source`: `env` or `prompt`<br>`creds_phase`: `validate_failed` or `store_failed` | — |
| `project show` | `credentials_present`<br>`token_valid` | — | — |
| `project disconnect` | `credentials_disconnected`<br>`already_absent` | — | — |
| `webhook create` | `named` | `outcome`: `webhook_created` or `webhook_create_upserted` | `event_type_count` |
| `webhook update` | `url_changed`<br>`event_types_changed` | `confirmation`: `not_needed`, `flag`, `prompt`, `declined` or `refused`<br>`outcome` | `added_count`<br>`removed_count` |
| `webhook delete` | `confirmed`<br>`already_absent` | `outcome` | — |
| `webhook get` | `managed`: whether the CLI created it | — | — |
| `webhook list` | — | — | `webhook_count`<br>`managed_count` |
| `webhook list-types` | `filtered` | — | `type_count`<br>`group_count` |
| `webhook trigger` | `delivered`<br>`signed` | `mode`: `local` or `paypal-simulate`<br>`event_fidelity`: how the event was signed, for example `local_mock`<br>`local_status_class`: `2xx` to `5xx`, or `none`<br>`trigger_signal`<br>`output_format`<br>`source_pin`: `bundled` or `published`<br>`source_sha`: the public event template commit used | — |
| `webhook listen` | `rate_limited` | `mode`: `continuous` or `once`<br>`operation`: `forward` or `observe`<br>`event_fidelity`<br>`stop_reason`: `ctrl_c`<br>`output_format` | `event_filter_count`<br>`events_fetched`<br>`events_observed`<br>`events_forwarded`<br>`duplicates_skipped`<br>`local_delivery_failures`<br>`local_delivery_retries`<br>`poll_count`<br>`history_page_count`<br>`rate_limit_backoffs` |
| `events list` | `events_fetch_succeeded`<br>`filtered` | — | `event_count` |
| `skill install` | `already_installed`<br>`forced`<br>`offline` | `scope`: `global` or `project`<br>`source_status`<br>`sync_strategy`<br>`source_sha`: the public skills commit used | `link_targets` |
| `skill update` | `all_up_to_date`<br>`fell_back_to_install`<br>`partial`<br>`forced`<br>`offline` | `scope_flag`<br>`sync_strategy`<br>`source_sha` | `scopes_updated` |
| `help` | — | `help_level`: `root` or `command`<br>`output_format` | — |

## Webhook assets

This repository also hosts the webhook handler and dev-mode inbox that `paypal init` adds to the
projects it scaffolds. Any Express app can use them without the CLI. See
[`assets/webhooks/README.md`](assets/webhooks/README.md).

## Submit Issues & Feedback

To report a bug or request a feature for the PayPal Developer CLI:

* Go to [**New issue**](../../issues/new/choose) and choose **Bug Report** or **Feature Request**.
* Fill in the form. For a bug, include the exact command and flags you ran and the output of `paypal version`.
* Remove client secrets, access tokens and webhook URL query strings from anything you paste.
* Select **Submit new issue**.

This repository is not accepting pull requests at this time.
