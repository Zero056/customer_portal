"""Portal methods that the customer app is allowed to proxy.

Kept free of Frappe imports so the allowlist can be unit tested in isolation.
Agent, approval, and execution methods must never be added here.
"""

ALLOWED_METHODS = frozenset(
	{
		"ping",
		"bootstrap",
		"get_dashboard",
		"get_profile",
		"update_profile",
		"list_request_types",
		"get_request_type",
		"create_request",
		"update_request",
		"confirm_request",
		"cancel_request",
		"list_requests",
		"get_request",
		"poll_request",
		"request_call",
		"reply_to_request",
		"start_conversation",
		"get_conversation",
		"list_messages",
		"send_message",
		"request_human",
		"close_conversation",
		"mark_conversation_read",
		"list_notifications",
		"mark_notification_read",
		"get_preferences",
		"update_preferences",
		"list_documents",
	}
)
