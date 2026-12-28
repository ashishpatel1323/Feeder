(function() {
	// src/lib/crypto.ts
	function b64encode(bytes) {
		let s = "";
		for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
		return btoa(s);
	}
	function b64decode(text) {
		const clean = text.trim().replace(/ /g, "+").replace(/-/g, "+").replace(/_/g, "/");
		const padded = clean + "=".repeat((4 - clean.length % 4) % 4);
		const bin = atob(padded);
		const out = new Uint8Array(bin.length);
		for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
		return out;
	}
	async function decodeKey(keyString) {
		const parts = keyString.trim().split(":");
		if (parts.length !== 2) throw new Error("Secret key must look like \"aesKey:hmacKey\"");
		const aesBytes = b64decode(parts[0]);
		const hmacBytes = b64decode(parts[1]);
		if (aesBytes.length !== 16) throw new Error("AES key is not 16 bytes");
		if (hmacBytes.length !== 32) throw new Error("HMAC key is not 32 bytes");
		return {
			aes: await crypto.subtle.importKey("raw", aesBytes, { name: "AES-CBC" }, false, ["encrypt", "decrypt"]),
			hmac: await crypto.subtle.importKey("raw", hmacBytes, {
				name: "HMAC",
				hash: "SHA-256"
			}, false, ["sign", "verify"]),
			encoded: `${b64encode(aesBytes)}:${b64encode(hmacBytes)}`
		};
	}
	function concat(a, b) {
		const out = new Uint8Array(a.length + b.length);
		out.set(a, 0);
		out.set(b, a.length);
		return out;
	}
	async function encryptString(plaintext, keys) {
		const iv = crypto.getRandomValues(/* @__PURE__ */ new Uint8Array(16));
		const cipher = new Uint8Array(await crypto.subtle.encrypt({
			name: "AES-CBC",
			iv
		}, keys.aes, new TextEncoder().encode(plaintext)));
		const mac = new Uint8Array(await crypto.subtle.sign("HMAC", keys.hmac, concat(iv, cipher)));
		return `${b64encode(iv)}:${b64encode(mac)}:${b64encode(cipher)}`;
	}
	async function decryptString(civ, keys) {
		const parts = civ.split(":");
		if (parts.length !== 3) throw new Error("Cannot parse iv:mac:ciphertext");
		const iv = b64decode(parts[0]);
		const mac = b64decode(parts[1]);
		const cipher = b64decode(parts[2]);
		if (!await crypto.subtle.verify("HMAC", keys.hmac, mac, concat(iv, cipher))) throw new Error("Integrity check failed (wrong key?)");
		const plain = await crypto.subtle.decrypt({
			name: "AES-CBC",
			iv
		}, keys.aes, cipher);
		return new TextDecoder().decode(plain);
	}
	/**
	* Pulls the sync code and key out of whatever the user pasted: the full "add device" link
	* (https://feederapp.nononsenseapps.com/sync/join?sync_code=...&key=...), or just the parts.
	* Mirrors syncCodeQueryParam / secretKeyQueryParam in the Android SyncScreen.kt.
	*/
	function parseJoinLink(input) {
		const text = input.trim();
		const codeMatch = text.match(/sync_code=([0-9a-fA-F]{64})/);
		const keyMatch = text.match(/[?&]key=([^&\s]+)/);
		if (!codeMatch || !keyMatch) return null;
		let key = keyMatch[1];
		try {
			key = decodeURIComponent(key.replace(/\+/g, "%2B"));
		} catch {}
		return {
			syncCode: codeMatch[1],
			key
		};
	}
	// src/lib/sync2keys.ts
	/**
	* Sync v2 keys: the account, its proof and record ids, all derived from the sync code and secret
	* key. The Android app derives the same values (sync2/Sync2Keys.kt). No app imports, so the Chrome
	* extension (src/extension) uses it too.
	*/
	var knownKey = (kind, key) => `${kind}\n${key}`;
	var enc = new TextEncoder();
	function b64url(bytes) {
		return b64encode(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
	}
	async function hmac(key, text) {
		return new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(text)));
	}
	async function deriveKeys(syncCode, secretKey) {
		const secret = await decodeKey(secretKey);
		const account = b64url(await hmac(secret.hmac, `feeder-sync2 account\n${syncCode.toLowerCase()}`));
		const auth = b64url(await hmac(secret.hmac, `feeder-sync2 auth\n${syncCode.toLowerCase()}`));
		const idBytes = await hmac(secret.hmac, "feeder-sync2 id");
		return {
			secret,
			account,
			auth,
			idKey: await crypto.subtle.importKey("raw", idBytes, {
				name: "HMAC",
				hash: "SHA-256"
			}, false, ["sign"])
		};
	}
	async function recordId(keys, kind, key) {
		return b64url(await hmac(keys.idKey, knownKey(kind, key)));
	}
	/**
	* A page's address as highlights are kept under: no #fragment, no tracking parameters, so the
	* same article found from a newsletter or a search finds its highlights.
	*/
	function pageKeyOf(href) {
		try {
			const u = new URL(href);
			u.hash = "";
			for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$|mc_cid$|mc_eid$|ref_src$|igshid$|si$)/i.test(k)) u.searchParams.delete(k);
			return u.toString();
		} catch {
			return href.split("#")[0];
		}
	}
	/** The address a highlight belongs to: its web page, or the Feeder article's own link. */
	function highlightUrl(v) {
		if (v.item.startsWith("web:\n")) return v.item.slice(5);
		return v.link && /^https?:\/\//.test(v.link) ? pageKeyOf(v.link) : null;
	}
	/** Sent to tabs and the side panel when something they show changed. */
	var CHANGED = "feeder-changed";
	/**
	* Background pulls (page visits, the alarm, browser start) wait this long after the last try.
	* Every exchange wakes the sync database (Neon), which then stays up for 5 minutes, so pulling
	* every few minutes kept it awake all day and used up its monthly compute.
	*/
	var PULL_GAP_MS = 18e5;
	var MAX_BACKOFF_MS = 36e5;
	/**
	* How long a background exchange waits after the last try: longer after each failure in a row
	* (1, 2, 4 … 60 minutes). Changes made here don't wait for these: they go out right away.
	*/
	function backgroundWait(failures) {
		if (failures > 0) return Math.min(MAX_BACKOFF_MS, 6e4 * 2 ** Math.min(failures - 1, 10));
		return PULL_GAP_MS;
	}
	// src/extension/sync.ts
	/**
	* The page helper's background: keeps web page highlights and summaries, and exchanges them with
	* Feeder's own sync (POST /api/v2/sync, see lib/sync2.ts) as one more device. Only highlights and
	* page summaries ("ytsum" records keyed "w:") are kept; every other record is read past.
	*
	* Built into web/extension/sync.js (npm run build:extension) and loaded by background.js.
	*/
	var store = chrome.storage.local;
	var get = async (key, fallback) => (await store.get(key))[key] ?? fallback;
	var put = (key, value) => store.set({ [key]: value });
	/** Storage changes one at a time, so a sync and a save never undo each other. */
	var chain = Promise.resolve();
	function locked(fn) {
		const run = chain.then(fn, fn);
		chain = run.catch(() => void 0);
		return run;
	}
	var isTomb = (x) => !!x && x.v.deleted === true;
	/** Highlights for a page: made on it, or on a Feeder article whose link is this page. */
	async function pageData(url) {
		const key = pageKeyOf(url);
		const hl = await get("hl", {});
		const highlights = [];
		for (const [id, h] of Object.entries(hl)) {
			if (isTomb(h)) continue;
			const v = h.v;
			if (v.item === `web:
${key}` || v.link && !v.item.startsWith("web:\n") && pageKeyOf(v.link) === key) highlights.push({
				id,
				v,
				ts: h.ts
			});
		}
		return {
			highlights,
			summary: (await get("sum", {}))[`w:${key}`] ?? null,
			sync: await syncInfo()
		};
	}
	/** Every highlight with a web address (pages and Feeder articles), newest first. */
	async function listHighlights() {
		const hl = await get("hl", {});
		const out = [];
		for (const [id, h] of Object.entries(hl)) {
			if (isTomb(h)) continue;
			const url = highlightUrl(h.v);
			if (url) out.push({
				id,
				v: h.v,
				ts: h.ts,
				url
			});
		}
		return out.sort((a, b) => b.v.createdAt - a.v.createdAt);
	}
	/** The toolbar button shows how many highlights and comments the tab's page has. */
	async function badge(tabId, url) {
		if (!chrome.action?.setBadgeText) return;
		const n = url && /^https?:\/\//.test(url) ? (await pageData(url)).highlights.length : 0;
		await chrome.action.setBadgeText({
			tabId,
			text: n ? String(n) : ""
		}).catch(() => void 0);
	}
	chrome.action?.setBadgeBackgroundColor?.({ color: "#1f7a4d" }).catch?.(() => void 0);
	chrome.action?.setBadgeTextColor?.({ color: "#ffffff" }).catch?.(() => void 0);
	chrome.tabs.onUpdated.addListener((id, change, t) => {
		if (change.url || change.status === "complete") badge(id, t.url);
	});
	var syncing = false;
	async function syncInfo() {
		const conf = await get("sync", null);
		return {
			connected: !!conf,
			server: conf?.server ?? "https://feeder-web-snowy.vercel.app",
			lastSyncAt: conf?.lastSyncAt,
			lastError: conf?.lastError ?? null,
			syncing
		};
	}
	/** Tells open pages and the side panel to show what changed. */
	async function announce() {
		chrome.runtime.sendMessage({ type: CHANGED }).catch(() => void 0);
		const tabs = await chrome.tabs.query({ url: ["http://*/*", "https://*/*"] }).catch(() => []);
		for (const t of tabs) {
			if (t.id == null) continue;
			chrome.tabs.sendMessage(t.id, { type: CHANGED }).catch(() => void 0);
			badge(t.id, t.url);
		}
	}
	async function queue(p) {
		const pending = await get("pending", {});
		pending[knownKey(p.k, p.key)] = p;
		await put("pending", pending);
	}
	/** The server takes records up to 64 KB (server/sync2.ts); encrypted, a value grows by about a third. */
	var MAX_VALUE_CHARS = 4e4;
	/** A change's time: now, but always after the version it replaces (another device's clock may be ahead). */
	async function nextTs(k, key, was) {
		const pending = (await get("pending", {}))[knownKey(k, key)];
		return Math.max(Date.now(), (was?.ts ?? 0) + 1, (pending?.ts ?? 0) + 1);
	}
	async function saveHighlight(id, v) {
		if (JSON.stringify(v).length > MAX_VALUE_CHARS) throw new Error("This highlight or comment is too long to save");
		await locked(async () => {
			const hl = await get("hl", {});
			const ts = await nextTs("highlight", id, hl[id]);
			hl[id] = {
				v,
				ts
			};
			await put("hl", hl);
			await queue({
				k: "highlight",
				key: id,
				v,
				ts
			});
		});
		announce();
		soon();
	}
	async function deleteHighlight(id) {
		await locked(async () => {
			const hl = await get("hl", {});
			const ts = await nextTs("highlight", id, hl[id]);
			hl[id] = {
				v: { deleted: true },
				ts
			};
			await put("hl", hl);
			await queue({
				k: "highlight",
				key: id,
				v: { deleted: true },
				ts
			});
		});
		announce();
		soon();
	}
	/** `conn`: the sync code the summary was asked under; an answer for an earlier connection is dropped. */
	async function putSummary(key, v, conn) {
		if (JSON.stringify(v).length > MAX_VALUE_CHARS) v = {
			...v,
			text: `${(v.text ?? "").slice(0, 38e3)}…`
		};
		await locked(async () => {
			if (conn !== void 0 && (await get("sync", null))?.syncCode !== conn) return;
			const sums = await get("sum", {});
			const ts = await nextTs("ytsum", key, sums[key]);
			sums[key] = {
				v,
				ts
			};
			await put("sum", sums);
			if (v.s !== "working") await queue({
				k: "ytsum",
				key,
				v,
				ts
			});
		});
		announce();
		if (v.s !== "working") soon();
	}
	async function post(server, body) {
		const res = await fetch(`${server.replace(/\/+$/, "")}/api/v2/sync`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body)
		});
		const text = await res.text();
		if (!res.ok) {
			let msg = text;
			try {
				msg = JSON.parse(text).error ?? text;
			} catch {}
			throw new Error(`Sync failed (${res.status}): ${msg.slice(0, 200)}`);
		}
		return JSON.parse(text);
	}
	/** Applies a page of other devices' changes. Returns how many were for us. */
	/** Thrown when the connection changed (disconnected, another sync) while an exchange ran: its answers are dropped. */
	var ConnectionChanged = class extends Error {};
	var sameConnection = (a, b) => a?.syncCode === b.syncCode && a.secretKey === b.secretKey && a.server === b.server;
	/** Inside the lock: stops when the connection is no longer the one the exchange started with. */
	async function assertConnection(conf) {
		if (!sameConnection(await get("sync", null), conf)) throw new ConnectionChanged();
	}
	async function applyChanges(conf, keys, changes) {
		const mine = [];
		for (const c of changes) try {
			const p = JSON.parse(await decryptString(c.data, keys.secret));
			if (typeof p.k !== "string" || typeof p.key !== "string") continue;
			if (p.k === "highlight" || p.k === "ytsum" && p.key.startsWith("w:")) mine.push({
				k: p.k,
				key: p.key,
				v: p.v,
				ts: c.ts
			});
		} catch {}
		if (!mine.length) return 0;
		await locked(async () => {
			await assertConnection(conf);
			const hl = await get("hl", {});
			const sums = await get("sum", {});
			const pending = await get("pending", {});
			for (const m of mine) {
				const local = pending[knownKey(m.k, m.key)];
				if (local && local.ts > m.ts) continue;
				if (m.k === "highlight") {
					const was = hl[m.key];
					if (was && was.ts > m.ts) continue;
					const v = m.v;
					if (!v || typeof v !== "object") continue;
					hl[m.key] = v.deleted ? {
						v: { deleted: true },
						ts: m.ts
					} : {
						v: highlightOf(v),
						ts: m.ts
					};
				} else {
					const was = sums[m.key];
					if (was && was.ts > m.ts) continue;
					const v = summaryOf(m.v);
					if (v) sums[m.key] = {
						v,
						ts: m.ts
					};
				}
			}
			await put("hl", hl);
			await put("sum", sums);
		});
		return mine.length;
	}
	function highlightOf(v) {
		const str = (x) => typeof x === "string" ? x : "";
		return {
			...v,
			item: str(v.item),
			title: str(v.title),
			link: typeof v.link === "string" ? v.link : null,
			feed: str(v.feed),
			image: typeof v.image === "string" ? v.image : null,
			text: str(v.text),
			start: typeof v.start === "number" && Number.isFinite(v.start) ? v.start : 0,
			prefix: str(v.prefix),
			color: [
				"yellow",
				"green",
				"blue",
				"pink"
			].includes(v.color) ? v.color : "yellow",
			note: str(v.note),
			createdAt: typeof v.createdAt === "number" ? v.createdAt : Date.now()
		};
	}
	function summaryOf(v) {
		if (!v || typeof v !== "object") return null;
		const r = v;
		return [
			"asked",
			"working",
			"done",
			"failed"
		].includes(r.s) ? r : null;
	}
	var running = null;
	/** The connection the running exchange is for. */
	var runningFor = "";
	var connKey = (c) => c ? `${c.syncCode}\n${c.secretKey}\n${c.server}` : "";
	async function runSync(conf) {
		const keys = await deriveKeys(conf.syncCode, conf.secretKey);
		const pending = Object.values(await get("pending", {}));
		const sealed = await Promise.all(pending.map(async (p) => ({
			id: await recordId(keys, p.k, p.key),
			ts: p.ts,
			data: await encryptString(JSON.stringify({
				k: p.k,
				key: p.key,
				v: p.v
			}), keys.secret)
		})));
		const records = sealed.filter((r) => r.data.length <= 65536);
		const tooBig = new Set(sealed.filter((r) => r.data.length > 65536).map((r) => r.ts + r.id));
		let cursor = conf.cursor;
		let applied = 0;
		const BATCH = 400;
		let i = 0;
		do {
			let res = await post(conf.server, {
				account: keys.account,
				auth: keys.auth,
				since: cursor,
				push: records.slice(i, i + BATCH)
			});
			for (;;) {
				applied += await applyChanges(conf, keys, res.changes);
				cursor = res.cursor;
				await locked(async () => {
					await assertConnection(conf);
					await put("sync", {
						...await get("sync", conf),
						cursor
					});
				});
				if (!res.more) break;
				res = await post(conf.server, {
					account: keys.account,
					auth: keys.auth,
					since: cursor,
					push: []
				});
			}
			i += BATCH;
		} while (i < records.length);
		await locked(async () => {
			await assertConnection(conf);
			const now = await get("pending", {});
			for (const [n, p] of pending.entries()) {
				const k = knownKey(p.k, p.key);
				if (now[k]?.ts === p.ts && !tooBig.has(sealed[n].ts + sealed[n].id)) delete now[k];
			}
			await put("pending", now);
		});
		if (applied || pending.length) announce();
	}
	/**
	* One exchange; calls while one runs for the same connection share it. `background`: skipped
	* when the last try was recent (see backgroundWait); a person's own Sync now always runs.
	*/
	async function syncNow(opts = {}) {
		const conf = await get("sync", null);
		if (!conf) return;
		const key = connKey(conf);
		if (opts.background && !(running && runningFor === key) && Date.now() - (conf.lastTryAt ?? 0) < backgroundWait(conf.failures ?? 0)) return;
		if (running && runningFor === key) return running;
		if (running) await running;
		if (running && runningFor === key) return running;
		syncing = true;
		runningFor = key;
		const run = (async () => {
			try {
				await runSync(conf);
				await setResult(conf, null);
			} catch (e) {
				if (!(e instanceof ConnectionChanged)) await setResult(conf, e instanceof Error ? e.message : String(e));
			}
		})().finally(() => {
			if (running === run) {
				running = null;
				runningFor = "";
				syncing = false;
			}
			chrome.runtime.sendMessage({ type: CHANGED }).catch(() => void 0);
		});
		running = run;
		return run;
	}
	/** Only for the connection the exchange was for. */
	async function setResult(conf, error) {
		await locked(async () => {
			const now = await get("sync", null);
			if (now && sameConnection(now, conf)) {
				const at = Date.now();
				await put("sync", {
					...now,
					lastError: error,
					lastTryAt: at,
					failures: error ? (now.failures ?? 0) + 1 : 0,
					...error ? {} : { lastSyncAt: at }
				});
			}
		});
	}
	var soonTimer;
	/** Sends a change a moment after it's made (a few edits in a row go together). */
	function soon() {
		clearTimeout(soonTimer);
		soonTimer = setTimeout(() => void syncNow(), 1500);
	}
	async function connect(syncCode, secretKey, server) {
		const key = await decodeKey(secretKey);
		const conf = {
			syncCode: syncCode.toLowerCase(),
			secretKey: key.encoded,
			server: server.replace(/\/+$/, "") || "https://feeder-web-snowy.vercel.app",
			cursor: 0
		};
		await locked(async () => {
			const hl = await get("hl", {});
			const pending = await get("pending", {});
			for (const [id, h] of Object.entries(hl)) pending[knownKey("highlight", id)] ??= {
				k: "highlight",
				key: id,
				v: h.v,
				ts: h.ts
			};
			await put("pending", pending);
			await put("sync", conf);
		});
		await syncNow();
	}
	async function disconnect() {
		await locked(async () => {
			await store.remove([
				"sync",
				"hl",
				"sum",
				"pending"
			]);
			await store.set({ noAutoConnect: true });
		});
		announce();
	}
	/** Feeder's own web app: only it may hand over its sync (mark.js reads it there). */
	var FEEDER_ORIGINS = [
		/^http:\/\/localhost(:\d+)?\//,
		/^http:\/\/127\.0\.0\.1(:\d+)?\//,
		/^https:\/\/feeder-web-snowy\.vercel\.app\//
	];
	async function handle(msg, sender) {
		const senderUrl = sender.url ?? "";
		switch (msg.type) {
			case "page-data":
				syncNow({ background: true });
				return pageData(msg.url);
			case "list-highlights": return listHighlights();
			case "save-highlight": return saveHighlight(msg.id, msg.v);
			case "delete-highlight": return deleteHighlight(msg.id);
			case "put-summary": return putSummary(msg.key, msg.v, msg.conn);
			case "sync-now":
				await syncNow();
				return syncInfo();
			case "sync-info": return syncInfo();
			case "connect": {
				const parsed = parseJoinLink(msg.link);
				if (!parsed) throw new Error("That isn’t an add-device link. Copy it from Feeder › Settings › Sync › Add a device.");
				await store.remove("noAutoConnect");
				await connect(parsed.syncCode, parsed.key, msg.server || "https://feeder-web-snowy.vercel.app");
				return syncInfo();
			}
			case "connect-from-feeder":
				if (!FEEDER_ORIGINS.some((re) => re.test(senderUrl)) || (await syncInfo()).connected || await get("noAutoConnect", false)) return null;
				await connect(msg.syncCode, msg.secretKey, msg.server);
				return syncInfo();
			case "open-panel": {
				const tabId = sender.tab?.id;
				if (tabId == null || !chrome.sidePanel?.open) throw new Error("No side panel");
				const opening = chrome.sidePanel.open({ tabId });
				if (msg.summarise) await store.set({ autoSummarise: {
					tabId,
					url: sender.tab?.url ?? sender.url ?? "",
					at: Date.now()
				} });
				await opening;
				return null;
			}
			case "disconnect":
				await disconnect();
				return syncInfo();
			default: return;
		}
	}
	chrome.runtime.onMessage.addListener((msg, sender, reply) => {
		if (!msg || typeof msg !== "object" || msg.type === "feeder-tab" || msg.type === "feeder-changed") return false;
		handle(msg, sender).then((r) => reply({
			ok: true,
			r
		}), (e) => reply({
			ok: false,
			error: e instanceof Error ? e.message : String(e)
		}));
		return true;
	});
	chrome.alarms.create("feeder-sync", { periodInMinutes: 120 });
	chrome.alarms.onAlarm.addListener((a) => a.name === "feeder-sync" && void syncNow({ background: true }));
	chrome.runtime.onStartup?.addListener(() => void syncNow({ background: true }));
	chrome.sidePanel?.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => void 0);
	chrome.runtime.onInstalled?.addListener(() => {
		chrome.contextMenus?.create({
			id: "feeder-summarise",
			title: "Summarise this page with Feeder",
			contexts: ["page", "selection"]
		});
	});
	chrome.contextMenus?.onClicked.addListener((info, tab) => {
		if (info.menuItemId !== "feeder-summarise" || tab?.id == null) return;
		chrome.sidePanel.open({ tabId: tab.id }).catch(() => void 0);
		store.set({ autoSummarise: {
			tabId: tab.id,
			url: info.pageUrl ?? tab.url ?? "",
			at: Date.now()
		} });
	});
})();
