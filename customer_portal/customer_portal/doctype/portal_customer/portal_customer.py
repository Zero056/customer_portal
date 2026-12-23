import re

import frappe
from frappe import _
from frappe.model.document import Document


PHONE_RE = re.compile(r"^\+?[0-9][0-9 ()\-]{5,23}$")


class PortalCustomer(Document):
	def validate(self):
		seen = set()
		for row in self.users:
			user = (row.user or "").strip()
			if user in seen:
				frappe.throw(_("{0} is listed twice.").format(user))
			seen.add(user)
			account = frappe.db.get_value("User", user, ["email", "full_name", "mobile_no", "phone"], as_dict=True)
			if not account:
				frappe.throw(_("The user {0} does not exist.").format(user))
			row.email = account.email or user
			row.full_name = account.full_name
			row.phone = (row.phone or account.mobile_no or account.phone or "").strip()
			if not PHONE_RE.match(row.phone):
				frappe.throw(_("Enter a valid phone number for {0}.").format(user))
			row.categories = "\n".join(dict.fromkeys(c.strip() for c in (row.categories or "").splitlines() if c.strip()))
			other = frappe.db.sql(
				"""select p.name from `tabPortal Customer` p join `tabPortal Customer User` u on u.parent = p.name
				where u.user = %s and p.name != %s and p.enabled = 1 limit 1""",
				(user, self.name),
			)
			if self.enabled and other:
				frappe.throw(_("{0} already belongs to the customer {1}.").format(user, other[0][0]))
		self.categories = [c for i, c in enumerate(self.categories) if c.category not in {x.category for x in self.categories[:i]}]
