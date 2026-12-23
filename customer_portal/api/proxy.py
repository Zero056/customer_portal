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

from customer_portal import customers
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

	customer = customers.for_user(user)
	allowed = customers.allowed_categories(customer, user) if customer else set()
	# A portal admin (Administrator, System Manager, Customer Portal Admin) can work on this site without being linked.
	is_admin = bool(set(frappe.get_roles(user)) & {"System Manager", "Customer Portal Admin"})

	if method in ("create_request", "get_request_type"):
		if not customer and not is_admin:
			return _fail("forbidden", _("Your account is not linked to a customer. Ask your administrator."), 403)
		chosen = str(payload.get("request_type") or "").strip()
		if allowed and chosen not in allowed:
			return _fail("forbidden", _("Your account cannot use this category."), 403)

	if method == "create_request":
		account = frappe.db.get_value(
			"User", user, ["full_name", "email", "mobile_no", "phone"], as_dict=True
		) or {}
		# The customer name comes from the Portal Customer record, never from the browser.
		if customer:
			customer_name = customer.customer_name
		else:
			from customer_portal.api.customers import _hub_customer_name

			customer_name = _hub_customer_name()
		payload = dict(
			payload, customer_name=customer_name, site=frappe.utils.get_url(),
			sender={
				"name": account.get("full_name") or user,
				"email": account.get("email") or user,
				"phone": next((u.phone for u in (customer.users if customer else []) if u.user == user), None)
				or account.get("mobile_no") or account.get("phone") or "",
			},
		)

	try:
		encoded = json.dumps(payload)
	except (TypeError, ValueError):
		return _fail("validation_failed", _("Invalid request payload."), 400)

	if len(encoded.encode("utf-8")) > MAX_PAYLOAD_BYTES:
		return _fail("payload_too_large", _("The request is too large."), 413)

	try:
		envelope = remote_call(method, payload, user=user)
		return _shape(method, envelope, customer, allowed)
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


def _shape(method, envelope, customer, allowed):
	"""Show this customer's own name and only the categories it may use."""
	data = envelope.get("data")
	if method == "list_request_types" and allowed:
		rows = data.get("items") if isinstance(data, dict) else data
		rows = [r for r in rows or [] if r.get("name") in allowed or r.get("title") in allowed]
		envelope["data"] = {"items": rows} if isinstance(data, dict) else rows
	elif method == "bootstrap" and customer and isinstance(data, dict):
		data["organisation"] = customer.customer_name
		data["customer"] = dict(data.get("customer") or {}, customer_name=customer.customer_name)
	return envelope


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
