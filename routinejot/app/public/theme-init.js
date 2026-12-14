(function () {
  var theme = 'light'
  try {
    if (localStorage.getItem('routinejot-theme') === 'dark') theme = 'dark'
  } catch (error) {
    theme = 'light'
  }
  document.documentElement.dataset.theme = theme
  var meta = document.querySelector('meta[name="theme-color"]')
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#1c1814' : '#f4efe6')
})()
