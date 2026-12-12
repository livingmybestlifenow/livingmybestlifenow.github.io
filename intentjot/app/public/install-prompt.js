(function () {
  window.__intentjotInstallEvent = null
  window.addEventListener('beforeinstallprompt', function (event) {
    event.preventDefault()
    window.__intentjotInstallEvent = event
    window.dispatchEvent(new Event('intentjot-install-ready'))
  })
  window.addEventListener('appinstalled', function () {
    window.__intentjotInstallEvent = null
    window.dispatchEvent(new Event('intentjot-installed'))
  })
})()
