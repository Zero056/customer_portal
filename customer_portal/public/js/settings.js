/* Customer Portal settings page. */
(function () {
	"use strict";

	var CHECKBOXES = ["widget_enabled", "verify_ssl", "allow_guest_requests"];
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

		var availability = byId("cp-availability");
		if (availability) availability.textContent = data.enabled ? "On" : "Off (switched off by Support)";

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

	/* ---------- customers ---------- */

	var CUSTOMERS = "customer_portal.api.customers.";

	function node(tag, props, kids) {
		var n = document.createElement(tag);
		Object.keys(props || {}).forEach(function (k) {
			if (k === "text") n.textContent = props[k];
			else if (k.indexOf("on") === 0) n.addEventListener(k.slice(2), props[k]);
			else n.setAttribute(k, props[k]);
		});
		(kids || []).forEach(function (kid) { n.appendChild(kid); });
		return n;
	}

	function customerAlert(message) {
		var box = byId("cp-customers-alert");
		box.textContent = message || "";
		box.hidden = !message;
	}

	var knownUsers = [];
	var hubCategories = [];

	function addUserRow(u) {
		var existing = knownUsers.filter(function (k) { return k.name === u.user; })[0];
		var pick = node("select", { "aria-label": "User" });
		pick.appendChild(node("option", { value: "", text: "Choose a user…" }));
		knownUsers.forEach(function (k) { pick.appendChild(node("option", { value: k.name, text: (k.full_name || k.name) + " · " + k.email })); });
		pick.appendChild(node("option", { value: "__new__", text: "+ New user (not in the list)" }));
		pick.value = u.user ? (existing ? u.user : "__new__") : "";

		var fullName = node("input", { type: "text", placeholder: "Full name", "aria-label": "Full name", maxlength: "140" });
		var email = node("input", { type: "email", placeholder: "Email", "aria-label": "Email", maxlength: "140" });
		var phone = node("input", { type: "tel", placeholder: "Phone", "aria-label": "Phone", maxlength: "24", pattern: "\\+?[0-9][0-9 ()\\-]{5,23}" });
		fullName.value = u.full_name || "";
		email.value = u.email || u.user || "";
		phone.value = u.phone || "";

		var chosen = u.categories || [];
		var all = hubCategories.slice();
		chosen.forEach(function (c) { if (all.indexOf(c) === -1) all.push(c); });
		var boxes = all.map(function (c) {
			var input = node("input", { type: "checkbox", value: c });
			input.checked = chosen.indexOf(c) !== -1;
			return node("label", { class: "cp-chip" }, [input, node("span", { text: c })]);
		});
		var cats = node("div", { class: "cp-chips" }, boxes.length ? boxes : [node("span", { class: "cp-hint", text: "No categories came from Support Hub. This user can use every category." })]);

		var details = node("div", { class: "cc-details" }, [fullName, email, phone]);
		function refresh() {
			var mode = pick.value;
			var isNew = mode === "__new__";
			fullName.hidden = !isNew && !mode;
			fullName.readOnly = email.readOnly = !isNew;
			details.hidden = !mode;
			fullName.required = email.required = isNew;
			phone.required = !!mode;
			if (!isNew && mode) {
				var k = knownUsers.filter(function (x) { return x.name === mode; })[0] || {};
				fullName.value = k.full_name || mode;
				email.value = k.email || mode;
				if (!phone.value) phone.value = k.mobile_no || k.phone || "";
			}
		}
		pick.addEventListener("change", function () { phone.value = ""; refresh(); });
		refresh();

		var row = node("div", { class: "cc-user" }, [
			node("div", { class: "cc-user-head" }, [pick, node("button", { type: "button", class: "cp-btn", text: "Remove", onclick: function () {
				if (byId("cc_users").children.length > 1) row.remove();
			} })]),
			details,
			node("div", { class: "cc-cats" }, [node("small", { class: "cp-hint", text: "Categories this user may use (none ticked = all)" }), cats])
		]);
		row.getUser = function () {
			var mode = pick.value;
			if (!mode) return null;
			return {
				user: mode === "__new__" ? "" : mode,
				full_name: fullName.value.trim(), email: email.value.trim(), phone: phone.value.trim(),
				categories: Array.prototype.map.call(cats.querySelectorAll("input:checked"), function (i) { return i.value; })
			};
		};
		byId("cc_users").appendChild(row);
	}

	function collectUsers() {
		return Array.prototype.map.call(document.querySelectorAll("#cc_users .cc-user"), function (r) { return r.getUser(); })
			.filter(Boolean);
	}

	function showUsers(c) {
		byId("cc_users").textContent = "";
		(c && c.users.length ? c.users : [{}]).forEach(addUserRow);
	}

	function loadCustomer() {
		return call(CUSTOMERS + "get_customer").then(showUsers).catch(function (e) { customerAlert(e.message || "Could not load the users."); });
	}

	function saveCustomer(event) {
		event.preventDefault();
		customerAlert("");
		var state = byId("cc_state");
		state.textContent = "Saving…";
		call(CUSTOMERS + "save_customer", { users: JSON.stringify(collectUsers()) }, "POST")
			.then(function (c) { showUsers(c); state.textContent = "Saved."; })
			.catch(function (e) { state.textContent = ""; customerAlert(e.message); });
	}

	function loadLookups() {
		var users = call(CUSTOMERS + "list_users").then(function (r) { knownUsers = (r || []).map(function (x) { return { name: x.name, full_name: x.full_name, email: x.email || x.name, mobile_no: x.mobile_no, phone: x.phone }; }); }).catch(function () {});
		var cats = call("customer_portal.api.proxy.call", { method: "list_request_types", payload: {} }, "POST").then(function (r) {
			var rows = r && r.data;
			rows = rows && rows.items ? rows.items : rows || [];
			hubCategories = rows.map(function (t) { return t.name; });
		}).catch(function () {});
		return Promise.all([users, cats]);
	}

	function bootCustomers() {
		if (!byId("cp-customers")) return;
		byId("cp-customer-form").addEventListener("submit", saveCustomer);
		byId("cc_add_user").addEventListener("click", function () { addUserRow({}); });
		loadLookups().then(loadCustomer);
	}

	function boot() {
		bootCustomers();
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
