"""Which customer a portal user belongs to, and which categories that customer may use."""

import frappe


def for_user(user):
	"""The enabled Portal Customer that lists this user, or None."""
	name = frappe.db.sql(
		"""select p.name from `tabPortal Customer` p join `tabPortal Customer User` u on u.parent = p.name
		where u.user = %s and p.enabled = 1 limit 1""",
		(user,),
	)
	return frappe.get_cached_doc("Portal Customer", name[0][0]) if name else None


def allowed_categories(customer, user=None):
	"""Categories this user may use. Empty set means every category.

	The user's own list wins; otherwise the customer-wide list (if any) applies."""
	for row in customer.users:
		if row.user == user:
			own = {c.strip() for c in (row.categories or "").splitlines() if c.strip()}
			if own:
				return own
	return {c.category for c in customer.categories}
