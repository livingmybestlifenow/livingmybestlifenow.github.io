(function () {
  var colors = {
    light: '#f4efe6',
    dark: '#1c1814',
    floral: '#f4ebe6',
    'floral-dark': '#1c1418',
    bold: '#e7e2d8',
    'bold-dark': '#10141a',
    dawn: '#f7ece8',
    'dawn-dark': '#24181c',
    haze: '#e7eef6',
    'haze-dark': '#141c28',
    glaze: '#e7f3ec',
    'glaze-dark': '#121e18',
    candle: '#f6f0e2',
    'candle-dark': '#221c12',
    pebble: '#ececee',
    'pebble-dark': '#18191c',
  }
  var theme = 'light'
  try {
    var stored = localStorage.getItem('routinejot-theme')
    if (stored && Object.prototype.hasOwnProperty.call(colors, stored)) theme = stored
  } catch (error) {
    theme = 'light'
  }
  document.documentElement.dataset.theme = theme
  var meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', colors[theme])
})()
