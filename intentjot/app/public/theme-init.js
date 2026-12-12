(function () {
  var theme = 'dark'
  try {
    if (localStorage.getItem('intentjot-theme') === 'light') theme = 'light'
  } catch (error) {
    theme = 'dark'
  }
  document.documentElement.dataset.theme = theme
  var meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', theme === 'light' ? '#f6f0e6' : '#1c1712')
})()
