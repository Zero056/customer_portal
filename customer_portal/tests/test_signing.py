import unittest

from customer_portal.integrations.signing import (
	body_hash,
	canonical_string,
	sign,
	verify,
)


class SigningTests(unittest.TestCase):
	def test_body_hash_is_stable(self):
		self.assertEqual(body_hash(b""), body_hash(b""))
		self.assertEqual(body_hash(b'{"a":1}'), body_hash(b'{"a":1}'))
		self.assertNotEqual(body_hash(b'{"a":1}'), body_hash(b'{"a":2}'))

	def test_canonical_order_is_fixed(self):
		canonical = canonical_string(
			"tenant-a", "1700000000", "nonce", "bootstrap", "abc", "user@example.com"
		)
		self.assertEqual(
			canonical,
			"tenant-a\n1700000000\nnonce\nbootstrap\nabc\nuser@example.com",
		)

	def test_signature_is_deterministic(self):
		canonical = canonical_string("t", "1", "n", "ping", "h", "u@example.com")
		self.assertEqual(sign("s" * 32, canonical), sign("s" * 32, canonical))
		self.assertNotEqual(sign("s" * 32, canonical), sign("x" * 32, canonical))

	def test_verify_accepts_only_matching_signature(self):
		canonical = canonical_string("t", "1", "n", "ping", "h", "u@example.com")
		self.assertTrue(verify("s" * 32, canonical, sign("s" * 32, canonical)))
		self.assertFalse(verify("s" * 32, canonical, "deadbeef"))
		self.assertFalse(verify("", canonical, sign("s" * 32, canonical)))

	def test_changing_any_field_changes_signature(self):
		base = canonical_string("t", "1", "n", "ping", "h", "u@example.com")
		other = canonical_string("t", "1", "n", "bootstrap", "h", "u@example.com")
		self.assertNotEqual(sign("s" * 32, base), sign("s" * 32, other))


class ProxyAllowlistTests(unittest.TestCase):
	def test_allowlist_contains_only_portal_methods(self):
		from customer_portal.api.allowlist import ALLOWED_METHODS

		self.assertIn("bootstrap", ALLOWED_METHODS)
		self.assertIn("send_message", ALLOWED_METHODS)
		self.assertNotIn("approve_request", ALLOWED_METHODS)
		self.assertNotIn("execute_action", ALLOWED_METHODS)
		self.assertNotIn("reassign_ticket", ALLOWED_METHODS)


if __name__ == "__main__":
	unittest.main()
