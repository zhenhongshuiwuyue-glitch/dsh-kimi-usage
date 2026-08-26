window.__ModuleLoader__.load({
  id: "dsh-kimi-usage",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    var React = require("react");

    var inject = ["slots"];

    var STYLE_ID = "dsh-kimi-usage-style";
    var cssText =
      ".dku-readout { display: inline-flex; align-items: center; gap: 10px; font-size: 11px; line-height: 1.5; " +
      "color: var(--dsw-alias-label-secondary); white-space: nowrap; user-select: none; cursor: default; } " +
      ".dku-readout--clickable { cursor: pointer; } " +
      ".dku-readout__item { display: inline-flex; align-items: center; gap: 4px; } " +
      ".dku-readout__dot { width: 6px; height: 6px; border-radius: 50%; margin-right: 2px; flex: none; " +
      "background: var(--dsw-alias-state-success-primary); } " +
      ".dku-readout__dot--off { background: var(--dsw-alias-state-error-primary); } " +
      ".dku-readout--error { color: var(--dsw-alias-state-error-primary); } " +
      ".dku-readout__pct { font-weight: 600; font-variant-numeric: tabular-nums; } " +
      ".dku-pct-ok { color: var(--dsw-alias-state-success-primary); } " +
      ".dku-pct-warn { color: #d97706; } " +
      ".dku-pct-crit { color: var(--dsw-alias-state-error-primary); } " +
      ".dku-readout__ago { color: var(--dsw-alias-label-secondary); } " +
      ".dku-readout__brand { font-weight: 600; }";

    function ensureStyle() {
      if (document.getElementById(STYLE_ID) !== null) return;
      var style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = cssText;
      document.head.appendChild(style);
    }

    function countdownStr(resetsAt) {
      if (!resetsAt) return null;
      var t = Date.parse(resetsAt);
      if (t !== t) return null;
      var diffMs = t - Date.now();
      if (diffMs <= 0) return null;
      var hours = Math.floor(diffMs / 3600000);
      var minutes = Math.floor((diffMs % 3600000) / 60000);
      if (hours >= 24) return Math.floor(hours / 24) + "d" + (hours % 24) + "h";
      if (hours > 0) return hours + "h" + minutes + "m";
      return minutes + "m";
    }

    function agoStr(queriedAt) {
      if (!queriedAt) return null;
      var diff = Math.floor((Date.now() - queriedAt) / 1000);
      if (diff < 60) return "刚刚";
      if (diff < 3600) return Math.floor(diff / 60) + "分钟前";
      if (diff < 86400) return Math.floor(diff / 3600) + "小时前";
      return Math.floor(diff / 86400) + "天前";
    }

    function pctClass(u) {
      var v = Number(u);
      if (v !== v) return "dku-pct-ok";
      if (v >= 90) return "dku-pct-crit";
      if (v >= 70) return "dku-pct-warn";
      return "dku-pct-ok";
    }

    function fmtPct(u) {
      var v = Number(u);
      return v === v ? Math.round(v) + "%" : "—";
    }

    function fmtInt(n) {
      var v = Number(n);
      return v === v ? String(Math.round(v)) : "—";
    }

    function fmtTime(iso) {
      try {
        var d = new Date(iso);
        return d.getTime() !== d.getTime() ? String(iso) : d.toLocaleString();
      } catch {
        return String(iso);
      }
    }

    var MEMBERSHIP_NAMES = {
      LEVEL_FREE: "免费版",
      LEVEL_BASIC: "基础版",
      LEVEL_INTERMEDIATE: "中级版 Allegro",
      LEVEL_ADVANCED: "高级版 Moderato",
      LEVEL_PREMIUM: "旗舰版",
    };

    function membershipName(level) {
      if (typeof level !== "string") return null;
      if (MEMBERSHIP_NAMES[level]) return MEMBERSHIP_NAMES[level];
      return level.indexOf("LEVEL_") === 0 ? level.slice(6) : level;
    }

    function tierDetail(tier) {
      if (!tier) return "—";
      if (tier.used !== null && tier.used !== undefined && tier.limit !== null && tier.limit !== undefined) {
        return "已用 " + fmtInt(tier.used) + "/" + fmtInt(tier.limit) + "（剩 " + fmtInt(tier.remaining) + "）";
      }
      return "已用 " + fmtPct(tier.utilization);
    }

    function KimiReadout(props) {
      var res = props.res;
      var onRefresh = props.onRefresh;
      var fh = res.fiveHour;
      var wk = res.weekly;

      if (!fh && !wk) {
        return React.createElement(
          "span",
          {
            className: "dku-readout dku-readout--error dku-readout--clickable",
            title: (res.error || "用量不可用") + "\n点击重试",
            onClick: onRefresh,
          },
          React.createElement("span", { className: "dku-readout__dot dku-readout__dot--off" }),
          "Kimi 用量不可用",
        );
      }

      var tip = ["Kimi For Coding 套餐用量（点击强制刷新）"];
      if (fh) tip.push("5小时窗口：" + tierDetail(fh) + (fh.resetsAt ? "，重置 " + fmtTime(fh.resetsAt) : ""));
      if (wk) tip.push("每周配额：" + tierDetail(wk) + (wk.resetsAt ? "，重置 " + fmtTime(wk.resetsAt) : ""));
      var mem = membershipName(res.membership);
      if (mem) tip.push("会员等级 " + mem);
      if (res.parallelLimit) tip.push("并发上限 " + res.parallelLimit);
      if (res.stale && res.error) tip.push("（本次刷新失败，显示缓存：" + res.error + "）");

      var items = [];
      items.push(
        React.createElement(
          "span",
          { key: "brand", className: "dku-readout__item dku-readout__brand" },
          React.createElement("span", { className: "dku-readout__dot" + (res.stale ? " dku-readout__dot--off" : "") }),
          "Kimi",
        ),
      );
      if (fh) {
        var fhCd = countdownStr(fh.resetsAt);
        items.push(
          React.createElement(
            "span",
            { key: "fh", className: "dku-readout__item" },
            "5小时 ",
            React.createElement("span", { className: "dku-readout__pct " + pctClass(fh.utilization) }, fmtPct(fh.utilization)),
            fhCd ? " " + fhCd : "",
          ),
        );
      }
      if (wk) {
        var wkCd = countdownStr(wk.resetsAt);
        items.push(
          React.createElement(
            "span",
            { key: "wk", className: "dku-readout__item" },
            "7天 ",
            React.createElement("span", { className: "dku-readout__pct " + pctClass(wk.utilization) }, fmtPct(wk.utilization)),
            wkCd ? " " + wkCd : "",
          ),
        );
      }
      if (mem) {
        items.push(React.createElement("span", { key: "mem", className: "dku-readout__item" }, mem));
      }
      var ago = agoStr(res.queriedAt);
      if (ago) items.push(React.createElement("span", { key: "ago", className: "dku-readout__item dku-readout__ago" }, ago));

      return React.createElement(
        "span",
        { className: "dku-readout dku-readout--clickable", title: tip.join("\n"), onClick: onRefresh },
        items,
      );
    }

    function StatusBar() {
      var viewState = React.useState({ phase: "loading" });
      var view = viewState[0];
      var setView = viewState[1];

      function load(force) {
        return fetch("/dsh-kimi-usage/status" + (force ? "?refresh=1" : ""))
          .then(function (r) {
            return r.json();
          })
          .then(function (res) {
            if (res && (res.ok || res.error)) setView({ phase: "ok", res: res });
            else setView({ phase: "error" });
          })
          .catch(function () {
            setView({ phase: "error" });
          });
      }

      React.useEffect(function () {
        var alive = true;
        function guarded(force) {
          load(force).then(function () {
            if (!alive) return;
          });
        }
        guarded(false);
        // 3 秒轮询：host 端 60 秒缓存，真正的接口查询每分钟最多一次；
        // 轮询主要让倒计时与"N分钟前"保持新鲜。
        var timer = setInterval(function () {
          guarded(false);
        }, 3000);
        return function () {
          alive = false;
          clearInterval(timer);
        };
      }, []);

      if (view.phase !== "ok") return null;
      var res = view.res;
      if (!res.ok && !res.error) return null;
      return React.createElement(KimiReadout, {
        res: res,
        onRefresh: function () {
          load(true);
        },
      });
    }

    function apply(ctx) {
      ensureStyle();
      ctx.slots.inject("conversation.composer.dock", function () {
        return ctx.slots.register(
          { name: "conversation.composer.dock", id: "dsh-kimi-usage", order: 20, label: "Kimi 用量" },
          function () {
            return React.createElement(StatusBar);
          },
        );
      });
    }

    exports.apply = apply;
    exports.inject = inject;
    return module.exports;
  },
});
