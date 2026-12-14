(function () {
  window.__routinejotInstallEvent = null
  window.addEventListener('beforeinstallprompt', function (event) {
    event.preventDefault()
    window.__routinejotInstallEvent = event
    window.dispatchEvent(new Event('routinejot-install-ready'))
  })
  window.addEventListener('appinstalled', function () {
    window.__routinejotInstallEvent = null
    window.dispatchEvent(new Event('routinejot-installed'))
  })
})()
