(function () {
  var root = document.getElementById('root');
  if (!root) return;
  root.innerHTML =
    '<div style="min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#080808;color:#f5f5f5;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;text-align:center;">' +
      '<div style="max-width:480px;line-height:1.6;">' +
        '<h1 style="margin:0 0 12px;font-size:1.5rem;letter-spacing:0.04em;">Browser Not Supported</h1>' +
        '<p style="margin:0 0 12px;color:#bdbdbd;">Your browser does not support modern JavaScript modules required to run Cineverse.</p>' +
        '<p style="margin:0;color:#9a9a9a;font-size:0.95rem;">Please update or switch to a supported browser: Chrome 100+, Microsoft Edge, Firefox 100+, Safari / iOS Safari 15.4+, Samsung Internet, or Opera.</p>' +
      '</div>' +
    '</div>';
})();
