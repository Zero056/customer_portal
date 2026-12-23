"""Requests from people without an account.

A guest can only do two things: see the category list and send one request. The customer is always
the one this site belongs to (the name comes from Support Hub), never something the visitor types.
A guest gets no way to read, reply to or list any request afterwards.
"""

import re

import frappe
from frappe import _
from frappe.rate_limiter import rate_limit
from frappe.utils import validate_email_address

from customer_portal.integrations.remote import RemoteError, call as remote_call

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
PHONE_RE = re.compile(r"^\+?[0-9][0-9 ()\-]{5,23}$")


def _settings():
	settings = frappe.get_cached_doc("Customer Portal Settings")
	if not settings.enabled or not settings.allow_guest_requests:
		frappe.throw(_("Sending a request without an account is not available."), frappe.PermissionError)
	return settings


def _fail(exc):
	frappe.local.response["http_status_code"] = exc.http_status
	return {"ok": False, "error": {"code": exc.code, "message": exc.message}}


@frappe.whitelist(allow_guest=True, methods=["GET"])
@rate_limit(limit=60, seconds=60 * 60)
def form_info():
	"""What the public form needs: the customer's name and the categories."""
	_settings()
	try:
		from customer_portal.api.customers import _hub_customer_name

		types = (remote_call("list_request_types", user="guest").get("data") or [])
		types = types.get("items") if isinstance(types, dict) else types
		return {
			"ok": True,
			"customer": _hub_customer_name(),
			"title": frappe.get_cached_doc("Customer Portal Settings").portal_title or _("Customer Portal"),
			"categories": [{"name": t.get("name"), "title": t.get("title") or t.get("name")} for t in types or []],
		}
	except RemoteError as exc:
		return _fail(exc)


@frappe.whitelist(allow_guest=True, methods=["POST"])
@rate_limit(limit=5, seconds=10 * 60)
def create(name="", email="", phone="", request_type="", subject="", description="", website=""):
	_settings()
	if website:  # a hidden field only a script fills in
		return {"ok": True, "data": {"name": "Received"}}

	name, email, phone = (str(v or "").strip() for v in (name, email, phone))
	request_type, subject, description = (str(v or "").strip() for v in (request_type, subject, description))
	if not (name and email and phone and request_type and subject and description):
		frappe.throw(_("Please fill in every field."))
	if len(name) > 140 or len(subject) > 200 or len(description) > 10000:
		frappe.throw(_("Something you wrote is too long."))
	if not (EMAIL_RE.match(email) and validate_email_address(email)):
		frappe.throw(_("Enter a valid email address."))
	if not PHONE_RE.match(phone):
		frappe.throw(_("Enter a valid phone number."))

	from customer_portal.api.customers import _hub_customer_name

	try:
		# A guest has to pick one of the categories the hub offers.
		types = remote_call("list_request_types", user="guest").get("data") or []
		types = types.get("items") if isinstance(types, dict) else types
		if request_type not in {t.get("name") for t in types or []}:
			frappe.throw(_("Choose a category from the list."))
		envelope = remote_call(
			"create_request",
			{
				"request_type": request_type, "subject": subject, "description": description,
				"customer_name": _hub_customer_name(), "site": frappe.utils.get_url(),
				"sender": {"name": name, "email": email, "phone": phone},
			},
			user=f"guest:{email.lower()}"[:140],
		)
	except RemoteError as exc:
		return _fail(exc)
	return {"ok": True, "data": envelope.get("data")}
