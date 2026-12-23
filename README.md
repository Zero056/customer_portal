# Customer Portal

A standalone, customer-facing portal for the **Support Hub** platform.

This app is designed to be installed on the **customer's own Frappe/ERPNext
server**. It does **not** contain the Support Hub code, the AI layer, the
approval engine, the execution engine, or any agent-side logic. It is a thin
UI + signed API client.

```
Customer server                         Your server
┌──────────────────────────┐            ┌──────────────────────────────┐
│ customer_portal (this)    │  HTTPS     │ support_hub (vendor-only)     │
│  /portal/* pages          │ ─────────► │  tickets, AI, approvals,      │
│  signed proxy             │  signed    │  execution, agent workspace   │
│  no support data          │  requests  │  tenant registry              │
└──────────────────────────┘            └──────────────────────────────┘
```

## Why a separate app

Python apps on a server are readable by whoever controls that server. Splitting
the app does not hide *this* app's source — it keeps the **valuable** code
(AI orchestration, approval policy, execution engine, agent workspace) on the
vendor side where the customer never receives it.

## Requirements

- Frappe Framework v15
- Python 3.10+
- Network access from the customer server to the Support Hub HTTPS endpoint
- An API key and secret issued by the Support Hub administrator

ERPNext is **not** required by this app.

## Installation

```bash
cd /path/to/bench
bench get-app https://your-git-host/customer_portal.git --branch main
bench --site your-site install-app customer_portal
```

Then configure the portal in one of two places:

- **Portal UI:** open `/portal/settings` as a user with the `Customer Portal Admin`
  or `System Manager` role.
- **Desk:** open **Customer Portal Settings**.

The support icon is **hidden by default**. It only appears on `/portal` after
you enable **Show the floating support icon** in `/portal/settings` (or tick
**Enable Floating Support Icon** in Desk). This lets you finish branding and
the remote connection before exposing the entry point to customers. Assign the
`Customer Portal Admin` role to the person who should manage these settings.

| Field | Meaning |
|---|---|
| Enable Portal | Master switch |
| Portal Title / Logo / Primary Color | Branding |
| Hub URL | `https://support.example.com` |
| API Key | Issued by the vendor |
| API Secret | 32+ characters, issued by the vendor |
| Request Timeout | 5–120 seconds |
| Verify TLS Certificate | Keep enabled in production |
| Widget | Position, greeting, enable/disable |
| Uploads | Max size, allowed extensions |

The portal is served at `/portal`.

### Customers and who can open tickets

Create a **Portal Customer** in Desk for each customer company. List the users who may
open tickets for it, and optionally the Support Hub categories it may use (empty means
all). A user who is not listed on an enabled customer cannot create a ticket, the
customer name on a ticket comes from this record, and a user can belong to only one
enabled customer.

## Security model

- Every request is signed with HMAC-SHA256 over
  `tenant, timestamp, nonce, method, body_sha256, user`.
- The browser never sees the tenant secret or the remote URL; it calls a
  local allowlisted proxy.
- Only portal methods are proxied. Agent, approval, and execution methods are
  not in the allowlist and cannot be reached from this app.
- The vendor side must re-validate the user, the tenant, the customer scope,
  and every permission on every request. This app is treated as untrusted.
- No support data is stored locally.

**Limit to understand:** the customer controls their server, so they can read
the tenant secret stored there. A tenant secret can only act within that
tenant, and the vendor must still enforce user-level access. If the customer
is the end business and its portal users are its own customers, a tenant admin
can technically impersonate those users. Use per-user remote tokens or an
identity provider if that is not acceptable.

## Development

```bash
cd apps/customer_portal
python3 -m unittest customer_portal.tests.test_signing
```

The app is installed on `zoma.local` for development verification only. For
production, install it on the customer's own site; it must not be deployed on
the vendor's Support Hub site.

## License

MIT
# customer_portal
