"""HTTP client for the vendor-side Support Hub.

This is the only module that knows the remote API. It never imports the
Support Hub app, and it refuses to run without a configured tenant.
"""

import json

import frappe
import requests
from frappe import _

API_VERSION = "1"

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


def _reachable(url):
	"""(url, extra_headers). A site name this machine cannot look up (such as zoma.local, which only your
	browser's computer knows) is reached on 127.0.0.1 instead, with the name sent as the Host header."""
	import socket
	from urllib.parse import urlsplit, urlunsplit

	parts = urlsplit(url)
	host = parts.hostname or ""
	try:
		socket.getaddrinfo(host, parts.port or (443 if parts.scheme == "https" else 80))
		return url, {}
	except OSError:
		if parts.scheme != "http":
			return url, {}
	netloc = "127.0.0.1" + (f":{parts.port}" if parts.port else "")
	return urlunsplit(parts._replace(netloc=netloc)), {"Host": parts.netloc}


def call(method, payload=None, user=None, timeout=None):
	"""Call one Support Hub portal method and return its envelope.

	The remote envelope is `{"ok": bool, "data": ..., "error": ...}`. Transport
	failures are converted to a RemoteError with a safe, customer-facing message.
	"""
	settings, secret = _settings()
	payload = payload or {}
	user = user or frappe.session.user

	body = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")

	# ERPNext-style API access: the hub's API key and secret, sent as a token.
	headers = {
		"Accept": "application/json",
		"Content-Type": "application/json",
		"X-CP-Version": API_VERSION,
		"X-CP-User": user,
		"Authorization": f"token {settings.tenant_id}:{secret}",
	}

	url, extra = _reachable(settings.support_api_url.rstrip("/") + REQUEST_PATH.format(method=method))
	headers.update(extra)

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

	if response.status_code in (401, 403):
		raise RemoteError(
			"service_unavailable",
			_("Support Hub did not accept this portal's API key and secret. Ask your administrator to check them."),
			502,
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
