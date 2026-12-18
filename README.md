# PayPal Developer CLI

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)

The PayPal Developer CLI (`paypal`) helps you build and test PayPal integrations from your terminal:
scaffold a PayPal v6 Web SDK sample app, connect sandbox credentials, work with sandbox webhooks,
and install PayPal skills for AI coding agents.

> [!NOTE]
> The PayPal Developer CLI is not yet publicly available.

- [Telemetry](#telemetry)
- [Webhook assets](#webhook-assets)
- [Features offered by `paypal init`](#features-offered-by-paypal-init)
- [Submit issues & feedback](#submit-issues--feedback)

## Telemetry

The CLI collects usage data to help us improve it. This section lists every field it can send.

- **Turn it off:** set `DO_NOT_TRACK=1`. The CLI then sends no usage telemetry and never creates a
  device ID. Commands still make the PayPal API requests they need.
- **On by default:** the first-run prompt is for the
  [PayPal Developer Agreement](https://www.paypal.com/us/legalhub/paypal/xdeveloper-full) and
  [Privacy Statement](https://www.paypal.com/us/legalhub/paypal/privacy-full), not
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

## Features offered by `paypal init`

[`assets/init-features.json`](assets/init-features.json) lists the v6 Web SDK sample features
that `paypal init` offers. A feature is offered only when its key is in this list and the
[v6 sample](https://github.com/paypal-examples/v6-web-sdk-sample-integration) provides it at the
pinned commit. The picker, `--features` and `paypal init --list` all follow this list.

```json
{ "schemaVersion": 1, "features": ["paypal-payments"] }
```

- **What qualifies:** the feature has been reviewed for the pinned v6 sample and included in the
  curated list. Availability and sandbox testing may depend on merchant eligibility, account
  configuration, supported currency and feature-specific test data.
- **Keys:** use the key `paypal init` uses for the feature. That is the v6 sample's folder path
  under `client/components/` in kebab case, with `/` replaced by `-` (for example
  `venmoPayments/oneTimePayment` is `venmo-payments-one-time-payment`). The exception is
  `paypal-payments` (`paypalPayments/oneTimePayment`).
- **Format:** `schemaVersion` must be `1`. `features` holds lowercase kebab-case keys, at most
  500, and the file may be at most 64 KiB. If the file is missing or invalid, the CLI offers no
  features.
- **Rollout:** the CLI reads this file at the commit that `scaffold-sources-pin.json` names in
  `assets.sha` (or, when that pin can't be used, the pin the CLI ships with). A change reaches
  users only after that pin moves to a commit that contains it. Moving the pin makes the new list
  available but doesn't refresh a list already cached: `paypal init --list` reads the cached copy
  until a `paypal init` downloads the newer one.

## Submit Issues & Feedback

To report a bug or request a feature for the PayPal Developer CLI:

* Go to [**New issue**](../../issues/new/choose) and choose **Bug Report** or **Feature Request**.
* Fill in the form. For a bug, include the exact command and flags you ran and the output of `paypal version`.
* Remove client secrets, access tokens and webhook URL query strings from anything you paste.
* Select **Submit new issue**.

This repository is not accepting pull requests at this time.
