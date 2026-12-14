(function () {
  var colors = {
    light: '#f4efe6',
    dark: '#1c1814',
    floral: '#f4ebe6',
    'floral-dark': '#1c1418',
    bold: '#e7e2d8',
    'bold-dark': '#10141a',
    soft: '#efeaf6',
    'soft-dark': '#16141e',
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
