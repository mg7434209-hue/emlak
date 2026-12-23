/* İlk boyamadan ÖNCE çalışan tek betik (server.js sendHtml <head>'e ekler; repodaki HTML'e yazılmaz):
   koyu tema seçen ziyaretçide beyaz parlama ve İlan Ver'de "stüdyo görünüp kapıya dönme" kaymasını önler. Küçük kalsın. */
(function () {
  var d = document.documentElement, t = null, s = null;
  try { t = localStorage.getItem("emlakai.theme"); s = localStorage.getItem("emlakai.session") || localStorage.getItem("emlakai.adminToken"); } catch (e) { s = "?"; }
  d.setAttribute("data-theme", t || (window.matchMedia && matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  if (!s) d.setAttribute("data-uye", "yok");
})();
