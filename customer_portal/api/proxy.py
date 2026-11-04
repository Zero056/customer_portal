"""Restricted proxy between the browser and the vendor-side Support Hub.

The browser never sees the tenant secret, the remote URL, or any vendor
endpoint other than the allowlisted methods below.
"""

import json

import frappe
from frappe import _
from frappe.rate_limiter import rate_limit

from customer_portal.api.allowlist import ALLOWED_METHODS
from customer_portal.integrations.remote import RemoteError, call as remote_call

MAX_PAYLOAD_BYTES = 256 * 1024


def _fail(code, message, http_status, retryable=False):
	frappe.local.response["http_status_code"] = http_status
	return {"ok": False, "error": {"code": code, "message": message, "retryable": retryable}}


@frappe.whitelist(methods=["POST"])
@rate_limit(limit=240, seconds=60)
def call(method, payload=None):
	user = frappe.session.user
	if not user or user == "Guest":
		return _fail("not_authenticated", _("Please log in to continue."), 401)

	if method not in ALLOWED_METHODS:
		return _fail("forbidden", _("This operation is not available."), 403)

	if payload is None:
		payload = {}

	if not isinstance(payload, dict):
		return _fail("validation_failed", _("Invalid request payload."), 400)

	try:
		encoded = json.dumps(payload)
	except (TypeError, ValueError):
		return _fail("validation_failed", _("Invalid request payload."), 400)

	if len(encoded.encode("utf-8")) > MAX_PAYLOAD_BYTES:
		return _fail("payload_too_large", _("The request is too large."), 413)

	try:
		return remote_call(method, payload, user=user)
	except RemoteError as exc:
		return _fail(exc.code, exc.message, exc.http_status, exc.retryable)
	except Exception:
		frappe.log_error(frappe.get_traceback(), "Customer Portal proxy error")
		return _fail(
			"service_unavailable",
			_("The support service is unavailable. Please try again later."),
			502,
			retryable=True,
		)
