"""Customer-side settings API.

Only presentation and connection settings are writable. The shared secret is
write-only and is never returned by any endpoint.
"""

import frappe
from frappe import _
from frappe.utils import cint, sbool

ADMIN_ROLES = {"System Manager", "Customer Portal Admin"}

SAFE_FIELDS = (
	"enabled",
	"portal_title",
	"primary_color",
	"default_language",
	"maintenance_message",
	"support_api_url",
	"tenant_id",
	"request_timeout",
	"verify_ssl",
	"widget_enabled",
	"allow_guest_requests",
	"widget_position",
	"widget_greeting",
	"max_upload_mb",
	"allowed_file_extensions",
)

# "enabled" is shown but never written here: Support Hub switches the portal on and off.
WRITABLE_FIELDS = tuple(f for f in SAFE_FIELDS if f != "enabled")

CHECK_FIELDS = {"enabled", "verify_ssl", "widget_enabled", "allow_guest_requests"}
INT_FIELDS = {"request_timeout", "max_upload_mb"}


def _require_admin():
	user = frappe.session.user
	if not user or user == "Guest":
		frappe.throw(_("Please log in to continue."), frappe.PermissionError)

	if not (set(frappe.get_roles(user)) & ADMIN_ROLES):
		frappe.throw(_("You are not allowed to change portal settings."), frappe.PermissionError)


def _serialize(doc):
	data = {field: doc.get(field) for field in SAFE_FIELDS}
	for field in CHECK_FIELDS:
		data[field] = bool(data.get(field))
	for field in INT_FIELDS:
		data[field] = cint(data.get(field))
	data["secret_set"] = bool(doc.get_password("shared_secret", raise_exception=False))
	return data


@frappe.whitelist(methods=["GET"])
def get_settings():
	_require_admin()
	return _serialize(frappe.get_single("Customer Portal Settings"))


@frappe.whitelist(methods=["POST"])
def update_settings(**kwargs):
	_require_admin()
	doc = frappe.get_single("Customer Portal Settings")

	for field in WRITABLE_FIELDS:
		if field not in kwargs:
			continue
		value = kwargs.get(field)
		if field in CHECK_FIELDS:
			value = sbool(value)
		elif field in INT_FIELDS:
			value = cint(value)
		doc.set(field, value)

	secret = (kwargs.get("shared_secret") or "").strip()
	if secret:
		doc.shared_secret = secret

	doc.save()
	return _serialize(doc)
