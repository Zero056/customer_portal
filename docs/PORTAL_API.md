# Portal API contract

What the portal page sends and expects. Support Hub must implement these as
`support_hub.support_hub.portal_api.<method>`.

Implemented today: `ping`, `bootstrap`, `list_request_types`, `get_request_type`,
`list_requests`, `get_request`, `create_request`, `reply_to_request`,
`confirm_request`. `bootstrap` returns `features: ["requests"]`, so the portal hides
chat, documents, notifications and profile until Support Hub supports them.

Every response is `{"ok": true, "data": ...}` or
`{"ok": false, "error": {"code", "message", "retryable"}}`.
Requests are signed (see `integrations/signing.py`); the server must verify the
signature, timestamp and nonce, then check the user's access on every call.
List methods return an array, or `{"items": [...]}`.

| Method | Payload | `data` |
|---|---|---|
| `ping` | | anything |
| `bootstrap` | | `{user, organisation, customer: {customer_name}, counts: {open_requests, awaiting_customer, unread_messages, unread_notifications}}` |
| `list_requests` | | `[{name, subject, status, priority, modified}]` |
| `get_request` | `{name}` | `{name, subject, status, priority, description, messages: [message], actions: [..]}` |
| `list_request_types` | | `[{name, title, description}]` (these are the Support Categories) |
| `get_request_type` | `{request_type}` | `{fields: [{fieldname, label, fieldtype, options, reqd}]}` |
| `create_request` | `{request_type, subject, priority, description, data, customer_name, site}` (`customer_name` is required; the portal server sets `site` and `sender: {name, email, phone}` from the logged-in account) | `{name}` |
| `update_request` | `{name, subject, priority, description}` | |
| `reply_to_request` | `{name, body}` | |
| `confirm_request` | `{name}` | |
| `cancel_request` | `{name, reason}` | |
| `get_conversation` | | `{name, status}` or `null` |
| `start_conversation` | | `{name, status}` |
| `list_messages` | `{conversation}` | `[message]` |
| `send_message` | `{conversation, body}` | |
| `request_human` | `{conversation}` | |
| `close_conversation` | `{conversation}` | |
| `mark_conversation_read` | `{conversation}` | |
| `list_notifications` | | `[{name, title, body, created_on, read}]` |
| `mark_notification_read` | `{name}` | |
| `get_profile` | | `{full_name, phone}` |
| `update_profile` | `{full_name, phone}` | |
| `get_preferences` | | `{email_notifications, language}` |
| `update_preferences` | `{email_notifications, language}` | |
| `list_documents` | | `[{name, title, url, date}]` (only http/https URLs are linked) |

`message` is `{author, posted_on, content, file, file_name}`.

Files (when `features` contains `attachments`): `upload_file` takes
`{name, filename, content}` and `download_file` takes `{name, file}` and returns
`{filename, content}`. `content` is base64; the limit is 10 MB.

`list_requests` rows and `get_request` may include `sla`:
`{first_response: {state, seconds_left}, resolution: {state, seconds_left}}`, where
`state` is `on_track`, `due_soon`, `breached`, `paused`, `met` or `missed`.
`actions` holds any of `reply`, `update`, `confirm`, `cancel`; the page shows
only what is listed.

`poll_request` takes `{name, typing}` and returns `{version, typing}`. Open
conversations ask every few seconds and reload the request when `version` changes.

`request_call` takes `{name, phone, note}` and records a callback request on the
ticket (offered when `features` contains `calls`).
