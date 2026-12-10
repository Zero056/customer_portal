import re

import frappe

from customer_portal.brand import tab_icon
from frappe import _


def topics():
	return [
		{"icon": "✍️", "title": _("Ask for help"), "intro": _("Send a new request in under a minute."), "steps": [
			_('Open "New request" from the menu.'),
			_("Check the customer name, then choose a category."),
			_("Write a short subject and describe the problem."),
			_("Add photos or files: drop them on the Description box, paste a screenshot, or click the file area."),
			_('Choose a priority and press "Send request".'),
		], "tip": _("A screenshot of the error saves a lot of questions.")},
		{"icon": "💬", "title": _("Chat with support"), "intro": _("Everything about a request stays in one place."), "steps": [
			_('Open "Requests" and click your request.'),
			_("Type your message and press Enter. Shift+Enter starts a new line. On a phone, use the send button."),
			_("Use the paperclip to send files."),
			_('New messages appear by themselves. "typing…" means support is writing, and "Seen" means your message was read.'),
		]},
		{"icon": "🚦", "title": _("What the statuses mean"), "intro": _("The bar on each request shows how far it is."), "terms": [
			(_("Received"), _("We have your request.")),
			(_("With our team"), _("Someone is responsible for it.")),
			(_("Waiting for you"), _("Support asked something. Reply to continue.")),
			(_("Solved - please confirm"), _('Press "Yes, it is solved". If the problem is still there, reply instead.')),
			(_("Closed"), _("Finished. Open a new request if you need more help.")),
		]},
		{"icon": "⏱️", "title": _("Promised times"), "intro": _('"First reply" and "Solution" show how long is left.'), "terms": [
			(_("on track"), _("There is still plenty of time.")),
			(_("due soon"), _("The deadline is near.")),
			(_("paused"), _("The clock is stopped, for example while we wait for you.")),
			(_("late"), _("The promised time has passed.")),
		]},
		{"icon": "📞", "title": _("Ask for a phone call"), "intro": _("When writing is not enough."), "steps": [
			_("Open your request."),
			_('Open "Prefer to talk? Ask us to call you".'),
			_("Enter your number, or leave it empty to use the one on your account."),
			_('Press "Call me back".'),
		]},
	]


def get_context(context):
	context.favicon = tab_icon()
	if frappe.session.user == "Guest":
		frappe.local.flags.redirect_location = "/login?redirect-to=/portal/guide"
		raise frappe.Redirect
	settings = frappe.get_cached_doc("Customer Portal Settings")
	color = settings.primary_color or ""
	context.no_cache = 1
	context.title = _("How to use the portal")
	context.subtitle = _("Send a request, follow it, and talk to support.")
	context.brand_color = color if re.fullmatch(r"#[0-9a-fA-F]{6}", color) else "#2563eb"
	context.back_url = "/portal"
	context.is_rtl = (frappe.local.lang or settings.default_language) == "ar"
	context.topics = topics()
