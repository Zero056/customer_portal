"""Calls that Support Hub makes to this portal site.

ERPNext-style API access: Support Hub sends `Authorization: token key:secret` with the API key
and secret of a user on this site, and Frappe signs that user in. Only portal admins may call it.
"""

import frappe
from frappe import _

ADMIN_ROLES = {"System Manager", "Customer Portal Admin"}


@frappe.whitelist(methods=["POST"])
def ping():
	if not (set(frappe.get_roles()) & ADMIN_ROLES):
		frappe.throw(_("This user cannot manage the portal."), frappe.PermissionError)

	# Support Hub decides whether this portal is on. It sends its state with every check.
	try:
		sent = frappe.parse_json(frappe.request.get_data(as_text=True) or "{}")
	except Exception:
		sent = {}
	settings = frappe.get_cached_doc("Customer Portal Settings")
	if isinstance(sent, dict) and "enabled" in sent:
		wanted = 1 if sent["enabled"] in (1, True, "1") else 0
		if wanted != int(bool(settings.enabled)):
			frappe.db.set_single_value("Customer Portal Settings", "enabled", wanted)
			frappe.clear_document_cache("Customer Portal Settings", "Customer Portal Settings")
			settings = frappe.get_cached_doc("Customer Portal Settings")

	return {"ok": True, "data": {"api_key": settings.tenant_id, "portal_enabled": bool(settings.enabled)}}
