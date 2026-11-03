"""HTTP client for the vendor-side Support Hub.

This is the only module that knows the remote API. It never imports the
Support Hub app, and it refuses to run without a configured tenant.
"""

import json
import time
import uuid

import frappe
import requests
from frappe import _

from customer_portal.integrations.signing import API_VERSION, body_hash, canonical_string, sign

REQUEST_PATH = "/api/method/support_hub.support_hub.portal_api.{method}"


class RemoteError(Exception):
	def __init__(self, code, message, http_status=502, retryable=False):
		super().__init__(message)
		self.code = code
		self.message = message
		self.http_status = http_status
		self.retryable = retryable


def _settings():
	settings = frappe.get_cached_doc("Customer Portal Settings")

	if not settings.enabled:
		raise RemoteError("module_disabled", _("The customer portal is disabled."), 503)

	if not settings.support_api_url or not settings.tenant_id:
		raise RemoteError(
			"service_unavailable",
			_("The support service is not configured."),
			503,
		)

	secret = settings.get_password("shared_secret", raise_exception=False)
	if not secret:
		raise RemoteError(
			"service_unavailable",
			_("The support service is not configured."),
			503,
		)

	return settings, secret


def call(method, payload=None, user=None, timeout=None):
	"""Call one Support Hub portal method and return its envelope.

	The remote envelope is `{"ok": bool, "data": ..., "error": ...}`. Transport
	failures are converted to a RemoteError with a safe, customer-facing message.
	"""
	settings, secret = _settings()
	payload = payload or {}
	user = user or frappe.session.user

	body = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
	timestamp = str(int(time.time()))
	nonce = uuid.uuid4().hex
	digest = body_hash(body)
	canonical = canonical_string(
		settings.tenant_id, timestamp, nonce, method, digest, user
	)

	headers = {
		"Accept": "application/json",
		"Content-Type": "application/json",
		"X-CP-Version": API_VERSION,
		"X-CP-Tenant": settings.tenant_id,
		"X-CP-Timestamp": timestamp,
		"X-CP-Nonce": nonce,
		"X-CP-User": user,
		"X-CP-Body-SHA256": digest,
		"X-CP-Signature": sign(secret, canonical),
	}

	url = settings.support_api_url.rstrip("/") + REQUEST_PATH.format(method=method)

	try:
		response = requests.post(
			url,
			data=body,
			headers=headers,
			timeout=timeout or int(settings.request_timeout or 20),
			verify=bool(settings.verify_ssl),
		)
	except requests.Timeout:
		raise RemoteError(
			"service_unavailable",
			_("The support service did not respond in time. Please try again."),
			504,
			retryable=True,
		)
	except requests.RequestException:
		raise RemoteError(
			"service_unavailable",
			_("The support service is unavailable. Please try again later."),
			502,
			retryable=True,
		)

	if response.status_code >= 500:
		raise RemoteError(
			"service_unavailable",
			_("The support service is unavailable. Please try again later."),
			502,
			retryable=True,
		)

	try:
		payload_json = response.json()
	except ValueError:
		payload_json = None

	envelope = payload_json.get("message") if isinstance(payload_json, dict) else None

	if not isinstance(envelope, dict) or "ok" not in envelope:
		raise RemoteError(
			"service_unavailable",
			_("The support service returned an unexpected response."),
			502,
			retryable=True,
		)

	if not envelope.get("ok"):
		error = envelope.get("error") or {}
		status = response.status_code if 400 <= response.status_code < 500 else 502
		raise RemoteError(
			error.get("code") or "service_unavailable",
			error.get("message") or _("The request could not be completed."),
			status,
			retryable=bool(error.get("retryable")),
		)

	return envelope
