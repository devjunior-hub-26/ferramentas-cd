// Etiquetas de palete (mesmo desenho da planilha "Etiquetas Adega"). O tamanho
// padrão é 96 × 96 mm e pode ser trocado na Configuração; o texto acompanha.
// Cada palete sai com os dados e o QR Code do código único; opcionalmente,
// uma segunda etiqueta só com o número grande do palete.
import { $, esc } from '../../assets/js/ui.js';

const dois = (n) => String(n).padStart(2, '0');

export const TAMANHO_PADRAO = { pal_etq_largura: 96, pal_etq_altura: 96 };

/** Aplica o tamanho da etiqueta na tela e na impressão (página do mesmo tamanho). */
export function aplicarTamanho(t = TAMANHO_PADRAO) {
  const l = Number(t.pal_etq_largura) || TAMANHO_PADRAO.pal_etq_largura;
  const a = Number(t.pal_etq_altura) || TAMANHO_PADRAO.pal_etq_altura;
  const raiz = document.documentElement.style;
  raiz.setProperty('--etq-l', `${l}mm`);
  raiz.setProperty('--etq-a', `${a}mm`);
  raiz.setProperty('--etq-k', String(Math.min(l, a) / 96));
  let estilo = document.getElementById('etq-pagina');
  if (!estilo) {
    estilo = document.createElement('style');
    estilo.id = 'etq-pagina';
    document.head.appendChild(estilo);
  }
  estilo.textContent = `@media print { @page { size: ${l}mm ${a}mm; margin: 1mm; } }`;
}
aplicarTamanho();
const dataCurta = (iso) => new Date(iso).toLocaleDateString('pt-BR');

function tamanhoCarregamentos(lista, estreito) {
  const t = lista.join(' / ').length;
  if (estreito) return t > 40 ? 'carg-mini' : t > 16 ? 'carg-menor' : '';
  return t > 60 ? 'carg-mini' : t > 28 ? 'carg-menor' : '';
}

/**
 * HTML das etiquetas de uma sequência.
 * opcoes: { numeroGrande, ref, so: [números dos paletes] (vazio = todos) }
 */
export function montarEtiquetas(seq, opcoes = {}) {
  const total = dois(seq.paletes);
  const carg = seq.carregamentos.join(' / ');
  const destinoLongo = seq.destino.length > 9 ? (seq.destino.length > 16 ? ' destino-mini' : ' destino-longo') : '';
  const data = dataCurta(seq.criado_em);
  let html = '';
  for (let i = 1; i <= seq.paletes; i++) {
    if (opcoes.so?.length && !opcoes.so.includes(i)) continue;
    const pal = `${dois(i)}/${total}`;
    const codigo = `${seq.numero}-${dois(i)}`;
    html += `
      <div class="etq">
        <div class="etq-cab">
          <div class="etq-cel etq-data"><span class="etq-rot">Data</span><span class="etq-val">${data}</span></div>
          <div class="etq-cel etq-palete"><span class="etq-rot">Palete</span><span class="etq-val">${pal}</span></div>
          <div class="etq-cel etq-destino inteira"><span class="etq-rot">Destino</span><span class="etq-val${destinoLongo}">${esc(seq.destino)}</span></div>
          ${seq.box ? `<div class="etq-cel etq-box"><span class="etq-rot">Box</span><span class="etq-val">${esc(seq.box)}</span></div>` : ''}
          <div class="etq-cel etq-carg${seq.box ? '' : ' inteira'}"><span class="etq-rot">Carregamento${seq.carregamentos.length > 1 ? 's' : ''}</span><span class="etq-val ${tamanhoCarregamentos(seq.carregamentos, !!seq.box)}">${esc(carg)}</span></div>
        </div>
        <div class="etq-qr" data-codigo="${esc(codigo)}"></div>
        <div class="etq-codigo">${esc(codigo)}</div>
      </div>`;
    if (opcoes.numeroGrande) {
      html += `
      <div class="etq etq-numero">
        ${opcoes.ref ? `<div class="etq-ref">${esc(seq.destino)}${seq.box ? ` • BOX ${esc(seq.box)}` : ''} • ${esc(carg)} • ${pal}</div>` : ''}
        <div class="etq-gigante ${i > 9 ? 'dig-2' : 'dig-1'}">${i}</div>
      </div>`;
    }
  }
  return html;
}

/** Desenha os QR Codes das etiquetas que estão dentro de `raiz`. */
export function desenharQRs(raiz) {
  if (typeof QRCode === 'undefined') {
    raiz.querySelectorAll('.etq-qr').forEach((el) => { el.textContent = 'QR Code indisponível (sem internet)'; });
    return false;
  }
  raiz.querySelectorAll('.etq-qr').forEach((el) => {
    el.innerHTML = '';
    new QRCode(el, { text: el.dataset.codigo, width: 256, height: 256, correctLevel: QRCode.CorrectLevel.M });
  });
  return true;
}

/** Imprime as etiquetas (só elas aparecem no papel). */
export function imprimirEtiquetas(seq, opcoes) {
  const folha = $('#impressao');
  folha.className = 'folha-etiquetas';
  folha.innerHTML = montarEtiquetas(seq, opcoes);
  if (!desenharQRs(folha)) return false;
  document.body.classList.add('imprimindo');
  window.addEventListener('afterprint', () => document.body.classList.remove('imprimindo'), { once: true });
  setTimeout(() => window.print(), 300);
  return true;
}
