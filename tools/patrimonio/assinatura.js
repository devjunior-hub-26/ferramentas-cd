// Quadro de assinatura. Aceita S Pen (com pressão), dedo e mouse.
// Depois que a caneta toca a tela, toques de dedo e da palma são ignorados,
// para a mão apoiada não riscar.

export function quadroDeAssinatura(canvas, aoMudar) {
  const ctx = canvas.getContext('2d');
  let tracos = [];   // [{ pontos: [{x, y, w}] }]
  let atual = null;
  let usouCaneta = false;
  let escala = 1;

  function ajustarTamanho() {
    const r = canvas.getBoundingClientRect();
    escala = window.devicePixelRatio || 1;
    canvas.width = Math.round(r.width * escala);
    canvas.height = Math.round(r.height * escala);
    redesenhar();
  }

  const espessura = (ev) => {
    // Sem sensor de pressão (mouse, dedo), a espessura é fixa
    const p = ev.pointerType === 'pen' && ev.pressure > 0 ? ev.pressure : 0.5;
    return 1.2 + p * 3.4;
  };

  function segmento(a, b) {
    ctx.lineWidth = ((a.w + b.w) / 2) * escala;
    ctx.beginPath();
    ctx.moveTo(a.x * escala, a.y * escala);
    ctx.lineTo(b.x * escala, b.y * escala);
    ctx.stroke();
  }

  function redesenhar() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#0B1F4D';
    ctx.fillStyle = '#0B1F4D';
    tracos.forEach((t) => {
      if (t.pontos.length === 1) {
        const p = t.pontos[0];
        ctx.beginPath();
        ctx.arc(p.x * escala, p.y * escala, (p.w / 2) * escala, 0, Math.PI * 2);
        ctx.fill();
      }
      for (let i = 1; i < t.pontos.length; i++) segmento(t.pontos[i - 1], t.pontos[i]);
    });
  }

  const ponto = (ev) => {
    const r = canvas.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top, w: espessura(ev) };
  };
  const ignorar = (ev) => ev.pointerType === 'touch' && usouCaneta;

  canvas.addEventListener('pointerdown', (ev) => {
    if (ev.pointerType === 'pen') usouCaneta = true;
    if (ignorar(ev) || ev.button > 0) return;
    ev.preventDefault();
    try { canvas.setPointerCapture(ev.pointerId); } catch { /* ponteiro já solto */ }
    atual = { id: ev.pointerId, pontos: [ponto(ev)] };
    tracos.push(atual);
    redesenhar();
  });
  canvas.addEventListener('pointermove', (ev) => {
    if (!atual || ev.pointerId !== atual.id) return;
    ev.preventDefault();
    // Pontos intermediários deixam o traço da caneta mais liso
    const lista = ev.getCoalescedEvents ? ev.getCoalescedEvents() : [ev];
    (lista.length ? lista : [ev]).forEach((e) => {
      const p = ponto(e);
      const ant = atual.pontos[atual.pontos.length - 1];
      atual.pontos.push(p);
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#0B1F4D';
      segmento(ant, p);
    });
  });
  const soltar = (ev) => {
    if (!atual || ev.pointerId !== atual.id) return;
    atual = null;
    aoMudar?.();
  };
  canvas.addEventListener('pointerup', soltar);
  canvas.addEventListener('pointercancel', soltar);
  window.addEventListener('resize', () => { if (canvas.isConnected && canvas.offsetParent) ajustarTamanho(); });

  return {
    ajustarTamanho,
    limpar() { tracos = []; atual = null; usouCaneta = false; redesenhar(); aoMudar?.(); },
    // Assinatura de verdade tem algum comprimento; um toque solto não conta
    vazio() {
      let comprimento = 0;
      tracos.forEach((t) => { for (let i = 1; i < t.pontos.length; i++) comprimento += Math.hypot(t.pontos[i].x - t.pontos[i - 1].x, t.pontos[i].y - t.pontos[i - 1].y); });
      return comprimento < 40;
    },
    usouCaneta: () => usouCaneta,
    /** Imagem recortada e reduzida, pequena o bastante para guardar na planilha. */
    imagem() {
      const todos = tracos.flatMap((t) => t.pontos);
      const folga = 8;
      const x0 = Math.min(...todos.map((p) => p.x)) - folga;
      const y0 = Math.min(...todos.map((p) => p.y)) - folga;
      const x1 = Math.max(...todos.map((p) => p.x)) + folga;
      const y1 = Math.max(...todos.map((p) => p.y)) + folga;
      for (const largura of [640, 480, 360]) {
        const f = Math.min(largura / (x1 - x0), 220 / (y1 - y0), 2);
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round((x1 - x0) * f));
        c.height = Math.max(1, Math.round((y1 - y0) * f));
        const g = c.getContext('2d');
        g.lineCap = 'round';
        g.lineJoin = 'round';
        g.strokeStyle = '#0B1F4D';
        g.fillStyle = '#0B1F4D';
        tracos.forEach((t) => {
          if (t.pontos.length === 1) {
            const p = t.pontos[0];
            g.beginPath();
            g.arc((p.x - x0) * f, (p.y - y0) * f, (p.w / 2) * f, 0, Math.PI * 2);
            g.fill();
          }
          for (let i = 1; i < t.pontos.length; i++) {
            const a = t.pontos[i - 1];
            const b = t.pontos[i];
            g.lineWidth = Math.max(1, ((a.w + b.w) / 2) * f);
            g.beginPath();
            g.moveTo((a.x - x0) * f, (a.y - y0) * f);
            g.lineTo((b.x - x0) * f, (b.y - y0) * f);
            g.stroke();
          }
        });
        const url = c.toDataURL('image/png');
        if (url.length <= 44000) return url;
      }
      return null;
    },
  };
}
