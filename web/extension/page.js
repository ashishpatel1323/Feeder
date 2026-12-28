(function() {
	// src/lib/textanchor.ts
	var PREFIX_LEN = 32;
	/** The text of `root` the way highlights count offsets: every text node, in order. */
	function textOf(root) {
		let out = "";
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		for (let n = walker.nextNode(); n; n = walker.nextNode()) out += n.nodeValue ?? "";
		return out;
	}
	/** Offset of a (container, offset) point inside `root`'s text, or -1 when it's outside. */
	function pointOffset(root, container, offset) {
		if (!root.contains(container)) return -1;
		if (container.nodeType !== Node.TEXT_NODE) {
			const range = document.createRange();
			range.setStart(root, 0);
			range.setEnd(container, offset);
			return range.toString().length;
		}
		let total = 0;
		const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		for (let n = walker.nextNode(); n; n = walker.nextNode()) {
			if (n === container) return total + offset;
			total += n.nodeValue?.length ?? 0;
		}
		return -1;
	}
	/** Where a selection sits in the article body, trimmed of surrounding spaces. Null when it's empty or outside. */
	function anchorOf(root, range) {
		let start = pointOffset(root, range.startContainer, range.startOffset);
		let end = pointOffset(root, range.endContainer, range.endOffset);
		if (start < 0 || end <= start) return null;
		const full = textOf(root);
		while (start < end && /\s/.test(full[start])) start++;
		while (end > start && /\s/.test(full[end - 1])) end--;
		if (end <= start) return null;
		const flat = (t) => t.replace(/[\t\n\r]/g, " ");
		return {
			start,
			text: flat(full.slice(start, end)),
			prefix: flat(full.slice(Math.max(0, start - PREFIX_LEN), start))
		};
	}
	/**
	* Finds a highlight in the article text: at its saved offset when the text still matches,
	* otherwise the copy whose preceding text matches best (the feed text and the full text differ).
	*/
	function locate(full, h) {
		if (!h.text) return -1;
		if (full.startsWith(h.text, h.start)) return h.start;
		let best = -1;
		let bestScore = -1;
		for (let i = full.indexOf(h.text); i >= 0; i = full.indexOf(h.text, i + 1)) {
			let score = 0;
			while (score < h.prefix.length && full[i - 1 - score] === h.prefix[h.prefix.length - 1 - score]) score++;
			if (score > bestScore) {
				best = i;
				bestScore = score;
			}
		}
		return best;
	}
	/** Curly quotes, dashes and no-break spaces as plain ones: devices and feeds write them differently. */
	var foldChar = (c) => /[\u2018\u2019\u201a\u201b\u02bc\u2032]/.test(c) ? "'" : /[\u201c\u201d\u201e\u2033]/.test(c) ? "\"" : /[\u2013\u2014\u2212]/.test(c) ? "-" : c;
	var isGap = (c) => /[\s\u00a0\u200b]/.test(c);
	/** The text without spaces and with plain quotes, and where each of its characters is in `text`. */
	function folded(text) {
		let s = "";
		const at = [];
		for (let i = 0; i < text.length; i++) {
			if (isGap(text[i])) continue;
			s += foldChar(text[i]);
			at.push(i);
		}
		return {
			s,
			at
		};
	}
	/**
	* Where a highlight is, as [start, end) in `full`. Exact text first; then ignoring spaces,
	* line breaks and quote styles, so highlights made on the Android app (whose text joins
	* paragraphs and curls quotes differently) are found too.
	*/
	function locateRange(full, h) {
		const exact = locate(full, h);
		if (exact >= 0) return [exact, exact + h.text.length];
		const f = folded(full);
		const needle = folded(h.text).s;
		if (!needle) return null;
		const before = folded(h.prefix).s;
		let best = -1;
		let bestScore = -1;
		for (let i = f.s.indexOf(needle); i >= 0; i = f.s.indexOf(needle, i + 1)) {
			let score = 0;
			while (score < before.length && f.s[i - 1 - score] === before[before.length - 1 - score]) score++;
			if (score > bestScore) {
				best = i;
				bestScore = score;
			}
		}
		return best < 0 ? null : [f.at[best], f.at[best + needle.length - 1] + 1];
	}
	// src/lib/sketch.ts
	var SKETCH_W = 1e3;
	var COLORS$3 = [
		"yellow",
		"green",
		"blue",
		"pink"
	];
	/** Ink colors on the paper strip: [light theme, dark theme]. The highlight swatches are too pale for strokes. */
	var SKETCH_INK = {
		yellow: ["#b26a00", "#ffc857"],
		green: ["#2e7d32", "#7ed492"],
		blue: ["#1a56c4", "#8ab4ff"],
		pink: ["#c2185b", "#f48fb1"]
	};
	function parseSketch(raw) {
		if (!raw) return null;
		try {
			const v = JSON.parse(raw);
			if (!v || !Array.isArray(v.s)) return null;
			const s = v.s.filter((st) => !!st && Array.isArray(st.p) && st.p.length >= 2).map((st) => ({
				c: COLORS$3.includes(st.c) ? st.c : "blue",
				w: typeof st.w === "number" && st.w > 0 ? st.w : 3,
				p: st.p.map((n) => typeof n === "number" && Number.isFinite(n) ? n : 0)
			}));
			if (!s.length) return null;
			return {
				h: typeof v.h === "number" && v.h > 0 ? v.h : heightOf(s),
				s
			};
		} catch {
			return null;
		}
	}
	/** Lowest point of the strokes, plus room for the stroke width. */
	function heightOf(s) {
		let max = 0;
		for (const st of s) for (let i = 1; i < st.p.length; i += 2) max = Math.max(max, st.p[i] + st.w);
		return max;
	}
	/** An SVG path through the points, smoothed with quadratic curves between midpoints. */
	function strokePath(p) {
		if (p.length < 4) {
			const [x, y] = p;
			return `M${x} ${y}l0.01 0`;
		}
		let d = `M${p[0]} ${p[1]}`;
		for (let i = 2; i < p.length - 2; i += 2) {
			const mx = (p[i] + p[i + 2]) / 2;
			const my = (p[i + 1] + p[i + 3]) / 2;
			d += `Q${p[i]} ${p[i + 1]} ${mx} ${my}`;
		}
		d += `L${p[p.length - 2]} ${p[p.length - 1]}`;
		return d;
	}
	/** The sketch as SVG markup; strokes take their color from the --ink-* variables (see SKETCH_CSS). */
	function sketchSvg(sk) {
		const paths = sk.s.map((st) => `<path d="${strokePath(st.p)}" stroke="var(--feeder-ink-${st.c})" stroke-width="${st.w}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`).join("");
		return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SKETCH_W} ${sk.h}" width="100%" preserveAspectRatio="xMinYMin meet" aria-hidden="true">${paths}</svg>`;
	}
	/** Look of the strips; for pages that don't load the app's styles (ZIM pages, ebook sections). */
	function sketchCss(dark) {
		return `
    .feeder-sketch { ${COLORS$3.map((c) => `--feeder-ink-${c}: ${SKETCH_INK[c][dark ? 1 : 0]};`).join(" ")} display: block; margin: 0.6em 0 0.2em; padding: 6px 8px; border-radius: 12px;
      background: ${dark ? "#2a2b24" : "#fffdf6"}; border-left: 3px solid var(--feeder-sketch-edge, #c2185b);
      cursor: pointer; text-indent: 0; line-height: 0; max-width: 40em; box-sizing: border-box; }
    .feeder-sketch svg { display: block; width: 100%; height: auto; }
    @media (max-width: 599px) {
      .feeder-sketch { width: fit-content; margin: 0.3em 0 0.3em auto; padding: 2px 12px; border-radius: 999px;
        border: 1px solid var(--feeder-sketch-edge, #c2185b); line-height: 1.6; font: 0.8em system-ui, sans-serif; opacity: 0.85; }
      .feeder-sketch svg { display: none; }
      .feeder-sketch::before { content: '\\270E  Sketch'; }
    }
  `;
	}
	/** Blocks a strip goes at the end of. A strip is added inside the block (as its last child) so the
	* positions of everything after it, like EPUB CFIs of later paragraphs, don't change. */
	var BLOCK = /^(P|LI|BLOCKQUOTE|H[1-6]|PRE|DD|DT|TD|TH|FIGCAPTION|CAPTION|SECTION|ARTICLE|DIV|BODY)$/;
	/** The strip element for a sketch highlight: a span shown as a block (a div can't go inside a <p>). */
	function sketchStrip(doc, id, color, sk) {
		const el = doc.createElementNS("http://www.w3.org/1999/xhtml", "span");
		el.className = "feeder-sketch";
		el.dataset.sketch = id;
		el.setAttribute("role", "button");
		el.setAttribute("aria-label", "Sketch");
		el.setAttribute("contenteditable", "false");
		el.style.setProperty("--feeder-sketch-edge", `var(--feeder-ink-${color})`);
		el.innerHTML = sketchSvg(sk);
		return el;
	}
	/** Adds the strip at the end of the block that holds `node`, below `root`. */
	function placeStrip(root, node, strip) {
		let el = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
		while (el && el !== root && !BLOCK.test(el.tagName.toUpperCase())) el = el.parentElement;
		if (!el || el === root) {
			let top = node;
			while (top.parentNode && top.parentNode !== root) top = top.parentNode;
			if (top.parentNode === root) {
				top.parentNode.insertBefore(strip, top.nextSibling);
				return;
			}
			root.append(strip);
			return;
		}
		el.append(strip);
	}
	/** Removes the strips added to a page before. */
	function removeStrips(root) {
		root.querySelectorAll(".feeder-sketch").forEach((s) => s.remove());
	}
	/** Whether a page shows light text on a dark background (to pick the strip's paper and inks). */
	function isDarkPage(doc) {
		const view = doc.defaultView;
		if (!view || !doc.body) return false;
		for (const el of [doc.body, doc.documentElement]) {
			const m = view.getComputedStyle(el).backgroundColor.match(/\d+(\.\d+)?/g);
			if (!m || m.length === 4 && Number(m[3]) === 0) continue;
			const [r, g, b] = m.map(Number);
			return .299 * r + .587 * g + .114 * b < 110;
		}
		return false;
	}
	/** Adds (or updates) the strip styles in a page that doesn't load the app's styles. */
	function injectSketchStyles(doc, dark = isDarkPage(doc)) {
		let style = doc.getElementById("feeder-sketch-style");
		if (!style) {
			style = doc.createElementNS("http://www.w3.org/1999/xhtml", "style");
			style.id = "feeder-sketch-style";
			(doc.head ?? doc.documentElement).append(style);
		}
		const css = sketchCss(dark);
		if (style.textContent !== css) style.textContent = css;
	}
	// src/lib/comments.ts
	/**
	* Comments on highlights, shown on the page without a tap (like comments in a shared document).
	*
	* "Highlight" is the colour on the text; "comment" is the words written on it (the `note` field,
	* which keeps its name in the database, sync and KOReader). Each block (paragraph, list item…)
	* that holds a commented highlight gets one `.feeder-comments` box as its last child, with one
	* `.feeder-comment` per comment. They hold no text nodes (the words are drawn from data
	* attributes by CSS), so read aloud, tap-to-read and highlight offsets see the same text.
	*
	* Used by the article reader (applyHighlights), on ZIM pages (lib/zim/marks.ts) and in ebooks
	* (lib/ebooks/nav.ts placeBookComments), which the Android app also runs, so both platforms show
	* comments the same way.
	*/
	var COLORS$2 = [
		"yellow",
		"green",
		"blue",
		"pink"
	];
	/** "Today 9:14", "Yesterday", "3 Dec": when a comment was written or last changed. */
	function commentWhen(at, now = Date.now()) {
		if (!at) return "";
		const d = new Date(at);
		const today = new Date(now);
		const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
		const diff = Math.round((day(today) - day(d)) / 864e5);
		if (diff === 0) return `Today ${d.toLocaleTimeString(void 0, {
			hour: "numeric",
			minute: "2-digit"
		})}`;
		if (diff === 1) return "Yesterday";
		return d.toLocaleDateString(void 0, {
			day: "numeric",
			month: "short",
			...d.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }
		});
	}
	function el(doc, cls) {
		const e = doc.createElementNS("http://www.w3.org/1999/xhtml", "span");
		e.className = cls;
		e.setAttribute("contenteditable", "false");
		return e;
	}
	/** The highlighted words as the card quotes them: one line, cut with "…" when long. */
	function commentQuote(text, max = 70) {
		const t = (text ?? "").replace(/\s+/g, " ").trim();
		if (!t) return "";
		return `\u201c${t.length > max ? `${t.slice(0, max - 1).trimEnd()}\u2026` : t}\u201d`;
	}
	/**
	* One comment card: no text nodes, CSS shows the data attributes. `n` is the comment's number on
	* the page, the same number as the dot after its highlighted words, so the two can be matched.
	*/
	function commentCard(doc, m, n) {
		const card = el(doc, `feeder-comment fc-${COLORS$2.includes(m.color) ? m.color : "yellow"}`);
		card.dataset.hl = m.id;
		card.dataset.comment = (m.note ?? "").trim();
		card.dataset.when = commentWhen(m.modifiedAt ?? m.createdAt);
		const quote = commentQuote(m.text);
		card.setAttribute("role", "button");
		card.setAttribute("tabindex", "0");
		card.setAttribute("aria-label", `Comment${n ? ` ${n}` : ""}${quote ? ` on ${quote}` : ""}: ${card.dataset.comment}`);
		if (n) {
			card.dataset.n = String(n);
			const num = el(doc, "fc-n");
			num.dataset.c = String(n);
			card.append(num);
		}
		if (quote) {
			const q = el(doc, "fc-quote");
			q.dataset.c = quote;
			card.append(q);
		}
		const words = el(doc, "fc-text");
		words.dataset.c = card.dataset.comment;
		const when = el(doc, "fc-when");
		when.dataset.c = card.dataset.when;
		card.append(words, when);
		return card;
	}
	/**
	* Adds the comment boxes for `marks` (those with a comment) under `root`, whose text is `full`.
	* Removes boxes added before. Comments are numbered 1, 2, 3… in reading order; the highlight's
	* last <mark> (articles) gets the same number, shown after the words. Returns, in that order,
	* each placed comment with its number and where its words are in `full`.
	*/
	function placeComments(root, full, marks) {
		removeComments(root);
		const doc = root.ownerDocument ?? root;
		const items = marks.filter((m) => m.note?.trim()).map((m) => ({
			m,
			at: locateRange(full, m)
		})).filter((x) => x.at !== null).sort((a, b) => a.at[0] - b.at[0] || a.at[1] - b.at[1]);
		if (!items.length) return [];
		const ends = [];
		let total = 0;
		const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		for (let n = walker.nextNode(); n; n = walker.nextNode()) {
			total += n.nodeValue?.length ?? 0;
			ends.push({
				node: n,
				end: total
			});
		}
		const boxes = /* @__PURE__ */ new Map();
		const out = [];
		for (const { m, at } of items) {
			const hit = ends.find((e) => e.end > at[0]);
			if (!hit) continue;
			const n = out.length + 1;
			addCommentAt(root, hit.node, m, boxes, n);
			const owned = root.querySelectorAll(`mark[data-hl="${cssId(m.id)}"]`);
			if (owned.length) owned[owned.length - 1].dataset.n = String(n);
			out.push({
				m,
				n,
				at
			});
		}
		return out;
	}
	var cssId = (id) => id.replace(/["\\]/g, "\\$&");
	/**
	* Adds one comment card at the end of the block that holds `node`, in that block's box ([boxes]
	* keeps the boxes made so far, one per block). The box goes in as the block's last child, so
	* nothing before it moves (ebook CFIs stay the same).
	*/
	function addCommentAt(root, node, m, boxes, n) {
		const doc = root.ownerDocument ?? root;
		const probe = el(doc, "feeder-comments");
		placeStrip(root, node, probe);
		const parent = probe.parentNode;
		const existing = boxes.get(parent);
		if (existing) {
			probe.remove();
			existing.append(commentCard(doc, m, n));
		} else {
			probe.append(commentCard(doc, m, n));
			boxes.set(parent, probe);
		}
	}
	function removeComments(root) {
		root.querySelectorAll(".feeder-comments").forEach((s) => s.remove());
		root.querySelectorAll(".feeder-cm-layer").forEach((s) => s.remove());
		root.querySelectorAll("mark[data-n]").forEach((m) => delete m.dataset.n);
	}
	/**
	* While the pointer is on a comment card, its highlighted words (and their number) get a ring,
	* so it's plain which words it is about. Returns a function that stops it.
	*/
	function ringOnHover(root) {
		const ringed = /* @__PURE__ */ new Set();
		const clear = () => {
			ringed.forEach((e) => e.classList.remove("fc-ring"));
			ringed.clear();
		};
		const over = (e) => {
			const card = commentAt(e.target);
			clear();
			const id = card?.dataset.hl;
			if (!id) return;
			root.querySelectorAll(`mark[data-hl="${cssId(id)}"], .feeder-cn[data-hl="${cssId(id)}"]`).forEach((x) => {
				x.classList.add("fc-ring");
				ringed.add(x);
			});
		};
		root.addEventListener("pointerover", over);
		root.addEventListener("focusin", over);
		return () => {
			root.removeEventListener("pointerover", over);
			root.removeEventListener("focusin", over);
			clear();
		};
	}
	/**
	* The comment numbers after highlighted words on pages whose highlights aren't elements (ZIM
	* pages use CSS Custom Highlights): small dots in a layer over the page, so the page's text is
	* untouched. Placed again when the page's size changes.
	*/
	function placeNumberDots(doc, items) {
		doc.getElementById("feeder-cn-layer")?.remove();
		const w = doc.defaultView;
		w?.__feederCnRo?.disconnect();
		if (!items.length || !doc.body) return;
		const layer = el(doc, "feeder-cn-layer");
		layer.id = "feeder-cn-layer";
		layer.setAttribute("aria-hidden", "true");
		const dots = items.map(({ id, n, color }) => {
			const d = el(doc, `feeder-cn fc-${COLORS$2.includes(color) ? color : "yellow"}`);
			d.dataset.hl = id;
			d.dataset.n = String(n);
			layer.append(d);
			return d;
		});
		doc.body.append(layer);
		const place = () => {
			const origin = layer.getBoundingClientRect();
			items.forEach(({ range }, i) => {
				const rects = [...range.getClientRects()].filter((r) => r.width || r.height);
				const last = rects[rects.length - 1];
				dots[i].style.display = last ? "" : "none";
				if (!last) return;
				dots[i].style.left = `${last.right - origin.left + 1}px`;
				dots[i].style.top = `${last.top - origin.top - 9}px`;
			});
		};
		floatComments(doc);
		place();
		if (w?.ResizeObserver) {
			const ro = new w.ResizeObserver(() => {
				floatComments(doc);
				place();
			});
			ro.observe(doc.body);
			w.__feederCnRo = ro;
		}
	}
	/** Room (px) the page must leave to the right of a paragraph before its comments move there. */
	var FLOAT_MIN = 260;
	/**
	* On a page with room to the right of its text (a ZIM site in a wide window), comment boxes move
	* into that margin, level with their paragraph, like comments in a shared document. Without the
	* room, or with comments hidden, they stay under the paragraph. Pages whose text isn't elements
	* we own (ZIM) only: articles do this with CSS (has-margin).
	*/
	function floatComments(doc) {
		const body = doc.body;
		if (!body) return;
		const boxes = [...doc.querySelectorAll(".feeder-comments")];
		for (const b of boxes) {
			const home = b.__fcHome;
			if (home && b.parentElement !== home && home.isConnected) {
				home.append(b);
				b.classList.remove("fc-floated");
				b.style.removeProperty("left");
				b.style.removeProperty("top");
				b.style.removeProperty("width");
			}
		}
		doc.getElementById("feeder-cm-layer")?.remove();
		if (!boxes.length || body.classList.contains("feeder-comments-off")) return;
		const view = doc.documentElement.clientWidth;
		const placed = boxes.map((b) => ({
			b,
			home: b.parentElement,
			r: b.parentElement.getBoundingClientRect()
		})).filter((x) => x.home !== body);
		if (!placed.length || placed.some((x) => view - x.r.right < FLOAT_MIN || somethingBeside(body, x.home, x.r, Math.min(300, view - x.r.right - 40)))) return;
		const layer = el(doc, "feeder-cm-layer");
		layer.id = "feeder-cm-layer";
		body.append(layer);
		const origin = layer.getBoundingClientRect();
		placed.sort((a, b) => a.r.top - b.r.top);
		let below = -Infinity;
		for (const { b, home, r } of placed) {
			b.__fcHome = home;
			const width = Math.min(300, view - r.right - 40);
			b.classList.add("fc-floated");
			b.style.left = `${r.right - origin.left + 20}px`;
			b.style.width = `${width}px`;
			layer.append(b);
			const top = Math.max(r.top - origin.top, below + 8);
			b.style.top = `${top}px`;
			below = top + b.offsetHeight;
		}
	}
	/**
	* Whether the page shows something of its own where a paragraph's comments would go in the right
	* margin (a site's sidebar or menu beside the text), so the cards would cover it: a visible
	* sibling of the paragraph or of one of its containers, to the right of it, at its height.
	*/
	function somethingBeside(body, home, r, width) {
		const left = r.right + 20;
		const right = left + width;
		const top = r.top;
		const bottom = r.top + Math.max(r.height, 120);
		for (let el = home; el && el !== body; el = el.parentElement) for (const sib of el.parentElement?.children ?? []) {
			if (sib === el || sib.classList.contains("feeder-cm-layer") || sib.classList.contains("feeder-cn-layer")) continue;
			const b = sib.getBoundingClientRect();
			if (!b.width || !b.height || b.right <= left || b.left >= right || b.bottom <= top || b.top >= bottom) continue;
			if (b.left < r.right - 1) continue;
			return true;
		}
		return false;
	}
	/** The comment card under a tap, if any. */
	function commentAt(target) {
		return target?.closest?.(".feeder-comment") ?? null;
	}
	var BUBBLE = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2.4' stroke-linejoin='round'%3E%3Cpath d='M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z'/%3E%3C/svg%3E\")";
	/**
	* The look of comments, for pages that don't load the app's styles (ZIM pages). The app's own
	* styles.css has the same rules with its tokens. `paper` = black on white, no tints.
	*/
	function commentCss(dark, paper = false) {
		const ink = paper ? "#000" : dark ? "#f0f3f1" : "#111813";
		const ink2 = paper ? "#000" : dark ? "#b9c3bd" : "#4a564f";
		const edge = paper ? "#000" : dark ? "#3a443e" : "#dde3df";
		const accent = paper ? "#000" : dark ? "#5bd08f" : "#1f7a4d";
		const tint = (bar, light, night) => `--fc-bar: ${paper ? "#000" : bar} !important; --fc-bg: ${paper ? "#fff" : dark ? night : light} !important;`;
		return `
    .feeder-comments { display: block !important; margin: 0.6em 0 0.4em !important; text-indent: 0 !important; font: 500 15px/1.45 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif !important; letter-spacing: normal !important; text-transform: none !important; }
    .feeder-comment { display: block !important; position: relative !important; box-sizing: border-box !important; margin: 0 0 8px !important; padding: 10px 14px 10px 38px !important;
      border-radius: 12px !important; background: var(--fc-bg) !important; border: ${paper ? "2px" : "1px"} solid var(--fc-bar) !important; border-left-width: 5px !important;
      color: ${ink} !important; cursor: pointer; text-align: left !important; white-space: pre-wrap !important; font-style: normal !important; max-width: 40em;
      box-shadow: ${paper ? "none" : dark ? "0 2px 8px rgba(0,0,0,.45)" : "0 2px 8px rgba(0,0,0,.12)"} !important; float: none !important;
      break-inside: avoid !important; -webkit-column-break-inside: avoid !important; }
    .feeder-comment:focus-visible { outline: 2px solid ${accent} !important; }
    .feeder-comment::before { content: '' !important; position: absolute !important; left: 12px !important; top: 12px !important; width: 18px !important; height: 18px !important;
      background: var(--fc-bar) !important; -webkit-mask: ${BUBBLE} center / contain no-repeat; mask: ${BUBBLE} center / contain no-repeat; }
    .feeder-comment .fc-text, .feeder-comment .fc-when { display: block !important; color: inherit !important; font: inherit !important; font-style: normal !important;
      background: none !important; margin: 0 !important; padding: 0 !important; border: 0 !important; text-decoration: none !important; }
    .feeder-comment .fc-text::before { content: attr(data-c); }
    .feeder-comment .fc-when::before { content: attr(data-c); font-size: 12px !important; font-weight: 400 !important; color: ${ink2} !important; }
    .feeder-comment .fc-when:empty[data-c=''] { display: none !important; }
    .feeder-comment.fc-yellow { ${tint("#d9a800", "#fff4c2", "#3d3412")} }
    .feeder-comment.fc-green { ${tint("#2fa86a", "#dcf3e6", "#163323")} }
    .feeder-comment.fc-blue { ${tint("#3b82f6", "#dfeafe", "#172a48")} }
    .feeder-comment.fc-pink { ${tint("#db4f9b", "#fbe0ef", "#3d1a2e")} }
    .feeder-comment.active { outline: 2px solid ${accent} !important; outline-offset: 1px; }
    .feeder-comments-off .feeder-comments { display: inline !important; margin: 0 0 0 4px !important; }
    .feeder-comments-off .feeder-comment:not(.open) { display: inline-block !important; vertical-align: middle; width: 28px !important; height: 24px !important; padding: 0 !important; margin: 0 2px !important;
      border-radius: 12px !important; border: 1px solid ${edge} !important; background: ${paper ? "#fff" : dark ? "#151a17" : "#fff"} !important; box-shadow: none !important; }
    .feeder-comments-off .feeder-comment:not(.open)::before { left: 6px !important; top: 4px !important; width: 15px !important; height: 15px !important; background: ${accent} !important; }
    .feeder-comments-off .feeder-comment:not(.open) > span { display: none !important; }
    .feeder-comments-off .feeder-comment.open { display: block !important; margin-top: 6px !important; }
    .feeder-comment[data-n]::before { display: none !important; }
    .feeder-comment .fc-n { position: absolute !important; left: 10px !important; top: 10px !important; width: 22px !important; height: 22px !important; border-radius: 11px !important;
      background: var(--fc-bar) !important; color: ${paper ? "#fff" : dark ? "#111" : "#fff"} !important; text-align: center !important; font: 700 12.5px/22px system-ui, -apple-system, sans-serif !important; }
    .feeder-comment .fc-n::before { content: attr(data-c); }
    .feeder-comment .fc-quote { display: block !important; margin: 0 0 2px !important; color: ${ink2} !important; font: italic 400 14px/1.4 Georgia, 'Times New Roman', serif !important;
      white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important; }
    .feeder-comment .fc-quote::before { content: attr(data-c); }
    .feeder-comments-off .feeder-comment[data-n]:not(.open) { width: auto !important; padding: 0 8px 0 25px !important; }
    .feeder-comments-off .feeder-comment[data-n]:not(.open)::before { display: block !important; }
    .feeder-comments-off .feeder-comment:not(.open) > .fc-n { display: inline !important; position: static !important; background: none !important; color: ${accent} !important; font: 700 12px/22px system-ui, sans-serif !important; width: auto !important; height: auto !important; }
    .feeder-cn-layer { position: absolute !important; left: 0 !important; top: 0 !important; width: 0 !important; height: 0 !important; overflow: visible !important; pointer-events: none !important; z-index: 2 !important; }
    .feeder-cn { position: absolute !important; display: block !important; min-width: 15px !important; height: 15px !important; padding: 0 3px !important; box-sizing: border-box !important; border-radius: 8px !important;
      background: var(--fc-bar) !important; color: ${paper ? "#fff" : dark ? "#111" : "#fff"} !important; text-align: center !important; font: 700 10px/15px system-ui, -apple-system, sans-serif !important; }
    .feeder-cn::before { content: attr(data-n); }
    .feeder-cn.fc-yellow { --fc-bar: ${paper ? "#000" : "#d9a800"}; } .feeder-cn.fc-green { --fc-bar: ${paper ? "#000" : "#2fa86a"}; }
    .feeder-cn.fc-blue { --fc-bar: ${paper ? "#000" : "#3b82f6"}; } .feeder-cn.fc-pink { --fc-bar: ${paper ? "#000" : "#db4f9b"}; }
    .feeder-cn.fc-ring { box-shadow: 0 0 0 2px ${accent} !important; }
    .feeder-cm-layer { position: absolute !important; left: 0 !important; top: 0 !important; width: 0 !important; height: 0 !important; overflow: visible !important; z-index: 3 !important; }
    .feeder-comments.fc-floated { position: absolute !important; margin: 0 !important; }
    .feeder-comments.fc-floated .feeder-comment { max-width: none !important; }
  `;
	}
	/** Adds (or updates) the comment styles in a page that doesn't load the app's styles. */
	function injectCommentStyles(doc, dark, paper = false) {
		let style = doc.getElementById("feeder-comment-style");
		if (!style) {
			style = doc.createElementNS("http://www.w3.org/1999/xhtml", "style");
			style.id = "feeder-comment-style";
			(doc.head ?? doc.documentElement).append(style);
		}
		const css = commentCss(dark, paper);
		if (style.textContent !== css) style.textContent = css;
	}
	// src/lib/rightClick.ts
	/** Top left of a popup at the pointer: below and right of it, flipped where there's no room, inside the window. */
	function popupPlace(at, size, win, gap = 8) {
		const left = at.x + gap + size.width <= win.width - gap ? at.x + gap : at.x - gap - size.width;
		const top = at.y + gap + size.height <= win.height - gap ? at.y + gap : at.y - gap - size.height;
		return {
			left: Math.max(gap, Math.min(left, win.width - size.width - gap)),
			top: Math.max(gap, Math.min(top, win.height - size.height - gap))
		};
	}
	/**
	* Top left of a popup beside text: centered under it and its touch handles, or over it and the
	* system's own Copy bar where there is no room below. Always inside the window.
	*/
	function besidePlace([left, top, right, bottom], size, win, gap = 8) {
		const under = bottom + 32;
		const over = top - 72 - size.height;
		const lowest = win.height - size.height - gap;
		return {
			left: Math.max(gap, Math.min((left + right - size.width) / 2, win.width - size.width - gap)),
			top: under <= lowest ? under : over >= gap ? over : Math.max(gap, (win.height - size.height) / 2)
		};
	}
	// src/lib/selectionBox.ts
	/**
	* Where a range shows in the app's window, also from inside a page's (scaled) iframe. Only the part
	* inside the window counts; null when none of it is.
	*/
	function rangeBox(range) {
		const own = range.startContainer.ownerDocument?.defaultView;
		if (!own) return null;
		const frame = own.frameElement;
		const host = frame?.ownerDocument.defaultView ?? own;
		const at = frame?.getBoundingClientRect();
		const scale = at && frame?.offsetWidth ? at.width / frame.offsetWidth : 1;
		let box = null;
		for (const r of range.getClientRects()) {
			if (!r.width || !r.height) continue;
			const left = (at?.left ?? 0) + r.left * scale;
			const top = (at?.top ?? 0) + r.top * scale;
			const right = left + r.width * scale;
			const bottom = top + r.height * scale;
			if (right <= 0 || bottom <= 0 || left >= host.innerWidth || top >= host.innerHeight) continue;
			box = box ? [
				Math.min(box[0], left),
				Math.min(box[1], top),
				Math.max(box[2], right),
				Math.max(box[3], bottom)
			] : [
				left,
				top,
				right,
				bottom
			];
		}
		return box;
	}
	// src/lib/zim/marks.ts
	/**
	* Highlights and read aloud marks on a ZIM page. Shared by the web app's ZIM reader (the page is
	* in a same-origin iframe) and the Android app (built into a script it injects into its WebView,
	* see src/zim-android), so both find highlights at the same places.
	*
	* Nothing is added to the page's tree: marks are CSS Custom Highlights, so the page's own
	* scripts and styles see the page as it was, and text offsets stay the same.
	*
	* A highlight is anchored like an article highlight: its text, where it starts in the text of
	* the page's body (every text node, see textOf) and a few characters before it.
	*/
	var COLORS$1 = [
		"yellow",
		"green",
		"blue",
		"pink"
	];
	/** Adds the look of highlights and of the spoken sentence and word to the page, once. */
	function injectMarkStyles(doc) {
		if (doc.getElementById("feeder-zim-marks")) return;
		const style = doc.createElement("style");
		style.id = "feeder-zim-marks";
		style.textContent = `
    ::highlight(feeder-hl-yellow) { background-color: rgba(255, 212, 59, 0.5); }
    ::highlight(feeder-hl-green) { background-color: rgba(92, 197, 131, 0.45); }
    ::highlight(feeder-hl-blue) { background-color: rgba(90, 165, 240, 0.45); }
    ::highlight(feeder-hl-pink) { background-color: rgba(224, 123, 180, 0.45); }
    ::highlight(feeder-hlc-yellow) { text-decoration: underline 2px #d9a800; text-underline-offset: 3px; }
    ::highlight(feeder-hlc-green) { text-decoration: underline 2px #2fa86a; text-underline-offset: 3px; }
    ::highlight(feeder-hlc-blue) { text-decoration: underline 2px #3b82f6; text-underline-offset: 3px; }
    ::highlight(feeder-hlc-pink) { text-decoration: underline 2px #db4f9b; text-underline-offset: 3px; }
    ::highlight(ra-sentence) { background-color: rgba(31, 111, 74, 0.18); }
    ::highlight(ra-word) { background-color: rgba(31, 111, 74, 0.45); }
  `;
		(doc.head ?? doc.documentElement).append(style);
	}
	/** The range of [start, end) in `root`'s text (counted as textOf counts it). */
	function rangeAt(root, start, end) {
		const doc = root.ownerDocument ?? root;
		const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT);
		let total = 0;
		let range = null;
		for (let n = walker.nextNode(); n; n = walker.nextNode()) {
			const len = n.nodeValue?.length ?? 0;
			if (!range && start < total + len) {
				range = doc.createRange();
				range.setStart(n, start - total);
			}
			if (range && end <= total + len) {
				range.setEnd(n, end - total);
				return range;
			}
			total += len;
		}
		return null;
	}
	/**
	* Paints the highlights on the page, and their comments under their paragraphs; returns where
	* each highlight is (for taps). `paper`: the app's e-ink theme (black on white comments).
	*/
	function paintHighlights(doc, marks, opts = {}) {
		const w = doc.defaultView;
		const out = /* @__PURE__ */ new Map();
		const root = doc.body;
		if (!root) return out;
		const full = textOf(root);
		paintSketches(doc, full, marks.filter((m) => m.sketch));
		const byColor = /* @__PURE__ */ new Map();
		for (const m of marks) {
			if (m.sketch) continue;
			const at = locateRange(full, m);
			if (!at) continue;
			const r = rangeAt(root, at[0], at[1]);
			if (!r) continue;
			out.set(m.id, r);
			const color = COLORS$1.includes(m.color) ? m.color : "yellow";
			byColor.set(color, [...byColor.get(color) ?? [], r]);
		}
		const withComments = marks.filter((m) => !m.sketch && m.note?.trim() && out.has(m.id));
		if (withComments.length) injectCommentStyles(doc, isDarkPage(doc), opts.paper);
		const numbered = placeComments(root, full, withComments);
		placeNumberDots(doc, numbered.map(({ m, n }) => ({
			id: m.id,
			n,
			color: m.color,
			range: out.get(m.id)
		})));
		const underlined = /* @__PURE__ */ new Map();
		for (const { m } of numbered) {
			const color = COLORS$1.includes(m.color) ? m.color : "yellow";
			underlined.set(color, [...underlined.get(color) ?? [], out.get(m.id)]);
		}
		const registry = w?.CSS && "highlights" in w.CSS ? w.CSS.highlights : null;
		if (registry && w?.Highlight) for (const c of COLORS$1) {
			const ranges = byColor.get(c);
			if (ranges?.length) registry.set(`feeder-hl-${c}`, new w.Highlight(...ranges));
			else registry.delete(`feeder-hl-${c}`);
			const lined = underlined.get(c);
			if (lined?.length) registry.set(`feeder-hlc-${c}`, new w.Highlight(...lined));
			else registry.delete(`feeder-hlc-${c}`);
		}
		return out;
	}
	/** The text position under a point of the page's viewport. */
	function caretAt(doc, x, y) {
		if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
		const d = doc;
		try {
			const pos = d.caretPositionFromPoint?.(x, y);
			if (pos) return {
				node: pos.offsetNode,
				offset: pos.offset
			};
			const r = doc.caretRangeFromPoint?.(x, y);
			return r ? {
				node: r.startContainer,
				offset: r.startOffset
			} : null;
		} catch {
			return null;
		}
	}
	/** The highlight under a tap, if any. */
	function highlightAt(doc, x, y, painted) {
		const at = caretAt(doc, x, y);
		if (!at) return null;
		for (const [id, r] of painted) try {
			if (r.isPointInRange(at.node, at.offset)) {
				for (const box of r.getClientRects()) if (x >= box.left - 2 && x <= box.right + 2 && y >= box.top - 2 && y <= box.bottom + 2) return id;
			}
		} catch {}
		return null;
	}
	/** The page's selection as a highlight anchor, or null when nothing is selected. */
	function selectionAnchor(doc) {
		const sel = doc.getSelection();
		if (!sel || sel.isCollapsed || !sel.rangeCount || !doc.body) return null;
		return anchorOf(doc.body, sel.getRangeAt(0));
	}
	/** Scrolls a highlight to about a third of the way down. */
	function scrollToRange(doc, r) {
		const w = doc.defaultView;
		const rect = r.getClientRects()[0] ?? r.getBoundingClientRect();
		if (!w || !rect) return;
		w.scrollTo({ top: Math.max(0, w.scrollY + rect.top - w.innerHeight * .33) });
	}
	/**
	* What read aloud reads: the page's main content when it marks one (Wikipedia's article, a docs
	* site's <main>), so menus and headers aren't read out; else the whole page.
	*/
	function readableRoot(doc) {
		const body = doc.body;
		if (!body) return null;
		const total = (body.textContent ?? "").trim().length;
		for (const sel of [
			"main",
			"[role=\"main\"]",
			"article",
			"#content",
			"#mw-content-text"
		]) {
			const el = doc.querySelector(sel);
			if (el && (el.textContent ?? "").trim().length > Math.min(200, total * .3)) return el;
		}
		return body;
	}
	/**
	* Shows margin sketches as strips after the paragraph their text ends in (a sketch whose text
	* isn't on the page goes at the end). Strips hold no text, so text offsets stay the same.
	*/
	function paintSketches(doc, full, sketches) {
		const root = doc.body;
		if (!root) return;
		removeStrips(root);
		if (!sketches.length) return;
		injectSketchStyles(doc);
		const items = sketches.map((m) => ({
			m,
			sk: parseSketch(m.sketch),
			at: locateRange(full, m)
		})).filter((x) => x.sk).sort((a, b) => (a.at?.[1] ?? Infinity) - (b.at?.[1] ?? Infinity));
		for (const { m, sk, at } of items) {
			const strip = sketchStrip(doc, m.id, COLORS$1.includes(m.color) ? m.color : "pink", sk);
			const r = at ? rangeAt(root, at[0], at[1]) : null;
			if (r) placeStrip(root, r.endContainer, strip);
			else root.append(strip);
		}
	}
	/** The sketch strip under a tap, if any. */
	function sketchAt(target) {
		return (target?.closest?.(".feeder-sketch"))?.dataset.sketch ?? null;
	}
	// src/extension/shared.ts
	var WEB_ITEM_PREFIX = "web:\n";
	var webItemId = (url) => `${WEB_ITEM_PREFIX}${url}`;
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
	/**
	* A note on the whole page (the side panel's note button): a highlight with no place in the text
	* (start -1) whose text is the page's title, so every device's Highlights list still shows it.
	*/
	var isPageNote = (v) => v.start < 0;
	/** chrome.storage.local key: sites (host names) where highlights and comments are hidden. */
	var HIDDEN_SITES = "hiddenSites";
	/** A page's site as the side panel groups it: host name without "www.". */
	function siteOf(url) {
		try {
			return new URL(url).hostname.replace(/^www\./, "");
		} catch {
			return "";
		}
	}
	/** Sent to tabs and the side panel when something they show changed. */
	var CHANGED = "feeder-changed";
	// src/extension/page.ts
	/**
	* The page helper on every web page: highlights and comments, shown exactly as Feeder shows them
	* on ZIM pages (lib/zim/marks.ts paints them: CSS Custom Highlights, numbered dots after the
	* words, comment cards under their paragraph or in the right margin), and the highlight toolbar
	* Feeder uses (components/HighlightPopup.tsx): four colours, Comment, and ⋯.
	*
	* Highlights are kept and synced by the background (sync.ts); this only asks for the page's and
	* tells it what changed. Built into web/extension/page.js (npm run build:extension).
	*/
	var COLORS = [
		{
			id: "yellow",
			label: "Yellow",
			swatch: "#ffe066"
		},
		{
			id: "green",
			label: "Green",
			swatch: "#b7ebc8"
		},
		{
			id: "blue",
			label: "Blue",
			swatch: "#bcdcff"
		},
		{
			id: "pink",
			label: "Pink",
			swatch: "#f6c3e0"
		}
	];
	var ICONS = {
		comment: "M9 22a1 1 0 0 1-1-1v-3H4a2 2 0 0 1-2-2V4c0-1.11.9-2 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6.1l-3.7 3.71c-.2.19-.45.29-.7.29H9m1-6v3.08L13.08 16H20V4H4v12h6Z",
		moreHoriz: "M16 12a2 2 0 0 1 2-2 2 2 0 0 1 2 2 2 2 0 0 1-2 2 2 2 0 0 1-2-2m-6 0a2 2 0 0 1 2-2 2 2 0 0 1 2 2 2 2 0 0 1-2 2 2 2 0 0 1-2-2m-6 0a2 2 0 0 1 2-2 2 2 0 0 1 2 2 2 2 0 0 1-2 2 2 2 0 0 1-2-2Z",
		delete: "M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6v12M19 4h-3.5l-1-1h-5l-1 1H5v2h14V4Z",
		link: "M3.9 12c0-1.71 1.39-3.1 3.1-3.1h4V7H7a5 5 0 0 0-5 5 5 5 0 0 0 5 5h4v-1.9H7c-1.71 0-3.1-1.39-3.1-3.1M8 13h8v-2H8v2m9-6h-4v1.9h4c1.71 0 3.1 1.39 3.1 3.1 0 1.71-1.39 3.1-3.1 3.1h-4V17h4a5 5 0 0 0 5-5 5 5 0 0 0-5-5Z",
		listen: "M3 9v6h4l5 5V4L7 9H3m13.5 3A4.5 4.5 0 0 0 14 8v8a4.47 4.47 0 0 0 2.5-4M14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4-.91 7-4.49 7-8.77 0-4.28-3-7.86-7-8.77Z",
		summarize: "M7.5 5.6 10 7 8.6 4.5 10 2 7.5 3.4 5 2l1.4 2.5L5 7l2.5-1.4m12 9.8L17 14l1.4 2.5L17 19l2.5-1.4L22 19l-1.4-2.5L22 14l-2.5 1.4M22 2l-2.5 1.4L17 2l1.4 2.5L17 7l2.5-1.4L22 7l-1.4-2.5L22 2m-7.63 5.29a.996.996 0 0 0-1.41 0L1.29 18.96a.996.996 0 0 0 0 1.41l2.34 2.34c.39.39 1.02.39 1.41 0L16.7 11.05a.996.996 0 0 0 0-1.41l-2.33-2.35m-1.03 5.49-2.12-2.12 2.44-2.44 2.12 2.12-2.44 2.44Z"
	};
	var icon = (name, size) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="${ICONS[name]}"/></svg>`;
	/** The toolbar's look: Feeder's tokens (top of styles.css, copied: pages don't load it) and its .hl-pop rules. */
	var TOOLBAR_CSS = `
  :host { all: initial; }
  .pop, .toast { --font-ui: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; --fs-md: 14px; --fs-base: 15px; --r-sm: 8px; --r-md: 12px; --r-xl: 24px; --r-pill: 999px;
    --sp-1: 4px; --sp-2: 8px; --sp-3: 12px; --sp-5: 24px; --control-h: 36px; --swatch: 28px; --swatch-sm: 22px;
    --surface: #fff; --surface-2: #eef4ee; --text: #191c1a; --text-2: #4f5a52; --border: #d6ddd7; --accent: #1f7a4d; --accent-ink: #fff; --accent-soft: #cdeedb; --danger: #b3261e; --bg: #fbfdf9;
    --toast-bg: #1f2a24; --toast-ink: #fff; --shadow-pop: 0 4px 24px rgba(0,0,0,.28); --shadow-lg: 0 12px 32px rgba(0,0,0,.18); }
  .pop.dark { --surface: #151a17; --surface-2: #1d231f; --text: #f0f4f1; --text-2: #b6c0ba; --border: #2f3832; --accent: #5bd08f; --accent-ink: #0b2416; --accent-soft: #1f4a33; --danger: #f2b8b5; --bg: #0f1311; }
  .pop { position: fixed; z-index: 2147483647; max-width: calc(100vw - 16px); border: 1px solid var(--border); border-radius: var(--r-xl); background: var(--surface); color: var(--text);
    box-shadow: var(--shadow-pop); outline: none; font: 400 var(--fs-md) / 1.4 var(--font-ui); box-sizing: border-box; }
  .pop *, .pop *::before { box-sizing: border-box; }
  .row { display: flex; align-items: center; gap: var(--sp-2); padding: var(--sp-2) var(--sp-3); }
  .swatch { width: var(--swatch); height: var(--swatch); flex-shrink: 0; border-radius: var(--r-pill); border: 2px solid var(--border); padding: 0; cursor: pointer; }
  .swatch.on { outline: 2px solid var(--accent); outline-offset: 1px; }
  .swatch.small { width: var(--swatch-sm); height: var(--swatch-sm); }
  .sep { width: 1px; height: 24px; margin: 0 var(--sp-1); background: var(--border); }
  .comment { display: inline-flex; align-items: center; gap: 6px; height: var(--control-h); padding: 0 var(--sp-3); border: 0; border-radius: var(--r-pill); background: var(--accent-soft); color: var(--text);
    font: 600 var(--fs-md) var(--font-ui); cursor: pointer; }
  .comment.on { outline: 2px solid var(--accent); }
  .btn { display: grid; place-items: center; width: var(--control-h); height: var(--control-h); padding: 0; border: 0; border-radius: var(--r-pill); background: none; color: var(--text-2); cursor: pointer; }
  .btn:hover, .btn.on { background: var(--accent-soft); }
  .more { display: flex; flex-direction: column; padding: var(--sp-1) 0; border-top: 1px solid var(--border); margin-top: var(--sp-1); }
  .more button { display: flex; align-items: center; gap: var(--sp-2); height: var(--control-h); padding: 0 var(--sp-3); border: 0; background: transparent; color: var(--text); font: 500 var(--fs-md) var(--font-ui);
    text-align: left; cursor: pointer; border-radius: var(--r-sm); }
  .more button:hover { background: var(--surface-2); }
  .more button.danger { color: var(--danger); }
  .note { display: flex; flex-direction: column; align-items: stretch; gap: var(--sp-2); padding: var(--sp-1) var(--sp-3) var(--sp-3); width: min(360px, calc(100vw - 32px)); }
  textarea { width: 100%; min-height: 72px; resize: vertical; border: 1px solid var(--border); border-radius: var(--r-md); padding: var(--sp-2) 10px; background: var(--bg); color: var(--text);
    font: 400 var(--fs-base) / 1.45 var(--font-ui); outline: none; }
  textarea:focus { border-color: var(--accent); }
  .actions { display: flex; align-items: center; gap: var(--sp-2); }
  .actions .spacer { flex: 1; }
  .colors { display: flex; gap: 6px; }
  .mf { display: inline-flex; align-items: center; gap: 6px; height: var(--control-h); padding: 0 var(--sp-3); border-radius: var(--r-sm); border: 1px solid var(--border); background: var(--surface); color: var(--text);
    font: 500 var(--fs-md) var(--font-ui); cursor: pointer; white-space: nowrap; }
  .mf.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); }
  .mf:disabled { opacity: .5; cursor: default; }
  .toast { position: fixed; z-index: 2147483647; left: 50%; bottom: var(--sp-5); transform: translateX(-50%); max-width: min(480px, calc(100vw - 32px)); padding: 10px var(--sp-3); border-radius: var(--r-md);
    background: var(--toast-bg); color: var(--toast-ink); font: 500 var(--fs-md) / 1.4 var(--font-ui); box-shadow: var(--shadow-lg); }
`;
	var w = window;
	if (!w.__feederPage && document.body && window.top === window) {
		w.__feederPage = true;
		start();
	}
	function send(msg) {
		return chrome.runtime.sendMessage(msg).then((r) => {
			if (!r?.ok) throw new Error(r?.error ?? "Feeder page helper did not answer");
			return r.r;
		});
	}
	function start() {
		let current = pageKeyOf(location.href);
		let data = null;
		let painted = /* @__PURE__ */ new Map();
		let everPainted = false;
		const host = document.createElement("feeder-page-helper");
		host.style.cssText = "all: initial; position: fixed; left: 0; top: 0; width: 0; height: 0; z-index: 2147483647;";
		const root = host.attachShadow({ mode: "open" });
		const style = document.createElement("style");
		style.textContent = TOOLBAR_CSS;
		root.append(style);
		document.documentElement.append(host);
		for (const t of [
			"keydown",
			"keyup",
			"keypress"
		]) host.addEventListener(t, (e) => e.stopPropagation());
		let hidden = false;
		const readHidden = (list) => Array.isArray(list) && list.includes(siteOf(location.href));
		chrome.storage.local.get(HIDDEN_SITES).then((r) => {
			hidden = readHidden(r[HIDDEN_SITES]);
			paint();
		});
		chrome.storage.onChanged.addListener((changes, area) => {
			if (area !== "local" || !("hiddenSites" in changes)) return;
			const was = hidden;
			hidden = readHidden(changes[HIDDEN_SITES].newValue);
			if (hidden === was) return;
			if (hidden) closeToolbar();
			paint();
		});
		const marksOf = (d) => (hidden ? [] : d.highlights.filter((h) => !isPageNote(h.v))).map(({ id, v, ts }) => ({
			id,
			text: v.text,
			start: v.start,
			prefix: v.prefix,
			color: v.color,
			note: v.note,
			createdAt: v.createdAt,
			modifiedAt: ts,
			...v.sketch ? { sketch: v.sketch } : {}
		}));
		let observer = null;
		const paint = () => {
			if (!data) return;
			const marks = marksOf(data);
			if (!marks.length && !everPainted) return;
			everPainted = true;
			observer?.disconnect();
			injectMarkStyles(document);
			painted = paintHighlights(document, marks);
			observer?.takeRecords();
			observe();
		};
		let repaintTimer = 0;
		let lastRepaint = 0;
		const ours = (n) => n instanceof Element && (n.matches(".feeder-comments, .feeder-cn-layer, .feeder-cm-layer, .feeder-sketch, feeder-page-helper") || !!n.closest(".feeder-comments, .feeder-cm-layer"));
		const observe = () => {
			if (!data?.highlights.length) return;
			observer ??= new MutationObserver((records) => {
				if (records.every((r) => r.target instanceof Element && ours(r.target)) || records.every((r) => [...r.addedNodes, ...r.removedNodes].every(ours))) return;
				window.clearTimeout(repaintTimer);
				repaintTimer = window.setTimeout(() => {
					if (document.getSelection()?.isCollapsed === false || Date.now() - lastRepaint < 2e3) return;
					lastRepaint = Date.now();
					paint();
				}, 900);
			});
			observer.observe(document.body, {
				childList: true,
				subtree: true,
				characterData: true
			});
		};
		const load = async () => {
			try {
				data = await send({
					type: "page-data",
					url: current
				});
				paint();
			} catch {}
		};
		load();
		window.setInterval(() => {
			const now = pageKeyOf(location.href);
			if (now === current) return;
			current = now;
			closeToolbar();
			data = null;
			load().then(() => {
				window.setTimeout(paint, 1500);
			});
		}, 1e3);
		ringOnHover(document);
		let pop = null;
		let follow = 0;
		let toastTimer = 0;
		const toast = (text) => {
			root.querySelector(".toast")?.remove();
			const t = document.createElement("div");
			t.className = "toast";
			t.setAttribute("role", "status");
			t.textContent = text;
			root.append(t);
			window.clearTimeout(toastTimer);
			toastTimer = window.setTimeout(() => t.remove(), 4e3);
		};
		function closeToolbar() {
			window.clearInterval(follow);
			pop?.remove();
			pop = null;
			keepComment = null;
		}
		/** Saves a comment typed into the open toolbar, if any; set by openToolbar. */
		let keepComment = null;
		/** A click elsewhere, Esc or hiding: a typed comment is saved, never thrown away (Cancel discards). */
		function dismissToolbar() {
			if (!keepComment?.()) closeToolbar();
		}
		const siteName = () => document.querySelector("meta[property=\"og:site_name\"]")?.content?.trim() || location.hostname.replace(/^www\./, "");
		const pageImage = () => {
			const src = document.querySelector("meta[property=\"og:image\"], meta[name=\"twitter:image\"]")?.content?.trim();
			try {
				return src ? new URL(src, location.href).toString() : null;
			} catch {
				return null;
			}
		};
		/**
		* A new highlight goes with the page it was made on (`key`); on a page Feeder has as an article,
		* with that article (only while what's loaded is that page's).
		*/
		const itemFields = (key) => {
			const article = key === current ? data?.highlights.find((h) => !h.v.item.startsWith(WEB_ITEM_PREFIX))?.v : void 0;
			if (article) return {
				item: article.item,
				title: article.title,
				link: article.link,
				feed: article.feed,
				image: article.image
			};
			return {
				item: webItemId(key),
				title: document.title.trim() || location.hostname,
				link: key,
				feed: siteName(),
				image: pageImage()
			};
		};
		const changed = () => {
			paint();
			chrome.runtime.sendMessage({ type: CHANGED }).catch(() => void 0);
		};
		const saveNew = async (anchor, color, note) => {
			if (anchor.page !== pageKeyOf(location.href)) {
				toast("The page changed: select the text again");
				return;
			}
			const id = crypto.randomUUID();
			const v = {
				...itemFields(anchor.page),
				text: anchor.text,
				start: anchor.start,
				prefix: anchor.prefix,
				color,
				note: note.trim(),
				createdAt: Date.now()
			};
			data?.highlights.push({
				id,
				v,
				ts: Date.now()
			});
			document.getSelection()?.removeAllRanges();
			changed();
			try {
				await send({
					type: "save-highlight",
					id,
					v
				});
				const info = data?.sync;
				if (info && !info.connected) toast("Saved in Chrome. Click the Feeder button in the toolbar to connect it to your Feeder.");
			} catch (e) {
				toast(`Couldn’t save the highlight: ${e instanceof Error ? e.message : e}`);
			}
		};
		const saveExisting = async (id, patch) => {
			const h = data?.highlights.find((x) => x.id === id);
			if (!h) return;
			h.v = {
				...h.v,
				...patch
			};
			h.ts = Date.now();
			changed();
			await send({
				type: "save-highlight",
				id,
				v: h.v
			}).catch((e) => toast(`Couldn’t save: ${e instanceof Error ? e.message : e}`));
		};
		const remove = async (id) => {
			if (data) data.highlights = data.highlights.filter((x) => x.id !== id);
			changed();
			await send({
				type: "delete-highlight",
				id
			}).catch((e) => toast(`Couldn’t delete: ${e instanceof Error ? e.message : e}`));
		};
		const copy = async (text, note) => {
			const lines = [
				`“${text}”`,
				note ? `\n${note}` : "",
				`\n— ${document.title.trim()}`,
				current
			].filter(Boolean);
			await navigator.clipboard.writeText(lines.join("\n")).then(() => toast("Copied"), () => toast("Couldn’t copy"));
		};
		const LAST_COLOR = "feeder.pageHelper.lastColor";
		const lastColor = () => {
			const c = localStorage.getItem(LAST_COLOR);
			return COLORS.some((x) => x.id === c) ? c : "yellow";
		};
		/**
		* Opens the toolbar: for selected text (`range`, follows the text) or a saved highlight (at the
		* pointer). Same parts as Feeder's: colours highlight at once, Comment opens a comment box.
		*/
		function openToolbar(o) {
			closeToolbar();
			const existing = o.id ? data?.highlights.find((h) => h.id === o.id) : void 0;
			if (o.id && !existing) return;
			let color = existing?.v.color ?? lastColor();
			let noteOpen = !!existing?.v.note || !!o.commenting;
			let moreOpen = false;
			const el = document.createElement("div");
			el.className = `pop${isDarkPage(document) ? " dark" : ""}`;
			el.setAttribute("role", "toolbar");
			el.setAttribute("aria-label", existing ? "Highlight" : "New highlight");
			el.tabIndex = -1;
			el.addEventListener("mousedown", (e) => {
				if (!existing && !noteOpen && !(e.target instanceof HTMLTextAreaElement)) e.preventDefault();
			});
			el.addEventListener("keydown", (e) => {
				if (e.key === "Escape") dismissToolbar();
			});
			root.append(el);
			pop = el;
			keepComment = () => {
				const field = el.querySelector("textarea");
				const text = field?.value.trim() ?? "";
				if (!field || (existing ? text === (existing.v.note ?? "") : !text)) return false;
				pick(existing ? existing.v.color : color, text);
				return true;
			};
			const pick = async (c, note) => {
				localStorage.setItem(LAST_COLOR, c);
				closeToolbar();
				if (existing) await saveExisting(existing.id, {
					color: c,
					note: note.trim()
				});
				else if (o.anchor) await saveNew(o.anchor, c, note);
			};
			const render = () => {
				const note = el.querySelector("textarea")?.value ?? existing?.v.note ?? "";
				el.innerHTML = "";
				const row = document.createElement("div");
				row.className = "row";
				for (const c of COLORS) {
					const b = document.createElement("button");
					b.type = "button";
					b.className = `swatch${existing?.v.color === c.id ? " on" : ""}`;
					b.style.background = c.swatch;
					b.title = c.label;
					b.setAttribute("aria-label", c.label);
					b.onclick = () => void pick(c.id, note);
					row.append(b);
				}
				const sep = document.createElement("span");
				sep.className = "sep";
				const comment = document.createElement("button");
				comment.type = "button";
				comment.className = `comment${noteOpen ? " on" : ""}`;
				comment.setAttribute("aria-expanded", String(noteOpen));
				comment.innerHTML = `${icon("comment", 18)}Comment`;
				comment.onclick = () => {
					noteOpen = !noteOpen;
					render();
				};
				const listen = document.createElement("button");
				listen.type = "button";
				listen.className = "comment";
				listen.title = "Listen from here";
				listen.innerHTML = `${icon("listen", 18)}Listen`;
				listen.onclick = () => {
					const r = o.range?.getClientRects()[0] ?? (existing ? painted.get(existing.id)?.getClientRects()[0] : void 0);
					const at = r ? {
						x: r.left + Math.min(4, r.width / 2),
						y: r.top + r.height / 2
					} : o.at;
					closeToolbar();
					window.getSelection()?.removeAllRanges();
					chrome.runtime.sendMessage({
						target: "speech-start",
						mode: "from-here",
						at
					}).catch(() => toast("Couldn’t start reading on this page."));
				};
				const more = document.createElement("button");
				more.type = "button";
				more.className = `btn${moreOpen ? " on" : ""}`;
				more.title = "More";
				more.setAttribute("aria-label", "More");
				more.innerHTML = icon("moreHoriz", 20);
				more.onclick = () => {
					moreOpen = !moreOpen;
					render();
				};
				row.append(sep, comment, listen, more);
				el.append(row);
				if (moreOpen) {
					const menu = document.createElement("div");
					menu.className = "more";
					menu.setAttribute("role", "menu");
					const item = (label, ic, fn, danger = false) => {
						const b = document.createElement("button");
						b.type = "button";
						b.setAttribute("role", "menuitem");
						if (danger) b.className = "danger";
						b.innerHTML = `${icon(ic, 18)}<span></span>`;
						b.querySelector("span").textContent = label;
						b.onclick = fn;
						menu.append(b);
					};
					item("Copy text + link", "link", () => {
						closeToolbar();
						copy(existing?.v.text ?? o.anchor?.text ?? "", existing?.v.note ?? "");
					});
					item("Summarise this page", "summarize", () => {
						closeToolbar();
						chrome.runtime.sendMessage({
							type: "open-panel",
							summarise: true
						}).then((r) => !r?.ok && toast("Click the Feeder button in Chrome’s toolbar to see the summary."), () => toast("Click the Feeder button in Chrome’s toolbar to see the summary."));
					});
					if (existing) item("Delete", "delete", () => {
						closeToolbar();
						remove(existing.id);
					}, true);
					el.append(menu);
				}
				if (noteOpen) {
					const box = document.createElement("div");
					box.className = "note";
					const field = document.createElement("textarea");
					field.placeholder = "Add a comment…";
					field.setAttribute("aria-label", "Comment");
					field.rows = 3;
					field.value = note;
					const actions = document.createElement("div");
					actions.className = "actions";
					if (!existing) {
						const colors = document.createElement("span");
						colors.className = "colors";
						colors.setAttribute("role", "radiogroup");
						colors.setAttribute("aria-label", "Colour");
						for (const c of COLORS) {
							const b = document.createElement("button");
							b.type = "button";
							b.setAttribute("role", "radio");
							b.setAttribute("aria-checked", String(color === c.id));
							b.className = `swatch small${color === c.id ? " on" : ""}`;
							b.style.background = c.swatch;
							b.title = c.label;
							b.setAttribute("aria-label", c.label);
							b.onclick = () => {
								color = c.id;
								colors.querySelectorAll(".swatch").forEach((s, i) => {
									s.classList.toggle("on", COLORS[i].id === color);
									s.setAttribute("aria-checked", String(COLORS[i].id === color));
								});
							};
							colors.append(b);
						}
						actions.append(colors);
					}
					const spacer = document.createElement("span");
					spacer.className = "spacer";
					const cancel = document.createElement("button");
					cancel.type = "button";
					cancel.className = "mf";
					cancel.textContent = "Cancel";
					cancel.onclick = () => {
						if (existing) {
							noteOpen = false;
							render();
						} else closeToolbar();
					};
					const ok = document.createElement("button");
					ok.type = "button";
					ok.className = "mf primary";
					ok.textContent = existing?.v.note ? "Save" : "Comment";
					const okEnabled = () => ok.disabled = !existing ? !field.value.trim() : field.value.trim() === (existing.v.note ?? "");
					okEnabled();
					field.oninput = okEnabled;
					ok.onclick = () => void pick(existing ? existing.v.color : color, field.value);
					field.onkeydown = (e) => {
						if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !ok.disabled) pick(existing ? existing.v.color : color, field.value);
					};
					actions.append(spacer, cancel, ok);
					box.append(field, actions);
					el.append(box);
				}
				place();
				(noteOpen ? el.querySelector("textarea") : existing ? el : null)?.focus();
			};
			const place = () => {
				const size = {
					width: el.offsetWidth,
					height: el.offsetHeight
				};
				const win = {
					width: window.innerWidth,
					height: window.innerHeight
				};
				const target = o.range ?? (existing ? painted.get(existing.id) : void 0);
				const box = target ? rangeBox(target) : null;
				const at = o.at ? popupPlace(o.at, size, win) : box ? besidePlace(box, size, win) : null;
				if (!at) {
					el.style.visibility = "hidden";
					return;
				}
				el.style.visibility = "";
				el.style.left = `${at.left}px`;
				el.style.top = `${at.top}px`;
			};
			render();
			if (o.range) follow = window.setInterval(place, 120);
		}
		let selTimer = 0;
		const editable = (n) => {
			return !!(n instanceof Element ? n : n?.parentElement)?.closest("input, textarea, select, [contenteditable=\"\"], [contenteditable=\"true\"]");
		};
		const onSelect = () => {
			window.clearTimeout(selTimer);
			selTimer = window.setTimeout(() => {
				const sel = document.getSelection();
				if (hidden || !sel || sel.isCollapsed || !sel.rangeCount) return;
				if (pop && (pop.querySelector("textarea") || pop.getAttribute("aria-label") === "Highlight")) return;
				const range = sel.getRangeAt(0);
				if (editable(range.commonAncestorContainer) || !document.body.contains(range.commonAncestorContainer)) return;
				const anchor = selectionAnchor(document);
				if (!anchor) return;
				openToolbar({
					anchor: {
						...anchor,
						page: pageKeyOf(location.href)
					},
					range: range.cloneRange()
				});
			}, 10);
		};
		document.addEventListener("mouseup", (e) => {
			if (e.composedPath().includes(host)) return;
			onSelect();
		});
		document.addEventListener("keyup", (e) => e.shiftKey && onSelect());
		document.addEventListener("selectionchange", () => {
			if (!pop || pop.getAttribute("aria-label") !== "New highlight" || pop.querySelector("textarea")) return;
			if (document.getSelection()?.isCollapsed !== false) closeToolbar();
		});
		document.addEventListener("pointerdown", (e) => {
			if (pop && !e.composedPath().includes(host) && (pop.getAttribute("aria-label") === "Highlight" || pop.querySelector("textarea"))) dismissToolbar();
		}, true);
		document.addEventListener("click", (e) => {
			if (hidden || e.composedPath().includes(host)) return;
			if (document.getSelection()?.isCollapsed === false) return;
			const target = e.target;
			if (target?.closest?.("a[href]")) return;
			const card = commentAt(target);
			if (card?.dataset.hl) {
				e.preventDefault();
				e.stopPropagation();
				openToolbar({
					id: card.dataset.hl,
					at: {
						x: e.clientX,
						y: e.clientY
					},
					commenting: true
				});
				return;
			}
			const id = sketchAt(target) ?? highlightAt(document, e.clientX, e.clientY, painted);
			if (id) openToolbar({
				id,
				at: {
					x: e.clientX,
					y: e.clientY
				}
			});
		}, true);
		chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
			if (msg?.type === "feeder-changed") {
				if (!pop?.querySelector("textarea")) load();
				return false;
			}
			if (msg?.type === "scroll-to") {
				const r = painted.get(msg.id);
				if (r) {
					scrollToRange(document, r);
					const card = document.querySelector(`.feeder-comment[data-hl="${CSS.escape(msg.id)}"]`);
					card?.classList.add("active");
					window.setTimeout(() => card?.classList.remove("active"), 1600);
				}
				reply({ ok: !!r });
				return false;
			}
			if (msg?.type === "page-text") {
				const main = readableRoot(document) ?? document.body;
				reply({
					url: pageKeyOf(location.href),
					title: document.title.trim() || location.hostname,
					text: main.innerText || main.textContent || "",
					html: document.documentElement.outerHTML
				});
				return false;
			}
			return false;
		});
	}
})();
