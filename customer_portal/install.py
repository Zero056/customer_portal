import frappe

DEFAULTS = {
	"enabled": 1,
	"portal_title": "Customer Portal",
	"primary_color": "#2563eb",
	"default_language": "en",
	"request_timeout": 20,
	"verify_ssl": 1,
	"max_upload_mb": 25,
	"allowed_file_extensions": "pdf,png,jpg,jpeg,webp,docx,xlsx,csv,txt,mp3,m4a,ogg,webm,wav",
	"widget_enabled": 0,
	"widget_position": "right",
	"widget_greeting": "Hello. How can we help you today?",
}


def before_install():
	"""Create roles before DocType permissions are synced."""
	ensure_roles()


def after_install():
	"""Seed presentation defaults only.

	The remote connection fields (API URL, tenant, secret) are intentionally left
	empty so the portal never starts in a half-configured state.
	"""
	ensure_roles()
	for field, value in DEFAULTS.items():
		frappe.db.set_single_value("Customer Portal Settings", field, value)
	frappe.db.commit()


def ensure_roles():
	if frappe.db.exists("Role", "Customer Portal Admin"):
		return
	frappe.get_doc(
		{
			"doctype": "Role",
			"role_name": "Customer Portal Admin",
			"desk_access": 1,
		}
	).insert(ignore_permissions=True)
