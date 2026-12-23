import frappe
from frappe import _

from customer_portal.brand import tab_icon

no_cache = 1


def get_context(context):
	settings = frappe.get_cached_doc("Customer Portal Settings")
	context.favicon = tab_icon()
	context.title = settings.portal_title or _("Customer Portal")
	context.lang = frappe.local.lang or settings.default_language or "en"
	context.is_rtl = context.lang == "ar"
	context.available = bool(settings.enabled and settings.allow_guest_requests)
	context.primary_color = settings.primary_color or "#2563eb"
	context.logo = settings.logo
	context.user = frappe.session.user
	account = {}
	if frappe.session.user != "Guest":
		account = frappe.db.get_value("User", frappe.session.user, ["full_name", "email", "mobile_no", "phone"], as_dict=True) or {}
	context.prefill = {
		"name": account.get("full_name") or "", "email": account.get("email") or "",
		"phone": account.get("mobile_no") or account.get("phone") or "",
	}
