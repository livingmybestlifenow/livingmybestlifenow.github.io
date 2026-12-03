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
  var meta = document.querySelector('meta[name="theme-color"]');
  if (vars && typeof vars === "object") {
    Object.keys(vars).forEach(function (key) {
      if (key.charAt(0) === "-" && typeof vars[key] === "string") root.style.setProperty(key, vars[key]);
    });
    if (vars["--amber-gradient"] && vars["--amber-gradient"] !== "none") root.dataset.gradient = "1";
    if (meta && vars["--canvas"]) meta.setAttribute("content", vars["--canvas"]);
    return;
  }
  if (meta) meta.setAttribute("content", theme === "light" ? "#f3efe4" : "#12140f");
})();
