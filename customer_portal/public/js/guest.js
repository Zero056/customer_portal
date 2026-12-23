/* Public "Send a request" page: a guest only fills in the problem. */
(function () {
	"use strict";
	var form = document.getElementById("g-form");
	if (!form) return;
	var KEY = "cp_guest_contact";
	var load = document.getElementById("g-load");
	var status = document.getElementById("g-status");
	var done = document.getElementById("g-done");

	function csrf() { return window.csrf_token || (window.frappe && frappe.csrf_token) || ""; }
	function message(body) {
		var m = body && body.message;
		if (m && m.error) return m.error.message;
		if (body && body._server_messages) {
			try { return JSON.parse(JSON.parse(body._server_messages)[0]).message.replace(/<[^>]+>/g, ""); } catch (e) {}
		}
		return "Something went wrong. Please try again.";
	}
	function api(method, data) {
		var options = { method: data ? "POST" : "GET", headers: { Accept: "application/json" }, credentials: "same-origin" };
		if (data) {
			options.headers["Content-Type"] = "application/x-www-form-urlencoded";
			options.headers["X-Frappe-CSRF-Token"] = csrf();
			options.body = new URLSearchParams(data).toString();
		}
		return fetch("/api/method/customer_portal.api.guest." + method, options).then(function (r) {
			return r.json().then(function (b) {
				if (!r.ok || (b.message && b.message.ok === false)) throw new Error(message(b));
				return b.message;
			}, function () { throw new Error("Something went wrong. Please try again."); });
		});
	}
	function show(kind, text) {
		status.hidden = false;
		status.className = "cp-status cp-status--" + (kind === "err" ? "bad" : kind);
		status.textContent = "";
		if (kind === "busy") var bar = document.createElement("span"); bar.className = "cp-bar"; bar.appendChild(document.createElement("i")); status.appendChild(bar);
		status.appendChild(Object.assign(document.createElement("span"), { textContent: text }));
	}

	// Known details are filled in: the account (if signed in) or what this browser remembers.
	var remembered = {};
	try { remembered = JSON.parse(localStorage.getItem(KEY) || "{}"); } catch (e) {}
	var known = Object.assign({}, remembered, (window.CP_GUEST || {}).prefill && Object.keys(window.CP_GUEST.prefill).reduce(function (o, k) {
		if (window.CP_GUEST.prefill[k]) o[k] = window.CP_GUEST.prefill[k];
		return o;
	}, {}));
	["name", "email", "phone"].forEach(function (k) { if (known[k]) form.elements[k].value = known[k]; });

	api("form_info").then(function (info) {
		load.hidden = true;
		form.hidden = false;
		document.getElementById("g-for").textContent = info.customer ? info.customer + " · " + info.title : info.title;
		var select = form.elements.request_type;
		select.appendChild(new Option("Choose a category…", ""));
		(info.categories || []).forEach(function (c) { select.appendChild(new Option(c.title, c.name)); });
	}, function (err) {
		load.className = "cp-status cp-status--bad";
		load.textContent = err.message;
	});

	form.addEventListener("submit", function (event) {
		event.preventDefault();
		if (!form.checkValidity()) { form.reportValidity(); return; }
		var button = form.querySelector("button[type=submit]");
		var data = {};
		Array.prototype.forEach.call(form.elements, function (input) {
			if (input.name) data[input.name] = input.value.trim();
		});
		button.disabled = true;
		button.textContent = "Sending…";
		show("busy", "Sending, please wait…");
		api("create", data).then(function (result) {
			try { localStorage.setItem(KEY, JSON.stringify({ name: data.name, email: data.email, phone: data.phone })); } catch (e) {}
			var ref = result.data && result.data.name;
			form.hidden = true;
			done.hidden = false;
			document.getElementById("g-done-text").textContent = "Thank you. Your request" + (ref && ref !== "Received" ? " " + ref : "") + " was sent. We will reply to " + data.email + ".";
		}, function (err) {
			show("err", "Not sent: " + err.message + " What you typed is still here, so you can try again.");
		}).then(function () {
			button.disabled = false;
			button.textContent = "Send request";
		});
	});

	document.getElementById("g-again").addEventListener("click", function () {
		["request_type", "subject", "description"].forEach(function (k) { form.elements[k].value = ""; });
		status.hidden = true;
		done.hidden = true;
		form.hidden = false;
	});
})();
