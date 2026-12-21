/* Animated blog charts: bars grow, numbers count up, the headline figure pops.
   Plays once when the chart scrolls into view; click or tap to replay.
   Markup: <figure data-chart-motion> with .cm-bar, .cm-label and [data-to] elements. */
(function () {
  var charts = document.querySelectorAll('[data-chart-motion]');
  if (!charts.length) return;
  var still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (still) return; // static chart already shows the final values

  function countUp(el) {
    var to = +el.dataset.to, d = +(el.dataset.d || 0), T = +(el.dataset.t || 1200), W = +(el.dataset.w || 0);
    var p = el.dataset.p || '', s = el.dataset.s || '', fin = el.textContent;
    var t0 = performance.now() + W;
    el.textContent = p + (0).toFixed(d) + s;
    function step(now) {
      var k = Math.min(1, Math.max(0, (now - t0) / T)), e = 1 - Math.pow(1 - k, 3);
      el.textContent = k < 1 ? p + (to * e).toFixed(d) + s : fin;
      if (k < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  function play(fig) {
    fig.classList.remove('cm-wait', 'cm-play');
    void fig.getBoundingClientRect();
    fig.classList.add('cm-play');
    fig.querySelectorAll('[data-to]').forEach(countUp);
  }

  charts.forEach(function (fig) {
    fig.classList.add('cm-wait');
    fig.style.cursor = 'pointer';
    fig.addEventListener('click', function () { play(fig); });
  });

  if (!('IntersectionObserver' in window)) { charts.forEach(play); return; }
  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (en) {
      if (en.isIntersecting) { play(en.target); io.unobserve(en.target); }
    });
  }, { threshold: 0.5 });
  charts.forEach(function (fig) { io.observe(fig); });
})();
