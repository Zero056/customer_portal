"""Security-surface tests that do not need a database."""

import unittest

from customer_portal.api import settings


class SettingsSurfaceTests(unittest.TestCase):
	def test_secret_is_write_only(self):
		self.assertNotIn("shared_secret", settings.SAFE_FIELDS)
		self.assertNotIn("shared_secret", settings.WRITABLE_FIELDS)

	def test_connection_fields_are_writable_by_admins_only(self):
		for field in ("support_api_url", "tenant_id"):
			self.assertIn(field, settings.WRITABLE_FIELDS)
			self.assertIn(field, settings.SAFE_FIELDS)

	def test_checkbox_and_int_fields_are_declared(self):
		self.assertTrue((settings.CHECK_FIELDS - {"enabled"}).issubset(set(settings.WRITABLE_FIELDS)))
		self.assertNotIn("enabled", settings.WRITABLE_FIELDS)
		self.assertTrue(settings.INT_FIELDS.issubset(set(settings.WRITABLE_FIELDS)))

	def test_no_arbitrary_fields_are_writable(self):
		allowed = set(settings.WRITABLE_FIELDS)
		self.assertNotIn("modified", allowed)
		self.assertNotIn("owner", allowed)
		self.assertNotIn("docstatus", allowed)


if __name__ == "__main__":
	unittest.main()
