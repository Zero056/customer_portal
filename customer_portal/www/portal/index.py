import frappe

from customer_portal.brand import tab_icon
from frappe import _


def get_context(context):
	context.favicon = tab_icon()
	if frappe.session.user == "Guest":
		frappe.local.flags.redirect_location = "/login?redirect-to=/portal"
		raise frappe.Redirect

	settings = frappe.get_cached_doc("Customer Portal Settings")

	context.no_cache = 1
	context.title = settings.portal_title or _("Customer Portal")
	context.lang = frappe.local.lang or settings.default_language or "en"
	context.is_rtl = context.lang == "ar"
	context.user = frappe.session.user
	context.csrf_token = frappe.sessions.get_csrf_token()

	context.portal_enabled = bool(settings.enabled)
	context.setup_required = not (settings.support_api_url and settings.tenant_id)
	context.maintenance_message = settings.maintenance_message
	context.widget_enabled = bool(settings.widget_enabled) and context.portal_enabled
	context.widget_position = settings.widget_position or "right"
	context.widget_greeting = settings.widget_greeting or _("Hello. How can we help you today?")
	context.logo = settings.logo
	context.primary_color = settings.primary_color or "#2563eb"
	context.default_language = settings.default_language or "en"
	context.max_upload_mb = min(int(settings.max_upload_mb or 10), 10)  # Support Hub's limit
	context.allowed_file_extensions = settings.allowed_file_extensions or ""
	context.can_manage = bool(
		set(frappe.get_roles()) & {"System Manager", "Customer Portal Admin"}
	)
