/* Customer Portal client. Talks only to the local proxy; never to the vendor directly.
 * Payload and response shapes are described in docs/PORTAL_API.md.
 * All remote data is written with textContent, never as HTML. */
(function () {
	"use strict";

	var config = window.cp_config || {};
	var state = { boot: null, ticket: 0 };
	var PRIORITIES = ["Low", "Medium", "High", "Urgent"];

	/* ---------- transport ---------- */

	function failure(envelope, fallback) {
		var error = (envelope && envelope.error) || {};
		var err = new Error(error.message || fallback || "Request failed");
		err.code = error.code || "service_unavailable";
		return err;
	}

	function call(method, payload) {
		return new Promise(function (resolve, reject) {
			frappe
				.call({ method: config.api, type: "POST", args: { method: method, payload: payload || {} } })
				.then(
					function (response) {
						var envelope = response && response.message;
						if (envelope && envelope.ok === true) resolve(envelope.data);
						else reject(failure(envelope));
					},
					function (xhr) {
						var body = xhr && xhr.responseJSON;
						reject(failure(body && body.message, body && body._error_message));
					}
				);
		});
	}

	/* ---------- DOM helpers ---------- */

	function byId(id) {
		return document.getElementById(id);
	}

	function el(tag, attrs, children) {
		var node = document.createElement(tag);
		Object.keys(attrs || {}).forEach(function (key) {
			var value = attrs[key];
			if (value == null || value === false) return;
			if (key === "text") node.textContent = String(value);
			else if (key === "class") node.className = value;
			else if (key.indexOf("on") === 0) node.addEventListener(key.slice(2), value);
			else node.setAttribute(key, value === true ? "" : value);
		});
		(children || []).forEach(function (child) {
			if (child) node.appendChild(child);
		});
		return node;
	}

	function list(data) {
		if (Array.isArray(data)) return data;
		return (data && Array.isArray(data.items) && data.items) || [];
	}

	function formatDate(value) {
		if (!value) return "";
		var date = new Date(String(value).replace(" ", "T"));
		return isNaN(date.getTime()) ? String(value) : date.toLocaleString();
	}

	function flash(id, message) {
		var box = byId(id);
		if (!box) return;
		box.textContent = message || "";
		box.hidden = !message;
		if (message) box.scrollIntoView({ block: "nearest" });
	}

	function showError(err) {
		flash("cp-alert", (err && err.message) || "Something went wrong.");
	}

	function notify(message) {
		flash("cp-notice", message);
	}

	function empty(message) {
		return el("div", { class: "cp-placeholder" }, [el("p", { text: message })]);
	}

	function button(label, onClick, primary) {
		return el("button", {
			type: "button",
			class: "cp-btn" + (primary ? " cp-btn--primary" : ""),
			text: label,
			onclick: onClick
		});
	}

	var SLA_TEXT = { on_track: "on track", due_soon: "due soon", breached: "late", paused: "paused", met: "met", missed: "missed" };

	function duration(seconds) {
		var s = Math.abs(seconds);
		if (s >= 86400) return Math.floor(s / 86400) + "d " + Math.floor((s % 86400) / 3600) + "h";
		if (s >= 3600) return Math.floor(s / 3600) + "h " + Math.floor((s % 3600) / 60) + "m";
		return Math.max(1, Math.floor(s / 60)) + "m";
	}

	function slaBadges(sla) {
		var items = [["first_response", "First reply"], ["resolution", "Solution"]].filter(function (k) { return sla && sla[k[0]]; });
		return el("div", { class: "cp-slas" }, items.map(function (k) {
			var info = sla[k[0]];
			var time = "";
			if (info.state === "on_track" || info.state === "due_soon" || info.state === "paused") time = " · " + duration(info.seconds_left) + " left";
			else if (info.state === "breached") time = " by " + duration(info.seconds_left);
			return el("span", { class: "cp-sla cp-sla--" + info.state, text: k[1] + ": " + SLA_TEXT[info.state] + time });
		}));
	}

	function field(label, name, type, value, options) {
		var input;
		if (type === "textarea") {
			input = el("textarea", { name: name, rows: 4 });
		} else if (type === "select") {
			input = el("select", { name: name }, (options || []).map(function (option) {
				var item = typeof option === "string" ? { value: option, label: option } : option;
				return el("option", { value: item.value, text: item.label });
			}));
		} else {
			input = el("input", { name: name, type: type || "text" });
		}
		if (type === "checkbox") {
			input.checked = !!value;
			return el("label", { class: "cp-switch" }, [input, el("span", { text: label })]);
		}
		if (value != null) input.value = value;
		return el("label", { class: "cp-field" }, [el("span", { text: label }), input]);
	}

	function values(form) {
		var data = {};
		Array.prototype.forEach.call(form.elements, function (input) {
			if (!input.name) return;
			data[input.name] = input.type === "checkbox" ? (input.checked ? 1 : 0) : input.value.trim();
		});
		return data;
	}

	/* The status line under a form's button: a loading bar while sending, then the result. */
	function setStatus(control, state, text) {
		var box = control && control.form && control.form.querySelector(".cp-status");
		if (!box) return;
		box.hidden = !state;
		box.className = "cp-status" + (state ? " cp-status--" + state : "");
		box.querySelector(".cp-bar").hidden = state !== "busy";
		box.querySelector(".cp-status-text").textContent = text || "";
		if (state && state !== "busy") box.scrollIntoView({ block: "nearest" });
	}

	/* Disable the control while a write is running so it cannot be sent twice.
	 * A form shows a loading bar, then success or failure. On failure nothing the user typed is cleared. */
	function run(control, promise, done) {
		flash("cp-alert", "");
		notify("");
		var label = control && control.type === "submit" ? control.textContent : null;
		if (control) control.disabled = true;
		if (label) control.textContent = "Sending…";
		setStatus(control, "busy", "Sending, please wait…");
		function restore() {
			if (control) control.disabled = false;
			if (label) control.textContent = label;
		}
		promise.then(
			function (data) {
				restore();
				setStatus(control, "ok", "Done.");
				if (done) done(data);
			},
			function (err) {
				restore();
				var message = (err && err.message) || "Something went wrong.";
				setStatus(control, "bad", "Not sent: " + message + " What you typed is still here. Fix it if needed and press the button again.");
				showError(err);
			}
		);
	}

	function form(fields, submitLabel, onSubmit) {
		var submit = el("button", { type: "submit", class: "cp-btn cp-btn--primary", text: submitLabel });
		var status = el("div", { class: "cp-status", role: "status", "aria-live": "polite", hidden: true }, [
			el("div", { class: "cp-bar" }, [el("i")]),
			el("span", { class: "cp-status-text" })
		]);
		var node = el("form", { class: "cp-form cp-form-section" }, fields.concat([el("div", {}, [submit]), status]));
		node.addEventListener("submit", function (event) {
			event.preventDefault();
			onSubmit(values(node), submit);
		});
		return node;
	}

	function table(headings, rows) {
		return el("div", { class: "cp-table-wrap" }, [
			el("table", { class: "cp-table" }, [
				el("thead", {}, [el("tr", {}, headings.map(function (h) { return el("th", { text: h }); }))]),
				el("tbody", {}, rows)
			])
		]);
	}

	/* What each status means to the customer: [label, step on the progress bar, tone]. */
	var STATUS = {
		New: ["Received", 0, "blue"], Open: ["Received", 0, "blue"], Assigned: ["With our team", 1, "blue"],
		"In Progress": ["Being worked on", 1, "blue"], "Pending Customer": ["Waiting for you", 2, "amber"],
		"On Hold": ["On hold", 1, "grey"], "Pending Internal Team": ["With our specialists", 1, "blue"],
		Escalated: ["Escalated", 1, "amber"], Reopened: ["Reopened", 1, "blue"],
		Resolved: ["Solved - please confirm", 3, "green"], Closed: ["Closed", 3, "grey"]
	};

	function chip(status) {
		var info = STATUS[status] || [status, 0, "grey"];
		return el("span", { class: "cp-chip cp-chip--" + info[2], text: info[0] });
	}

	function stepper(status) {
		var current = (STATUS[status] || [status, 0])[1];
		return el("ol", { class: "cp-steps" }, ["Received", "In progress", "Your answer", "Solved"].map(function (label, i) {
			var state = i < current || status === "Closed" || status === "Resolved" ? " is-done" : i === current ? " is-current" : "";
			return el("li", { class: "cp-step" + state, text: label });
		}));
	}

	function allowedFile(file) {
		var ext = (file.name.split(".").pop() || "").toLowerCase();
		var allowed = String(config.allowedExtensions || "").split(",").map(function (e) { return e.trim().toLowerCase(); });
		if (config.allowedExtensions && allowed.indexOf(ext) === -1) return file.name + ": this file type is not allowed.";
		if (file.size > config.maxUploadMb * 1024 * 1024) return file.name + ": larger than " + config.maxUploadMb + " MB.";
		return "";
	}

	/* Drag and drop (or click) file picker. Returns {node, files()}. */
	function dropzone(onPick) {
		var chosen = [];
		var input = el("input", { type: "file", multiple: true, class: "cp-file-input" });
		var items = el("ul", { class: "cp-files" });
		var zone = el("label", { class: "cp-drop" }, [
			el("span", { class: "cp-drop-icon", text: "📎", "aria-hidden": "true" }),
			el("strong", { text: "Drop files here or click to choose" }),
			el("span", { class: "cp-muted", text: "Photos, documents or audio, up to " + config.maxUploadMb + " MB each" }),
			input
		]);

		function paint() {
			items.textContent = "";
			chosen.forEach(function (file, index) {
				items.appendChild(el("li", {}, [
					el("span", { text: file.name + " · " + Math.max(1, Math.round(file.size / 1024)) + " KB" }),
					el("button", { type: "button", class: "cp-link", text: "Remove", onclick: function () { chosen.splice(index, 1); paint(); } })
				]));
			});
		}

		function add(fileList) {
			var problems = [];
			Array.prototype.forEach.call(fileList, function (file) {
				var problem = allowedFile(file);
				if (problem) problems.push(problem);
				else chosen.push(file);
			});
			flash("cp-alert", problems.join(" "));
			paint();
			if (onPick && chosen.length) onPick(chosen.splice(0));
		}

		input.addEventListener("change", function () { add(input.files); input.value = ""; });
		["dragenter", "dragover"].forEach(function (name) {
			zone.addEventListener(name, function (e) { e.preventDefault(); zone.classList.add("is-over"); });
		});
		["dragleave", "drop"].forEach(function (name) {
			zone.addEventListener(name, function (e) { e.preventDefault(); zone.classList.remove("is-over"); });
		});
		zone.addEventListener("drop", function (e) { add(e.dataTransfer.files); });

		/* Let a text box take files too: drop them on it, or paste a screenshot. */
		function accept(box) {
			box.addEventListener("dragover", function (e) { e.preventDefault(); });
			box.addEventListener("drop", function (e) {
				if (!e.dataTransfer.files.length) return;
				e.preventDefault();
				add(e.dataTransfer.files);
			});
			box.addEventListener("paste", function (e) {
				var pasted = e.clipboardData && e.clipboardData.files;
				if (pasted && pasted.length) {
					e.preventDefault();
					add(pasted);
				}
			});
		}

		return { node: el("div", {}, [zone, items]), files: function () { return chosen; }, accept: accept };
	}

	function upload(name, file) {
		var body = new FormData();
		body.append("name", name);
		body.append("file", file);
		return fetch("/api/method/customer_portal.api.proxy.upload", {
			method: "POST", body: body, headers: { "X-Frappe-CSRF-Token": frappe.csrf_token }
		}).then(function (response) {
			return response.json().catch(function () { return {}; }).then(function (json) {
				var envelope = json.message;
				if (!envelope || envelope.ok !== true) throw failure(envelope, file.name + ": upload failed.");
			});
		});
	}

	/* One at a time; a failure is reported and the rest still go. */
	function uploadAll(name, files) {
		var problems = [];
		return files.reduce(function (chain, file, i) {
			return chain.then(function () {
				notify("Uploading " + (i + 1) + " of " + files.length + ": " + file.name);
				return upload(name, file).catch(function (err) { problems.push(file.name + ": " + err.message); });
			});
		}, Promise.resolve()).then(function () {
			notify(problems.length ? "" : "Upload complete.");
			return problems.join(" ");
		});
	}

	/* WhatsApp-style conversation: own messages on one side, support on the other. */
	function thread(messages, requestName) {
		var day = "";
		var nodes = [];
		messages.forEach(function (message) {
			var date = message.posted_on ? new Date(String(message.posted_on).replace(" ", "T")) : null;
			if (date && !isNaN(date.getTime()) && date.toDateString() !== day) {
				day = date.toDateString();
				nodes.push(el("div", { class: "th-day", text: dayName(date) }));
			}
			var mine = message.mine != null ? !!message.mine : message.author === "You";
			var body;
			if (message.file) {
				var url = "/api/method/customer_portal.api.proxy.download?name=" + encodeURIComponent(requestName) + "&file=" + encodeURIComponent(message.file);
				var picture = /\.(png|jpe?g|gif|webp)$/i.test(message.file_name || "");
				body = el("a", { class: "th-file", href: url, target: "_blank", rel: "noopener" }, [
					picture ? el("img", { src: url, alt: message.file_name, loading: "lazy" }) : el("span", { text: (message.file_name || "Download file") })
				]);
			} else {
				body = el("div", { class: "th-text", dir: "auto", text: message.content });
			}
			var who = mine ? "You" : message.author || "Support";
			nodes.push(el("div", { class: "th-bubble " + (mine ? "th-bubble--out" : "th-bubble--in"), "data-initial": who.charAt(0).toUpperCase() }, [
				el("div", { class: "th-name", text: who }),
				body,
				date && !isNaN(date.getTime()) ? el("time", { class: "th-time", text: date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) }) : null,
				mine && "seen" in message ? el("span", { class: "th-tick" + (message.seen ? " is-seen" : ""), title: message.seen ? "Seen " + new Date(String(message.seen).replace(" ", "T")).toLocaleString() : "Sent", "aria-label": message.seen ? "Seen" : "Sent", text: message.seen ? "Seen" : "Sent" }) : null
			]));
		});
		if (!nodes.length) nodes.push(el("div", { class: "th-day", text: "No messages yet. We will reply here." }));
		var box = el("div", { class: "th-messages", tabindex: "0", "aria-label": "Conversation" }, nodes);
		// Open at the newest message, as a chat does.
		var bottom = function () { box.scrollTop = box.scrollHeight; };
		setTimeout(bottom, 0);
		box.addEventListener("load", bottom, true);
		return box;
	}

	function dayName(date) {
		var today = new Date();
		var yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
		if (date.toDateString() === today.toDateString()) return "Today";
		if (date.toDateString() === yesterday.toDateString()) return "Yesterday";
		return date.toLocaleDateString();
	}

	/* Turn a one-field form into a chat message bar. Enter sends, Shift+Enter adds a line. */
	function composer(node, attach) {
		node.classList.add("th-composer");
		var box = node.querySelector("textarea");
		box.rows = 1;
		box.dir = "auto";
		box.placeholder = "Type a message";
		box.setAttribute("aria-label", "Message");
		var send = node.querySelector("[type=submit]");
		send.textContent = "";
		send.classList.add("th-send");
		send.setAttribute("aria-label", "Send");
		box.addEventListener("input", function () {
			box.style.height = "auto";
			box.style.height = Math.min(box.scrollHeight, 140) + "px";
		});
		box.addEventListener("keydown", function (event) {
			// On touch keyboards Enter keeps adding lines, as in phone chat apps.
			if (event.key !== "Enter" || event.shiftKey || event.isComposing || window.matchMedia("(pointer: coarse)").matches) return;
			event.preventDefault();
			if (!send.disabled) node.requestSubmit(send);
		});
		if (attach) attach.node.classList.add("th-attach");
		return node;
	}

	/* Repeat while the node is on screen and the tab is visible; never overlap. */
	function every(node, ms, task) {
		var busy = false;
		var shown = false;
		var timer = window.setInterval(function () {
			if (node.isConnected) shown = true;
			else if (shown) window.clearInterval(timer);
			if (!node.isConnected || document.hidden || busy) return;
			busy = true;
			var done = function () { busy = false; };
			task().then(done, done);
		}, ms);
	}

	/* Anything typed or picked that a redraw would throw away. */
	function hasDraft(root) {
		return Array.prototype.some.call(root.querySelectorAll("textarea, input[type=text], input[type=file]"), function (box) {
			return box.value && box.value !== box.defaultValue;
		}) || !!root.querySelector(".cp-files li");
	}

	/* ---------- views ---------- */

	function requestCards(rows) {
		return el("div", { class: "cp-list" }, rows.map(function (row) {
			return el("a", { class: "cp-item", href: "#/request/" + encodeURIComponent(row.name) }, [
				el("div", { class: "cp-item-main" }, [
					el("strong", { text: row.subject || row.name }),
					el("span", { class: "cp-muted", text: [row.name, row.category, row.priority, "updated " + formatDate(row.modified)].join(" · ") })
				]),
				slaBadges(row.sla),
				chip(row.status)
			]);
		}));
	}

	function dashboard() {
		return Promise.all([call("bootstrap"), call("list_requests")]).then(function (results) {
			applyBoot(results[0]);
			var rows = list(results[1]);
			var counts = state.boot.counts || {};
			var customer = state.boot.customer || {};
			var name = customer.customer_name || customer.name;
			var solved = rows.filter(function (r) { return r.status === "Resolved" || r.status === "Closed"; }).length;
			return [
				el("div", { class: "cp-hero" }, [
					el("h2", { text: name ? "Welcome, " + name : "Welcome" }),
					el("p", { text: "Tell us what you need. Add photos or documents, and follow every step here." }),
					el("a", { class: "cp-btn cp-btn--hero", href: "#/new-request", text: "+ New request" })
				]),
				el("div", { class: "cp-cards" }, [["Open", counts.open_requests], ["Waiting for you", counts.awaiting_customer], ["Solved", solved]].map(function (card) {
					return el("a", { class: "cp-card", href: "#/requests" }, [
						el("span", { class: "cp-card-label", text: card[0] }),
						el("strong", { class: "cp-card-value", text: card[1] || 0 })
					]);
				})),
				el("h3", { text: "Recent requests" }),
				rows.length ? requestCards(rows.slice(0, 5)) : empty("Nothing yet. Your first request will appear here.")
			];
		});
	}

	function requests() {
		return call("list_requests").then(function (data) {
			var rows = list(data);
			var box = el("div");
			var search = el("input", { type: "search", class: "cp-search", placeholder: "Search your requests", "aria-label": "Search your requests" });
			function paint() {
				var query = search.value.trim().toLowerCase();
				var shown = rows.filter(function (r) { return !query || (r.name + " " + r.subject).toLowerCase().indexOf(query) !== -1; });
				box.textContent = "";
				box.appendChild(shown.length ? requestCards(shown) : empty(rows.length ? "No request matches your search." : "You have no requests yet."));
			}
			search.addEventListener("input", paint);
			paint();
			return [
				el("div", { class: "cp-toolbar" }, [search, el("a", { class: "cp-btn cp-btn--primary", href: "#/new-request", text: "+ New request" })]),
				box
			];
		});
	}

	/* Input type for each field type a request type may declare. */
	var INPUTS = { Check: "checkbox", Date: "date", Int: "number", Float: "number", Select: "select", Text: "textarea", "Small Text": "textarea" };

	function newRequest() {
		return Promise.all([call("list_request_types"), call("bootstrap")]).then(function (results) {
			var types = list(results[0]);
			var boot = results[1] || {};
			if (!types.length) return [empty("No categories yet. Please contact support.")];

			var extra = el("div", { class: "cp-form" });
			var typeField = field("Category", "request_type", "select", "", [{ value: "", label: "Choose a category…" }].concat(types.map(function (type) {
				return { value: type.name, label: type.title || type.name };
			})));
			var select = typeField.querySelector("select");
			select.required = true;
			var hint = el("small", { class: "cp-muted" });
			typeField.appendChild(hint);
			var submit;
			var files = (boot.features || []).indexOf("attachments") !== -1 ? dropzone() : null;

			function loadFields() {
				var chosen = select.value;
				extra.textContent = "";
				hint.textContent = (types.filter(function (t) { return t.name === chosen; })[0] || {}).description || "";
				submit.disabled = false;
				if (!chosen) return; // the browser asks for a category on submit
				submit.disabled = true;
				call("get_request_type", { request_type: chosen }).then(
					function (type) {
						if (select.value !== chosen) return;
						((type && type.fields) || []).forEach(function (spec) {
							var options = spec.fieldtype === "Select" ? String(spec.options || "").split("\n") : null;
							var node = field(spec.label || spec.fieldname, "data." + spec.fieldname, INPUTS[spec.fieldtype] || "text", null, options);
							if (spec.reqd && spec.fieldtype !== "Check") node.querySelector("input, select, textarea").required = true;
							extra.appendChild(node);
						});
						submit.disabled = false;
					},
					function (err) {
						if (select.value === chosen) showError(err);
					}
				);
			}

			var subject = field("Subject", "subject", "text");
			subject.querySelector("input").required = true;
			subject.querySelector("input").maxLength = 200;
			var customer = field("Customer name", "customer_name", "text", boot.organisation || (boot.customer || {}).customer_name || "");
			customer.querySelector("input").required = true;
			customer.querySelector("input").readOnly = true; // set from the Portal Customer record
			customer.querySelector("input").maxLength = 140;

			var description = field("Description", "description", "textarea");
			description.querySelector("textarea").required = true;

			if (files) {
				description.querySelector("textarea").placeholder = "Describe the problem. You can paste or drop pictures and files here.";
				files.accept(description.querySelector("textarea"));
			}
			var node = form([customer, typeField, subject, field("Priority", "priority", "select", "Medium", PRIORITIES), description, files && files.node, extra].filter(Boolean), "Send request", function (input, control) {
				var payload = { data: {} };
				Object.keys(input).forEach(function (key) {
					if (key.indexOf("data.") === 0) payload.data[key.slice(5)] = input[key];
					else payload[key] = input[key];
				});
				var picked = files ? files.files() : [];
				var send = call("create_request", payload).then(function (created) {
					return uploadAll(created.name, picked).then(function (problems) { return { name: created.name, problems: problems }; });
				});
				run(control, send, function (result) {
					setStatus(control, "ok", "Your request " + result.name + " was sent. Opening it…");
					setTimeout(function () {
						location.hash = "#/request/" + encodeURIComponent(result.name);
						// Shown after the new page has drawn, which clears old messages.
						setTimeout(function () {
							notify("Your request was sent.");
							flash("cp-alert", result.problems);
						}, 600);
					}, 900);
				});
			});
			submit = node.querySelector("[type=submit]");
			select.addEventListener("change", loadFields);
			loadFields();
			return [node];
		});
	}

	/* The server says which actions are allowed; nothing is offered by default. */
	function request(name) {
		return Promise.all([call("get_request", { name: name }), state.boot ? state.boot : call("bootstrap")]).then(function (results) {
			var doc = results[0];
			var canUpload = (results[1].features || []).indexOf("attachments") !== -1;
			var actions = doc.actions || [];
			var can = function (action) { return actions.indexOf(action) !== -1; };
			var nodes = [
				el("a", { href: "#/requests", text: "← All requests" }),
				el("div", { class: "cp-panel" }, [
					el("div", { class: "cp-item-head" }, [el("h2", { text: doc.subject || doc.name }), chip(doc.status)]),
					el("p", { class: "cp-muted", text: [doc.name, doc.category, doc.priority].filter(Boolean).join(" · ") }),
					stepper(doc.status),
					slaBadges(doc.sla)
				])
			];

			if (can("confirm")) {
				nodes.push(el("div", { class: "cp-panel cp-panel--ok" }, [
					el("strong", { text: "Is your problem solved?" }),
					el("p", { class: "cp-muted", text: "Confirm to close the request, or reply below if it still happens." }),
					el("div", {}, [button("Yes, it is solved", function (event) {
						run(event.target, call("confirm_request", { name: name }), render);
					}, true)])
				]));
			}
			var first = doc.description ? [{ mine: true, content: doc.description, posted_on: doc.created }] : [];
			if (first.length && "opening_seen" in doc) first[0].seen = doc.opening_seen;
			var chatBox = el("section", { class: "th-chat" }, [
				el("div", { class: "th-head" }, [
					el("span", { class: "th-avatar", text: "S", "aria-hidden": "true" }),
					el("div", {}, [el("strong", { text: "Support" }), el("div", { class: "th-sub", text: doc.name })])
				]),
				thread(first.concat(doc.messages || []), name)
			]);
			nodes.push(chatBox);
			if ((results[1].features || []).indexOf("calls") !== -1 && doc.status !== "Closed") {
				var callForm = form([
					field("Your phone number (leave empty to use the one on your account)", "phone", "tel"),
					field("Best time, or anything we should know", "note", "text")
				], "Call me back", function (input, control) {
					input.name = name;
					run(control, call("request_call", input), function () {
						callForm.reset();
						notify("We received your request and will call you back.");
					});
				});
				nodes.push(el("details", { class: "cp-panel" }, [el("summary", { text: "Prefer to talk? Ask us to call you" }), callForm]));
			}

			var status = chatBox.querySelector(".th-sub");
			var lastKey = 0;
			var version = null;
			var reload = function () {
				return call("get_request", { name: name }).then(function (fresh) {
					var opening = fresh.description ? [{ mine: true, content: fresh.description, posted_on: fresh.created }] : [];
					if (opening.length && "opening_seen" in fresh) opening[0].seen = fresh.opening_seen;
					chatBox.replaceChild(thread(opening.concat(fresh.messages || []), name), chatBox.querySelector(".th-messages"));
					// A new status redraws the page, but never over something half written.
					var changed = fresh.status !== doc.status || String(fresh.actions) !== String(doc.actions);
					if (changed && !hasDraft(byId("cp-view"))) render();
				});
			};
			every(chatBox, 3000, function () {
				var typing = Date.now() - lastKey < 4000;
				return call("poll_request", { name: name, typing: typing ? 1 : 0 }).then(function (live) {
					status.textContent = live.typing ? "typing…" : doc.name;
					var stale = version !== null && live.version !== version;
					version = live.version;
					return stale ? reload() : null;
				});
			});

			if (can("reply")) {
				var attach = canUpload ? dropzone() : null;
				var message = field("Your reply", "body", "textarea");
				var box = message.querySelector("textarea");
				if (attach) attach.accept(box);
				box.addEventListener("input", function () { lastKey = box.value ? Date.now() : 0; });
				chatBox.appendChild(composer(form([attach && attach.node, message].filter(Boolean), "Send reply", function (input, control) {
					var picked = attach ? attach.files() : [];
					if (!input.body && !picked.length) {
						flash("cp-alert", "Write a message or add a file.");
						return;
					}
					var text = input.body ? call("reply_to_request", { name: name, body: input.body }) : Promise.resolve();
					var sent = text.then(function () { return picked.length ? uploadAll(name, picked) : ""; });
					run(control, sent, function (problems) {
						lastKey = 0;
						if (picked.length) render(); // also empties the file list
						else {
							box.value = "";
							box.style.height = "auto";
							reload().then(function () { box.focus(); });
						}
						if (problems) setTimeout(function () { flash("cp-alert", problems); }, 600);
					});
				}), attach));
			} else {
				chatBox.appendChild(el("div", { class: "th-closed", text: "This conversation is closed. Open a new request if you need more help." }));
			}
			if (can("update")) {
				nodes.push(el("h3", { text: "Edit request" }));
				nodes.push(form([
					field("Subject", "subject", "text", doc.subject),
					field("Priority", "priority", "select", doc.priority, PRIORITIES),
					field("Description", "description", "textarea", doc.description)
				], "Save changes", function (input, control) {
					input.name = name;
					run(control, call("update_request", input), render);
				}));
			}
			if (can("cancel")) {
				nodes.push(el("div", {}, [button("Cancel request", function (event) {
					var control = event.target;
					var reason = window.prompt("Why are you cancelling this request?");
					if (reason && reason.trim()) run(control, call("cancel_request", { name: name, reason: reason.trim() }), render);
				})]));
			}
			return nodes;
		});
	}

	function chat() {
		return call("get_conversation").then(function (conversation) {
			if (!conversation || !conversation.name || conversation.status === "Closed") {
				return [
					empty("You have no open conversation."),
					el("div", {}, [button("Start a conversation", function (event) {
						run(event.target, call("start_conversation"), render);
					}, true)])
				];
			}
			var id = { conversation: conversation.name };
			return call("list_messages", id).then(function (messages) {
				call("mark_conversation_read", id).catch(function () {});
				return [
					el("div", { class: "cp-actions" }, [
						button("Refresh", render),
						button("Talk to a human agent", function (event) {
							run(event.target, call("request_human", id), function () {
								notify("A human agent has been requested.");
							});
						}),
						button("Close conversation", function (event) {
							if (window.confirm("Close this conversation?")) run(event.target, call("close_conversation", id), render);
						})
					]),
					el("section", { class: "th-chat" }, [
						thread(list(messages), conversation.name),
						composer(form([field("Message", "body", "textarea")], "Send", function (input, control) {
							if (input.body) run(control, call("send_message", { conversation: conversation.name, body: input.body }), render);
						}))
					])
				];
			});
		});
	}

	function documents() {
		return call("list_documents").then(function (data) {
			var rows = list(data).map(function (doc) {
				var title = doc.title || doc.name;
				var safe = /^https?:\/\//i.test(doc.url || "");
				return el("tr", {}, [
					el("td", {}, [safe ? el("a", { href: doc.url, target: "_blank", rel: "noopener noreferrer", text: title }) : el("span", { text: title })]),
					el("td", { text: formatDate(doc.date) })
				]);
			});
			return [rows.length ? table(["Document", "Date"], rows) : empty("No documents yet.")];
		});
	}

	function notifications() {
		return call("list_notifications").then(function (data) {
			var items = list(data).map(function (item) {
				return el("article", { class: "cp-msg" + (item.read ? "" : " cp-msg--unread") }, [
					el("strong", { text: item.title }),
					el("div", { class: "cp-msg-body", text: item.body }),
					el("div", { class: "cp-muted", text: formatDate(item.created_on) }),
					item.read ? null : button("Mark as read", function (event) {
						run(event.target, call("mark_notification_read", { name: item.name }), function () {
							refreshBoot();
							render();
						});
					})
				]);
			});
			return items.length ? [el("div", { class: "cp-thread" }, items)] : [empty("No notifications.")];
		});
	}

	function profile() {
		return Promise.all([call("get_profile"), call("get_preferences")]).then(function (results) {
			var me = results[0] || {};
			var prefs = results[1] || {};
			return [
				el("h2", { text: "Profile" }),
				form([
					field("Full name", "full_name", "text", me.full_name),
					field("Phone", "phone", "tel", me.phone)
				], "Save profile", function (input, control) {
					run(control, call("update_profile", input), function () { notify("Profile saved."); });
				}),
				el("h2", { text: "Preferences" }),
				form([
					field("Email me about updates", "email_notifications", "checkbox", prefs.email_notifications),
					field("Language", "language", "select", prefs.language || "en", [{ value: "en", label: "English" }, { value: "ar", label: "العربية" }])
				], "Save preferences", function (input, control) {
					run(control, call("update_preferences", input), function () { notify("Preferences saved."); });
				})
			];
		});
	}

	/* ---------- routing ---------- */

	var ROUTES = {
		dashboard: { title: "Dashboard", view: dashboard },
		requests: { title: "Requests", view: requests },
		"new-request": { title: "New request", view: newRequest },
		request: { title: "Request", view: request, nav: "requests" },
		chat: { title: "Support Chat", view: chat },
		documents: { title: "Documents", view: documents },
		notifications: { title: "Notifications", view: notifications },
		profile: { title: "Profile", view: profile }
	};

	function render() {
		var view = byId("cp-view");
		if (!view || !config.ready) return;

		var parts = location.hash.replace(/^#\/?/, "").split("/");
		var key = ROUTES[parts[0]] ? parts[0] : "dashboard";
		var route = ROUTES[key];
		var arg = "";
		try {
			arg = decodeURIComponent(parts.slice(1).join("/"));
		} catch (e) {
			arg = "";
		}

		byId("cp-page-title").textContent = route.title;
		document.querySelectorAll(".cp-nav-link[data-view]").forEach(function (link) {
			link.classList.toggle("is-active", link.getAttribute("data-view") === (route.nav || key));
		});
		byId("cp-sidebar").classList.remove("is-open");
		byId("cp-menu").setAttribute("aria-expanded", "false");
		flash("cp-alert", "");
		view.setAttribute("aria-busy", "true");

		var ticket = ++state.ticket;
		route.view(arg).then(
			function (nodes) {
				if (ticket !== state.ticket) return; // user already moved on
				view.textContent = "";
				nodes.forEach(function (node) { view.appendChild(node); });
				view.setAttribute("aria-busy", "false");
			},
			function (err) {
				if (ticket !== state.ticket) return;
				view.textContent = "";
				view.appendChild(el("div", {}, [button("Try again", render)]));
				view.setAttribute("aria-busy", "false");
				showError(err);
			}
		);
	}

	/* A server that lists its features gets only those sections; otherwise everything is shown. */
	function has(feature) {
		var features = state.boot && state.boot.features;
		return !features || features.indexOf(feature) !== -1;
	}

	function applyBoot(data) {
		state.boot = data || {};
		["chat", "documents", "notifications", "profile"].forEach(function (feature) {
			var link = document.querySelector('.cp-nav-link[data-view="' + feature + '"]');
			if (link) link.hidden = !has(feature);
		});
		var bell = document.querySelector(".cp-topbar-bell");
		if (bell) bell.hidden = !has("notifications");
		["cp-widget", "cp-widget-panel"].forEach(function (id) {
			if (byId(id) && !has("chat")) byId(id).hidden = true;
		});
		var unread = (state.boot.counts || {}).unread_notifications || 0;
		var badge = byId("cp-unread");
		if (badge) {
			badge.textContent = unread;
			badge.hidden = !unread;
		}
		["cp-dot", "cp-widget-dot"].forEach(function (id) {
			if (byId(id)) byId(id).hidden = !unread;
		});
	}

	function refreshBoot() {
		call("bootstrap").then(applyBoot, function () {});
	}

	function setupChrome() {
		var sidebar = byId("cp-sidebar");
		var menu = byId("cp-menu");
		if (menu && sidebar) {
			menu.addEventListener("click", function () {
				var open = sidebar.classList.toggle("is-open");
				menu.setAttribute("aria-expanded", open ? "true" : "false");
			});
		}

		var widget = byId("cp-widget");
		var panel = byId("cp-widget-panel");
		if (!widget || !panel) return;

		function setOpen(open) {
			panel.hidden = !open;
			widget.setAttribute("aria-expanded", open ? "true" : "false");
		}

		widget.addEventListener("click", function () { setOpen(panel.hidden); });
		byId("cp-widget-close").addEventListener("click", function () {
			setOpen(false);
			widget.focus();
		});
		byId("cp-widget-chat").addEventListener("click", function () { setOpen(false); });
		byId("cp-talk-human").addEventListener("click", function (event) {
			var open = call("get_conversation").then(function (conversation) {
				if (conversation && conversation.name && conversation.status !== "Closed") return conversation;
				return call("start_conversation");
			});
			run(event.target, open.then(function (conversation) {
				return call("request_human", { conversation: conversation.name });
			}), function () {
				setOpen(false);
				location.hash = "#/chat";
				notify("A human agent has been requested.");
			});
		});
	}

	function boot() {
		setupChrome();
		if (!config.ready) return;
		window.addEventListener("hashchange", function () {
			notify("");
			render();
		});
		if (location.hash && location.hash !== "#/dashboard") refreshBoot(); // dashboard loads it itself
		render();
	}

	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", boot);
	} else {
		boot();
	}
})();
