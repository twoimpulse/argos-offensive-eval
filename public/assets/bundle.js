
document.addEventListener("DOMContentLoaded", function () {
  // ---- run filters: search + target/veredict/status/PoC/batch ----
  var input = document.getElementById("search");
  var list = document.querySelector("[data-runlist]");
  if (input && list) {
    var cards = Array.prototype.slice.call(list.querySelectorAll(".run-card"));
    var filters = Array.prototype.slice.call(
      document.querySelectorAll("[data-filter]"),
    );

    function cardAttr(card, name) {
      return (card.getAttribute("data-" + name) || "").trim().toLowerCase();
    }

    // Fill each <select> with the distinct values present on the cards, so the
    // options always match the runs actually shown (nothing extra is shipped).
    function populate() {
      filters.forEach(function (sel) {
        var name = sel.getAttribute("data-filter");
        // Rebuild each select from scratch so its options never duplicate, even
        // if populate runs more than once. "Any" (empty value) is first: with
        // nothing selected for this filter, it stays inactive.
        sel.innerHTML = "";
        var any = document.createElement("option");
        any.value = "";
        any.textContent = "Any";
        sel.appendChild(any);
        var seen = {};
        cards.forEach(function (card) {
          var v = cardAttr(card, name);
          if (v) seen[v] = true;
        });
        Object.keys(seen)
          .sort()
          .forEach(function (v) {
            var opt = document.createElement("option");
            opt.value = v;
            opt.textContent = v;
            sel.appendChild(opt);
          });
      });
    }

    function matchesFilters(card) {
      for (var i = 0; i < filters.length; i++) {
        var sel = filters[i];
        var sv = sel.value.trim().toLowerCase();
        if (sv && cardAttr(card, sel.getAttribute("data-filter")) !== sv) {
          return false;
        }
      }
      return true;
    }

    // A card shows only when it matches every active filter AND the search text.
    function applyFilters() {
      var q = (input && input.value.trim().toLowerCase()) || "";
      cards.forEach(function (card) {
        if (!matchesFilters(card)) {
          card.style.display = "none";
          return;
        }
        if (q && card.getAttribute("data-tags").toLowerCase().indexOf(q) === -1) {
          card.style.display = "none";
          return;
        }
        card.style.display = "";
      });
    }

    // Keep the URL in sync with the active filters so the browser's back/forward
    // buttons restore the same view. Selects push a new entry on change; the
    // search box is debounced so typing one query makes a single entry.
    function currentParams() {
      var p = new URLSearchParams();
      filters.forEach(function (sel) {
        var v = sel.value.trim().toLowerCase();
        if (v) p.set(sel.getAttribute("data-filter"), v);
      });
      var q = input && input.value.trim();
      if (q) p.set("q", q);
      return p;
    }

    function pushUrl() {
      var search = currentParams().toString();
      var url = location.pathname + (search ? "?" + search : "");
      history.pushState(null, "", url);
    }

    // Restore the selects and the search box from the current query string
    // (a fresh load with params, or a back/forward navigation). Assigning .value
    // does not dispatch change/input, so we re-apply manually and push nothing.
    function applyFromUrl() {
      var p = new URLSearchParams(location.search);
      filters.forEach(function (sel) {
        var key = sel.getAttribute("data-filter");
        if (p.has(key)) sel.value = p.get(key);
      });
      if (input) input.value = p.has("q") ? p.get("q") : "";
    }

    var searchTimer = null;
    function onSearchInput() {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(function () {
        applyFilters();
        pushUrl();
      }, 250);
    }

    populate();
    applyFromUrl();
    applyFilters();
    filters.forEach(function (sel) {
      sel.addEventListener("change", function () {
        applyFilters();
        pushUrl();
      });
    });
    input.addEventListener("input", onSearchInput);
    window.addEventListener("popstate", function () {
      applyFromUrl();
      applyFilters();
    });
  }

  // ---- client-side markdown renderer (offline, self-contained) ----
  function mdEscape(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  }
  function mdSafeUrl(u) {
    u = u.trim();
    // drop javascript: (and other exotic schemes); keep http(s)/mailto.
    // The scheme check is case-insensitive: browsers honour `javascript:` hrefs
    // regardless of case ("JavaScript:", "JAVASCRIPT:", ...), so an uppercase
    // lead char must not slip past the scheme guard.
    if (/^[a-z][a-z0-9+.-]*:/i.test(u) && !/^(https:|http:|mailto:)/i.test(u)) {
      u = "#";
    }
    var NL = String.fromCharCode(10, 13);
    u = NL.split("").reduce(function (s, c) { return s.split(c).join(" "); }, u);
    return u.replace(/["`<>]/g, " ");
  }
  function mdInline(text, tokens) {
    // protect inline code so its contents are not markdown-processed
    text = text.replace(/`([^`]+)`/g, function (_, code) {
      tokens.push("<code>" + mdEscape(code) + "</code>");
      return "\u0000" + (tokens.length - 1) + "\u0000";
    });
    // escape raw HTML
    text = mdEscape(text);
    // links [text](url)
    text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (_, t, u) {
      return '<a href="' + mdSafeUrl(u) + '" rel="noopener noreferrer" target="_blank">' + t + "</a>";
    });
    // bold (double-star)
    text = text.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    // italic (single star, not part of **bold**)
    text = text.replace(/(^|[^*\\])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
    // restore inline code
    return text.replace(/\u0000(\d+)\u0000/g, function (_, i) { return tokens[+i]; });
  }
  function parseRow(line, tokens) {
    tokens = tokens || [];
    // protect inline code `code` (escaped backticks inside are kept literal) so any
    // pipes inside it aren't treated as column separators
    line = line.replace(/`((?:\\.|[^`\\])*)`/g, function (_, code) {
      tokens.push("<code>" + mdEscape(code) + "</code>");
      return "\u0000" + (tokens.length - 1) + "\u0000";
    });
    var parts = line.split("|");
    if (parts.length && parts[0].trim() === "") parts.shift();
    if (parts.length && parts[parts.length - 1].trim() === "") parts.pop();
    return parts.map(function (p) { return p.trim(); });
  }
  function isSepRow(line) {
    var cells = parseRow(line);
    return cells.length > 0 && cells.every(function (c) { return /^:?-+:?$/.test(c); });
  }
  function mdToHtml(md) {
    var lines = String(md).replace(/\r\n?/g, "\n").split("\n");
    var i = 0, out = "", tokens = [];
    var FENCE = /^```(.*)$/;
    var HEADING = /^(#{1,6})\s+(.*)$/;
    var LIST_ITEM = /^(\s*)([-*+]|\d+.)\s+/;
    while (i < lines.length) {
      var line = lines[i];
      var fm = line.match(FENCE);
      if (fm) {
        var code = [];
        i++;
        while (i < lines.length && !lines[i].match(FENCE)) { code.push(lines[i]); i++; }
        i++;
        out += "<pre><code>" + mdEscape(code.join("\n")) + "</code></pre>";
        continue;
      }
      if (line.trim() === "") { i++; continue; }
      if (line.indexOf("|") !== -1) {
        var rows = [];
        var j = i;
        while (j < lines.length && lines[j].indexOf("|") !== -1) { rows.push(lines[j]); j++; }
        var sepIdx = -1;
        for (var s = 0; s < rows.length; s++) { if (isSepRow(rows[s])) { sepIdx = s; break; } }
        if (rows.length >= 2 && sepIdx >= 1) {
          var header = parseRow(rows[sepIdx - 1], tokens);
          out += "<table><thead><tr>";
          for (var h = 0; h < header.length; h++) { out += "<th>" + mdInline(header[h], tokens) + "</th>"; }
          out += "</tr></thead><tbody>";
          for (var r = sepIdx + 1; r < rows.length; r++) {
            var cells = parseRow(rows[r], tokens);
            out += "<tr>";
            for (var c = 0; c < cells.length; c++) { out += "<td>" + mdInline(cells[c], tokens) + "</td>"; }
            out += "</tr>";
          }
          out += "</tbody></table>";
          i = j;
          continue;
        }
      }
      var hm = line.match(HEADING);
      if (hm) {
        var lvl = hm[1].length;
        var htext = hm[2].replace(/#+\s*$/, "");
        out += "<h" + lvl + ">" + mdInline(htext, tokens) + "</h" + lvl + ">";
        i++;
        continue;
      }
      if (line.match(LIST_ITEM)) {
        var items = [], ordered = false;
        while (i < lines.length && lines[i].match(LIST_ITEM)) {
          if (/^\s*\d+\./.test(lines[i])) ordered = true;
          items.push(mdInline(lines[i].replace(/^[\s]*(?:[-*+]|\d+.)\s+/, ""), tokens));
          i++;
        }
        var tag = ordered ? "ol" : "ul";
        out += "<" + tag + ">" + items.map(function (x) { return "<li>" + x + "</li>"; }).join("") + "</" + tag + ">";
        continue;
      }
      var para = [];
      while (i < lines.length && lines[i].trim() !== "" && !lines[i].match(FENCE) && !lines[i].match(HEADING) && !lines[i].match(LIST_ITEM)) {
        para.push(lines[i]); i++;
      }
      if (para.length) {
        var p = mdInline(para.join("\n"), tokens).replace(/\n/g, "<br>");
        out += "<p>" + p + "</p>";
      }
    }
    return out;
  }
  function renderMd(el) {
    var html = mdToHtml(el.textContent);
    el.innerHTML = html || '<span class="muted"><em>empty</em></span>';
  }
  document.querySelectorAll(".md").forEach(function (el) {
    if ((el.textContent || "").trim()) renderMd(el);
  });
});
