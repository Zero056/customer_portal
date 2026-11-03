"""Request signing for the portal -> Support Hub API.

Pure Python on purpose: no Frappe imports, so this can be unit tested without a
site and reused by a future split deployment.
"""

import hashlib
import hmac

API_VERSION = "1"


def body_hash(body: bytes) -> str:
	return hashlib.sha256(body or b"").hexdigest()


def canonical_string(
	tenant_id: str,
	timestamp: str,
	nonce: str,
	method: str,
	body_sha256: str,
	user: str,
) -> str:
	"""Fields are joined with newlines in a fixed order.

	The vendor side must build the exact same string. Changing this function is
	an API-breaking change and requires a version bump.
	"""
	return "\n".join(
		[
			str(tenant_id),
			str(timestamp),
			str(nonce),
			str(method),
			str(body_sha256),
			str(user),
		]
	)


def sign(secret: str, canonical: str) -> str:
	return hmac.new(
		secret.encode("utf-8"),
		canonical.encode("utf-8"),
		hashlib.sha256,
	).hexdigest()


def verify(secret: str, canonical: str, signature: str) -> bool:
	if not secret or not signature:
		return False
	return hmac.compare_digest(sign(secret, canonical), signature)
