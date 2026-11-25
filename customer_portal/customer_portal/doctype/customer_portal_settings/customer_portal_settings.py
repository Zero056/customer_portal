import re
from urllib.parse import urlparse

import frappe
from frappe import _
from frappe.model.document import Document

TENANT_RE = re.compile(r"^[a-z0-9][a-z0-9-]{2,40}$")


class CustomerPortalSettings(Document):
	def validate(self):
		"""Validate connection fields only when they are being configured.

		The portal must stay saveable before the remote connection exists so an
		administrator can enable the support icon (or change branding) first.
		Remote calls still fail closed in ``integrations.remote`` until all three
		connection values are present.
		"""
		url = (self.support_api_url or "").strip().rstrip("/")
		self.support_api_url = url
		self.tenant_id = (self.tenant_id or "").strip().lower()

		secret = self.get_password("shared_secret", raise_exception=False) or ""
		connected = bool(url or self.tenant_id or secret)

		if connected and not (url and self.tenant_id and secret):
			frappe.throw(
				_("Support API URL, Tenant ID and Shared Secret must be configured together.")
			)

		if url and not (url.startswith("https://") or url.startswith("http://")):
			frappe.throw(_("Support API URL must be an absolute HTTP(S) URL."))

		# Plain HTTP to this same machine never crosses a network, so it is safe for local testing.
		local = urlparse(url).hostname in ("127.0.0.1", "localhost")
		if url and not url.startswith("https://") and not (local or frappe.conf.developer_mode):
			frappe.throw(_("Support API URL must use HTTPS outside developer mode."))

		if self.tenant_id and not TENANT_RE.match(self.tenant_id):
			frappe.throw(_("Tenant ID must be 3-41 lowercase letters, digits or hyphens."))

		if secret and len(secret) < 32:
			frappe.throw(_("Shared secret must be at least 32 characters."))

		if not (5 <= int(self.request_timeout or 0) <= 120):
			frappe.throw(_("Request timeout must be between 5 and 120 seconds."))

		if not (1 <= int(self.max_upload_mb or 0) <= 100):
			frappe.throw(_("Max upload size must be between 1 and 100 MB."))
