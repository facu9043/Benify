/* Maquetas BENi: muestra un paso por vez según el #ancla. Sin JS se ven todos los pasos en orden. */
(function () {
  var raiz = document.documentElement;
  raiz.classList.add("js");
  var pasos = Array.prototype.slice.call(document.querySelectorAll("[data-paso]"));
  if (!pasos.length) return;

  function mostrar(enfocar) {
    var id = location.hash.slice(1);
    var actual = pasos.filter(function (p) { return p.id === id; })[0] || pasos[0];
    pasos.forEach(function (p) { p.hidden = p !== actual; });
    var datos = actual.getAttribute("data-resumen");
    var resumen = document.querySelector("[data-resumen-destino]");
    if (resumen && datos !== null) resumen.innerHTML = datos;
    var progreso = actual.getAttribute("data-progreso");
    if (progreso !== null) {
      Array.prototype.forEach.call(document.querySelectorAll(".progreso span"), function (s, i) {
        s.className = i < Number(progreso) ? "hecho" : "";
      });
      var texto = document.querySelector("[data-progreso-texto]");
      if (texto) texto.textContent = actual.getAttribute("data-progreso-texto") || "";
    }
    if (enfocar) {
      var titulo = actual.querySelector("h1, h2");
      if (titulo) { titulo.setAttribute("tabindex", "-1"); titulo.focus({ preventScroll: true }); }
      window.scrollTo(0, 0);
    }
  }
  window.addEventListener("hashchange", function () { mostrar(true); });
  mostrar(false);
  window.addEventListener("load", function () { window.scrollTo(0, 0); });
})();
