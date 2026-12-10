import frappe

from customer_portal.brand import tab_icon
from frappe import _

ADMIN_ROLES = {"System Manager", "Customer Portal Admin"}


def get_context(context):
	context.favicon = tab_icon()
	if frappe.session.user == "Guest":
		frappe.local.flags.redirect_location = "/login?redirect-to=/portal/settings"
		raise frappe.Redirect

	if not (set(frappe.get_roles()) & ADMIN_ROLES):
		frappe.throw(_("You are not allowed to manage portal settings."), frappe.PermissionError)

	settings = frappe.get_cached_doc("Customer Portal Settings")
	context.no_cache = 1
	context.title = _("Portal Settings")
	context.lang = frappe.local.lang or "en"
	context.is_rtl = context.lang == "ar"
	context.portal_title = settings.portal_title or _("Customer Portal")
	context.csrf_token = frappe.sessions.get_csrf_token()
