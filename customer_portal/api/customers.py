"""Customer-side admin API for Portal Customers (who may open tickets, and in which categories)."""

import json
import re

import frappe
from frappe import _
from frappe.utils import cint, sbool

from customer_portal.api.settings import _require_admin

SPLIT = re.compile(r"[\s,;]+")


def _words(value):
	if isinstance(value, (list, tuple)):
		value = "\n".join(str(v) for v in value)
	return [w for w in SPLIT.split(str(value or "")) if w] if value else []


def _people(value):
	"""[{user, full_name, email, phone, categories}] from JSON."""
	if isinstance(value, str):
		try:
			value = json.loads(value)
		except ValueError:
			frappe.throw(_("The users could not be read."))
	people = []
	for item in value or []:
		item = item or {}
		people.append({
			"user": str(item.get("user") or "").strip(),
			"full_name": str(item.get("full_name") or "").strip(),
			"email": str(item.get("email") or "").strip().lower(),
			"phone": str(item.get("phone") or "").strip(),
			"categories": _lines(item.get("categories")),
		})
	return people


def _ensure_user(person):
	"""Return the User name. An existing user is used as is; a new one is created from the typed details."""
	if person["user"] and frappe.db.exists("User", person["user"]):
		if person["phone"] and not frappe.db.get_value("User", person["user"], "mobile_no"):
			frappe.db.set_value("User", person["user"], "mobile_no", person["phone"])
		return person["user"]
	email = person["email"] or person["user"].lower()
	if not email or not frappe.utils.validate_email_address(email):
		frappe.throw(_("Enter a valid email address for the new user."))
	if not person["full_name"] or not person["phone"]:
		frappe.throw(_("A new user needs a name, an email and a phone number."))
	if frappe.db.exists("User", email):
		return email
	frappe.get_doc({
		"doctype": "User", "email": email, "first_name": person["full_name"], "mobile_no": person["phone"],
		"user_type": "Website User", "send_welcome_email": 0, "enabled": 1,
	}).insert()
	return email


def _lines(value):
	if isinstance(value, (list, tuple)):
		return [str(v).strip() for v in value if str(v).strip()]
	return [line.strip() for line in str(value or "").replace(";", "\n").splitlines() if line.strip()]


def _row(doc):
	return {
		"name": doc.name,
		"customer_name": doc.customer_name,
		"enabled": bool(doc.enabled),
		"users": [
			{"user": u.user, "full_name": u.full_name, "email": u.email or u.user, "phone": u.phone,
			 "categories": [c for c in (u.categories or "").splitlines() if c]}
			for u in doc.users
		],
		"categories": [c.category for c in doc.categories],
		"modified": str(doc.modified),
		"modified_by": doc.modified_by,
	}


def _hub_customer_name():
	"""The customer's name as Support Hub knows it (this portal's connection belongs to one customer)."""
	try:
		from customer_portal.integrations.remote import RemoteError, call as remote_call

		data = remote_call("bootstrap").get("data") or {}
		name = data.get("organisation") or (data.get("customer") or {}).get("customer_name")
		if name:
			return str(name).strip()[:140]
	except Exception:
		pass
	return (frappe.get_cached_doc("Customer Portal Settings").portal_title or "Customer").strip()[:140]


def _current():
	name = frappe.db.get_value("Portal Customer", {}, "name", order_by="creation asc")
	return frappe.get_doc("Portal Customer", name) if name else None


@frappe.whitelist(methods=["GET"])
def get_customer():
	"""This site's customer and the users who can open tickets."""
	_require_admin()
	doc = _current()
	if doc:
		return _row(doc)
	return {"name": None, "customer_name": _hub_customer_name(), "enabled": True, "users": [], "categories": []}


@frappe.whitelist(methods=["POST"])
def save_customer(users="", enabled=1):
	"""Replace the users (and their categories) of this site's customer. Creates the customer record on first save."""
	_require_admin()
	people = _people(users)
	if not people:
		frappe.throw(_("Add at least one user."))
	names = [_ensure_user(p) for p in people]
	if len(set(names)) != len(names):
		frappe.throw(_("A user is listed twice."))

	doc = _current() or frappe.new_doc("Portal Customer")
	if doc.is_new():
		doc.customer_name = _hub_customer_name()
	doc.enabled = 1 if sbool(enabled) else 0
	doc.set("users", [
		{"user": n, "phone": p["phone"], "categories": "\n".join(p["categories"])} for n, p in zip(names, people)
	])
	doc.save()
	return _row(doc)


@frappe.whitelist(methods=["GET"])
def list_users():
	"""Existing users an admin can attach to a customer."""
	_require_admin()
	return frappe.get_all(
		"User", filters={"enabled": 1, "name": ["not in", ["Administrator", "Guest"]]},
		fields=["name", "full_name", "email", "mobile_no", "phone"], order_by="full_name", limit=500,
	)
