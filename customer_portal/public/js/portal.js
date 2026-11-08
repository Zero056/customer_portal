/* Customer Portal client. Talks only to the local proxy; never to the vendor directly. */
(function () {
	"use strict";

	var config = window.cp_config || {};
	var state = { boot: null };

	function call(method, payload) {
		return frappe
			.call({
				method: config.api,
				type: "POST",
				args: { method: method, payload: payload || {} }
			})
			.then(
				function (response) {
					return unwrap(response && response.message);
				},
				function (xhr) {
					throw parseError(xhr);
				}
			);
	}

	function unwrap(envelope) {
		if (!envelope || envelope.ok !== true) {
			var error = (envelope && envelope.error) || {};
			var err = new Error(error.message || "Request failed");
			err.code = error.code || "unknown";
			err.retryable = !!error.retryable;
			throw err;
		}
		return envelope.data;
	}

	function parseError(xhr) {
		var body = xhr && xhr.responseJSON;
		var envelope = body && body.message;
		if (envelope && envelope.ok === false) {
			return unwrap(envelope);
		}
		var message = (body && (body._error_message || body.exception)) || "Request failed";
		var err = new Error(message);
		err.code = "service_unavailable";
		return err;
	}

	function byId(id) {
		return document.getElementById(id);
	}

	function setText(id, value) {
		var el = byId(id);
		if (el) el.textContent = value;
	}

	function show(id) {
		var el = byId(id);
		if (el) el.hidden = false;
	}

	function hide(id) {
		var el = byId(id);
		if (el) el.hidden = true;
	}

	function showError(err) {
		var box = byId("cp-alert");
		if (!box) return;
		var message = err.message || "Something went wrong.";
		if (err.code === "module_disabled") {
			message = "The portal is currently disabled.";
		} else if (err.code === "forbidden" || err.code === "not_authenticated") {
			message = "You do not have access to this portal. Please contact your administrator.";
		} else if (err.code === "service_unavailable") {
			message = "The support service is temporarily unavailable. Please try again.";
		}
		box.textContent = message;
		box.hidden = false;
	}

	function renderBoot(data) {
		state.boot = data || {};
		hide("cp-loading");
		show("cp-view");

		var customer = state.boot.customer || {};
		var displayName = customer.customer_name || customer.name || "";
		setText("cp-user", state.boot.user || config.user || "");
		setText(
			"cp-welcome-title",
			displayName ? "Welcome, " + displayName : "Welcome"
		);
		setText(
			"cp-welcome-sub",
			state.boot.organisation ? state.boot.organisation : "Your support overview"
		);

		var counts = state.boot.counts || {};
		setText("cp-stat-open", counts.open_requests != null ? counts.open_requests : "0");
		setText("cp-stat-waiting", counts.awaiting_customer != null ? counts.awaiting_customer : "0");
		setText("cp-stat-unread", counts.unread_messages != null ? counts.unread_messages : "0");

		var unread = counts.unread_notifications || 0;
		if (unread > 0) {
			setText("cp-unread", String(unread));
			show("cp-unread");
			show("cp-dot");
			show("cp-widget-dot");
		}
	}

	function setupNavigation() {
		var sidebar = byId("cp-sidebar");
		var menu = byId("cp-menu");
		if (menu && sidebar) {
			menu.addEventListener("click", function () {
				var open = sidebar.classList.toggle("is-open");
				menu.setAttribute("aria-expanded", open ? "true" : "false");
			});
		}

		document.querySelectorAll(".cp-nav-link").forEach(function (link) {
			link.addEventListener("click", function () {
				document.querySelectorAll(".cp-nav-link").forEach(function (other) {
					other.classList.remove("is-active");
				});
				link.classList.add("is-active");
				var view = link.getAttribute("data-view") || "dashboard";
				var title = link.textContent.trim();
				setText("cp-page-title", title);
				if (view !== "dashboard") {
					var placeholder = byId("cp-placeholder");
					if (placeholder) {
						placeholder.textContent = "This section is being connected to the support service.";
					}
				}
			});
		});
	}

	function setupWidget() {
		var button = byId("cp-widget");
		var panel = byId("cp-widget-panel");
		var close = byId("cp-widget-close");
		if (!button || !panel) return;

		button.addEventListener("click", function () {
			var open = panel.hidden;
			panel.hidden = !open;
			button.setAttribute("aria-expanded", open ? "true" : "false");
			if (open) {
				panel.querySelector("button, a, input, textarea")?.focus();
			}
		});

		if (close) {
			close.addEventListener("click", function () {
				panel.hidden = true;
				button.setAttribute("aria-expanded", "false");
				button.focus();
			});
		}
	}

	function boot() {
		setupNavigation();
		setupWidget();

		call("bootstrap")
			.then(renderBoot)
			.catch(function (err) {
				hide("cp-loading");
				show("cp-view");
				showError(err);
			});
	}

	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", boot);
	} else {
		boot();
	}

	window.cp = { call: call, state: state };
})();
