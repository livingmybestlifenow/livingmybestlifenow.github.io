(function () {
  var theme = "dark";
  try {
    if (localStorage.getItem("routebook-theme") === "light") theme = "light";
  } catch (error) {
    theme = "dark";
  }
  var root = document.documentElement;
  root.dataset.theme = theme;
  var vars = null;
  try {
    vars = JSON.parse(localStorage.getItem("routebook-theme-vars") || "");
  } catch (error) {
    vars = null;
  }
  function channel(c) {
    c /= 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }
  function lum(hex) {
    var h = String(hex || "");
    if (h.charAt(0) !== "#") return null;
    h = h.slice(1);
    if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
    if (h.length < 6) return null;
    var r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
    if (r !== r || g !== g || b !== b) return null;
    return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  }
  var skip = false;
  if (vars && typeof vars === "object") {
    if (typeof vars.mode === "string") skip = vars.mode !== theme;
    else {
      var light = lum(vars["--canvas"]);
      if (light != null && ((theme === "light" && light < 0.25) || (theme === "dark" && light > 0.55))) skip = true;
    }
  } else vars = null;
  var meta = document.querySelector('meta[name="theme-color"]');
  var canvas = theme === "light" ? "#f3efe4" : "#12140f";
  if (!skip && vars) {
    Object.keys(vars).forEach(function (key) {
      if (key.charAt(0) === "-" && typeof vars[key] === "string") root.style.setProperty(key, vars[key]);
    });
    if (vars["--amber-gradient"] && vars["--amber-gradient"] !== "none") root.dataset.gradient = "1";
    if (vars["--canvas"]) canvas = vars["--canvas"];
  }
  root.dataset.prepaint = theme;
  if (meta) meta.setAttribute("content", canvas);
})();
