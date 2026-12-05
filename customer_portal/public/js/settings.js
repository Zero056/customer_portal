/* Customer Portal settings page. */
(function () {
	"use strict";

	var CHECKBOXES = ["widget_enabled", "verify_ssl", "enabled"];
	var NUMBERS = ["request_timeout", "max_upload_mb"];

	function byId(id) {
		return document.getElementById(id);
	}

	function call(method, args, type) {
		return frappe.call({
			method: method,
			type: type || "GET",
			args: args || {}
		}).then(
			function (response) {
				var value = response && response.message;
				if (value && value.ok === false) {
					var error = value.error || {};
					throw new Error(error.message || "Request failed");
				}
				return value;
			},
			function (xhr) {
				var body = xhr && xhr.responseJSON;
				var value = body && body.message;
				if (value && value.error) {
					throw new Error(value.error.message || "Request failed");
				}
				throw new Error(serverMessage(body) || "Request failed");
			}
		);
	}

	function serverMessage(body) {
		if (!body) return "";
		if (body._error_message) return body._error_message;
		if (body._server_messages) {
			try {
				var messages = JSON.parse(body._server_messages);
				return JSON.parse(messages[0]).message || "";
			} catch (e) {
				return "";
			}
		}
		return "";
	}

	function showAlert(message) {
		var box = byId("cp-settings-alert");
		if (!box) return;
		box.textContent = message;
		box.hidden = !message;
	}

	function fill(data) {
		Object.keys(data).forEach(function (key) {
			var el = byId(key);
			if (!el) return;
			if (el.type === "checkbox") {
				el.checked = !!data[key];
			} else {
				el.value = data[key] == null ? "" : data[key];
			}
		});

		var secretState = byId("cp-secret-state");
		if (secretState) {
			secretState.textContent = data.secret_set
				? "A secret is already configured."
				: "No secret configured yet.";
		}
	}

	function collect() {
		var payload = {};
		document.querySelectorAll("#cp-settings-form [name]").forEach(function (el) {
			if (el.name === "shared_secret") {
				if (el.value.trim()) payload.shared_secret = el.value.trim();
				return;
			}
			if (el.type === "checkbox") {
				payload[el.name] = el.checked ? 1 : 0;
			} else if (NUMBERS.indexOf(el.name) !== -1) {
				payload[el.name] = el.value === "" ? 0 : Number(el.value);
			} else {
				payload[el.name] = el.value;
			}
		});
		return payload;
	}

	function load() {
		call("customer_portal.api.settings.get_settings")
			.then(function (data) {
				fill(data || {});
			})
			.catch(function (err) {
				showAlert(err.message || "Could not load settings.");
			});
	}

	function save(event) {
		event.preventDefault();
		var state = byId("cp-save-state");
		var button = byId("cp-save");
		if (state) state.textContent = "Saving…";
		if (button) button.disabled = true;

		call("customer_portal.api.settings.update_settings", collect(), "POST")
			.then(function (data) {
				fill(data || {});
				var secret = byId("shared_secret");
				if (secret) secret.value = "";
				showAlert("");
				if (state) state.textContent = "Saved.";
				if (button) button.disabled = false;
			})
			.catch(function (err) {
				showAlert(err.message || "Could not save settings.");
				if (state) state.textContent = "";
				if (button) button.disabled = false;
			});
	}

	// Tests the saved settings, not unsaved edits in the form.
	function testConnection() {
		var state = byId("cp-save-state");
		showAlert("");
		if (state) state.textContent = "Testing…";
		call("customer_portal.api.proxy.call", { method: "ping", payload: {} }, "POST")
			.then(function () {
				if (state) state.textContent = "Connection works.";
			})
			.catch(function (err) {
				showAlert(err.message);
				if (state) state.textContent = "";
			});
	}

	function boot() {
		load();
		var test = byId("cp-test");
		if (test) test.addEventListener("click", testConnection);
		var form = byId("cp-settings-form");
		if (form) form.addEventListener("submit", save);
	}

	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", boot);
	} else {
		boot();
	}
})();
