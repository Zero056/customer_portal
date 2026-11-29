"""Restricted proxy between the browser and the vendor-side Support Hub.

The browser never sees the tenant secret, the remote URL, or any vendor
endpoint other than the allowlisted methods below.
"""

import base64
import json
import os

import frappe
from frappe import _
from frappe.rate_limiter import rate_limit

from customer_portal.api.allowlist import ALLOWED_METHODS
from customer_portal.integrations.remote import RemoteError, call as remote_call

MAX_PAYLOAD_BYTES = 256 * 1024
HUB_MAX_UPLOAD_MB = 10


def _fail(code, message, http_status, retryable=False):
	frappe.local.response["http_status_code"] = http_status
	return {"ok": False, "error": {"code": code, "message": message, "retryable": retryable}}


@frappe.whitelist(methods=["POST"])
@rate_limit(limit=1200, seconds=60)
def call(method, payload=None):
	user = frappe.session.user
	if not user or user == "Guest":
		return _fail("not_authenticated", _("Please log in to continue."), 401)

	if method not in ALLOWED_METHODS:
		return _fail("forbidden", _("This operation is not available."), 403)

	if payload is None:
		payload = {}

	# Form-encoded requests (what the website frappe.call sends) carry objects as JSON strings.
	if isinstance(payload, str):
		if len(payload.encode("utf-8")) > MAX_PAYLOAD_BYTES:
			return _fail("payload_too_large", _("The request is too large."), 413)
		try:
			payload = json.loads(payload)
		except ValueError:
			return _fail("validation_failed", _("Invalid request payload."), 400)

	if not isinstance(payload, dict):
		return _fail("validation_failed", _("Invalid request payload."), 400)

	if method == "create_request":
		name = str(payload.get("customer_name") or "").strip()
		if not name:
			return _fail("validation_failed", _("Customer name is required."), 400)
		account = frappe.db.get_value(
			"User", user, ["full_name", "email", "mobile_no", "phone"], as_dict=True
		) or {}
		payload = dict(
			payload, customer_name=name, site=frappe.utils.get_url(),
			sender={
				"name": account.get("full_name") or user,
				"email": account.get("email") or user,
				"phone": account.get("mobile_no") or account.get("phone") or "",
			},
		)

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


def _remote(method, payload, timeout=None):
	try:
		return remote_call(method, payload, user=frappe.session.user, timeout=timeout)
	except RemoteError as exc:
		return _fail(exc.code, exc.message, exc.http_status, exc.retryable)


@frappe.whitelist(methods=["POST"])
@rate_limit(limit=60, seconds=60 * 60)
def upload(name):
	"""Multipart upload from the browser, forwarded to Support Hub in a signed request."""
	if frappe.session.user in (None, "", "Guest"):
		return _fail("not_authenticated", _("Please log in to continue."), 401)
	file = frappe.request.files.get("file")
	if not file or not file.filename:
		return _fail("validation_failed", _("Choose a file."), 400)

	settings = frappe.get_cached_doc("Customer Portal Settings")
	limit = min(int(settings.max_upload_mb or HUB_MAX_UPLOAD_MB), HUB_MAX_UPLOAD_MB)
	allowed = {e.strip().lower() for e in (settings.allowed_file_extensions or "").split(",") if e.strip()}
	if allowed and os.path.splitext(file.filename)[1][1:].lower() not in allowed:
		return _fail("validation_failed", _("This file type is not allowed."), 400)
	content = file.stream.read(limit * 1024 * 1024 + 1)
	if len(content) > limit * 1024 * 1024:
		return _fail("payload_too_large", _("Files can be at most {0} MB.").format(limit), 413)

	return _remote(
		"upload_file",
		{"name": name, "filename": file.filename, "content": base64.b64encode(content).decode()},
		timeout=60,
	)


@frappe.whitelist(methods=["GET"])
@rate_limit(limit=240, seconds=60)
def download(name, file):
	if frappe.session.user in (None, "", "Guest"):
		return _fail("not_authenticated", _("Please log in to continue."), 401)
	result = _remote("download_file", {"name": name, "file": file}, timeout=60)
	if not result.get("ok"):
		return result
	frappe.local.response.filename = result["data"]["filename"]
	frappe.local.response.filecontent = base64.b64decode(result["data"]["content"])
	frappe.local.response.type = "download"
