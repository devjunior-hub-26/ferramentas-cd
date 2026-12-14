// Inventário dos coletores: abre com número de documento, conta coletor por
// coletor pelo número de série, pede justificativa do que não foi contado e
// imprime o documento final com as divergências.
import { api } from '../../assets/js/api.js';
import { mensagemErro } from '../../assets/js/auth.js';
import { $, $$, esc, toast, abrirModal, dataHora } from '../../assets/js/ui.js';
import { icone } from '../../assets/js/icones.js';
import { lerCodigo } from './leitor.js';

const SITUACAO = { em_uso: 'Em uso', disponivel: 'Disponível', manutencao: 'Em manutenção', baixado: 'Baixado' };
const RESULTADO = {
  ok: ['sucesso', 'Contado'],
  repetido: ['alerta', 'Já tinha sido contado'],
  fora: ['erro', 'Divergência: coletor baixado no cadastro'],
  nao_cadastrado: ['erro', 'Divergência: número não cadastrado'],
};
const OUTRO = '__outro__';
const normalizarSerie = (s) => String(s || '').toUpperCase().replace(/\s+/g, '');

let estado = { inventarios: [], aberto: null, justificativas: [] };
let lista = 'faltam';
let iniciado = false;
let carregando = null;
const fila = [];
let enviando = false;

/** Duração legível: "1h 05min", "12min" ou "40s". */
export function tempoEntre(ini, fim) {
  const s = Math.max(0, Math.round((new Date(fim || Date.now()) - new Date(ini)) / 1000));
  if (s < 60) return `${s}s`;
  const min = Math.floor(s / 60);
  const h = Math.floor(min / 60);
  return h ? `${h}h ${String(min % 60).padStart(2, '0')}min` : `${min}min`;
}

async function carregar() {
  if (carregando) return carregando;
  carregando = (async () => {
    try {
      estado = await api('patrimonioInventarios', {});
    } catch (e) {
      $('#inv-carregando').textContent = e.codigo === 'ACAO_INVALIDA'
        ? 'O servidor precisa ser atualizado: publique a Nova versão do Apps Script.'
        : `Não foi possível carregar: ${mensagemErro(e)}`;
      return;
    }
    $('#inv-carregando').hidden = true;
    render();
  })();
  try { await carregando; } finally { carregando = null; }
}

/** Chamada quando a aba Inventário aparece. */
export function abrirInventario() {
  if (!iniciado) {
    iniciado = true;
    $('#inv-camera').innerHTML = icone('barras');
    carregar();
    setInterval(() => { if (estado.aberto && !document.hidden) $('#inv-tempo').textContent = tempoEntre(estado.aberto.aberto_em); }, 1000);
    // Outra pessoa pode estar contando junto: atualiza de vez em quando
    setInterval(() => {
      if (estado.aberto && !document.hidden && !$('#aba-inventario').hidden && !enviando && !fila.length) carregar();
    }, 30000);
  } else if (!estado.aberto) {
    carregar();
  }
  setTimeout(focarLeitura, 100);
}

function focarLeitura() {
  if (estado.aberto && !$('#aba-inventario').hidden && !document.querySelector('dialog[open]')) $('#inv-serie').focus({ preventScroll: true });
}

// ---------------------------------------------------------------
// Tela
// ---------------------------------------------------------------
function render() {
  const inv = estado.aberto;
  $('#inv-sem').hidden = !!inv;
  $('#inv-aberto').hidden = !inv;
  if (inv) renderAberto();
  renderHistorico();
}

const esperados = () => estado.aberto.itens.filter((i) => i.esperado);
const contados = () => esperados().filter((i) => i.contado_em);
const faltam = () => esperados().filter((i) => !i.contado_em);
const fora = () => estado.aberto.itens.filter((i) => !i.esperado);

function renderAberto() {
  const inv = estado.aberto;
  $('#inv-numero').textContent = inv.numero;
  $('#inv-quem').textContent = `Aberto por ${inv.aberto_por} em ${dataHora(inv.aberto_em)}`;
  $('#inv-tempo').textContent = tempoEntre(inv.aberto_em);
  const nE = esperados().length;
  const nC = contados().length;
  const semJust = faltam().filter((i) => !i.justificativa).length;
  $('#inv-kpis').innerHTML = [
    ['Esperados', nE], ['Apurados', nC], ['Faltam', nE - nC], ['Sem justificativa', semJust], ['Fora da lista', fora().length],
  ].map(([r, v]) => `<div class="kpi"><div class="rotulo">${r}</div><div class="valor">${v}</div></div>`).join('');
  $('#inv-barra').style.width = `${nE ? Math.round((nC / nE) * 100) : 0}%`;
  $('#n-faltam').textContent = `(${nE - nC})`;
  $('#n-contados').textContent = `(${nC})`;
  $('#n-fora').textContent = `(${fora().length})`;
  $$('#inv-listas button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.lista === lista));
  renderLista();
}

function opcoesJustificativa(atual) {
  const lista = [...estado.justificativas];
  if (atual && !lista.includes(atual)) lista.push(atual);
  return `<option value="">Escolha o motivo…</option>${lista.map((j) => `<option ${j === atual ? 'selected' : ''}>${esc(j)}</option>`).join('')}<option value="${OUTRO}">Outro motivo…</option>`;
}

function renderLista() {
  let cab;
  let linhas;
  if (lista === 'faltam') {
    cab = '<tr><th>Nº de série</th><th>Equipamento</th><th>No cadastro</th><th>Justificativa (se não for encontrado)</th></tr>';
    const itens = faltam().sort((a, b) => a.serie.localeCompare(b.serie));
    linhas = itens.map((i) => `<tr><td><b>${esc(i.serie)}</b></td><td>${esc(i.equipamento || 'Coletor')}</td>
      <td>${esc(SITUACAO[i.situacao_sistema] || i.situacao_sistema)}${i.com_quem ? `<br><small class="suave">${esc(i.com_quem)}</small>` : ''}</td>
      <td><select class="entrada inv-just" data-serie="${esc(i.serie)}">${opcoesJustificativa(i.justificativa)}</select></td></tr>`);
    if (!itens.length) linhas = ['<tr><td colspan="4" class="vazio">Todos os coletores foram contados.</td></tr>'];
  } else if (lista === 'contados') {
    cab = '<tr><th>Nº de série</th><th>Equipamento</th><th>Contado em</th><th></th></tr>';
    const itens = contados().sort((a, b) => b.contado_em.localeCompare(a.contado_em));
    linhas = itens.map((i) => `<tr><td><b>${esc(i.serie)}</b>${i.situacao_sistema === 'manutencao' ? '<br><small class="suave">Consta em manutenção no cadastro</small>' : ''}</td>
      <td>${esc(i.equipamento || 'Coletor')}${i.com_quem ? `<br><small class="suave">${esc(i.com_quem)}</small>` : ''}</td>
      <td>${dataHora(i.contado_em)}<br><small class="suave">${esc(i.contado_por)}</small></td>
      <td><button class="btn pequeno secundario" data-desfazer="${esc(i.serie)}">Desfazer</button></td></tr>`);
    if (!itens.length) linhas = ['<tr><td colspan="4" class="vazio">Nenhum coletor contado ainda.</td></tr>'];
  } else {
    cab = '<tr><th>Nº de série</th><th>Divergência</th><th>Lido em</th><th></th></tr>';
    const itens = fora();
    linhas = itens.map((i) => `<tr><td><b>${esc(i.serie)}</b></td><td><span class="selo erro">${esc(RESULTADO[i.resultado]?.[1].replace('Divergência: ', '') || i.resultado)}</span></td>
      <td>${dataHora(i.contado_em)}<br><small class="suave">${esc(i.contado_por)}</small></td>
      <td><button class="btn pequeno secundario" data-desfazer="${esc(i.serie)}">Remover</button></td></tr>`);
    if (!itens.length) linhas = ['<tr><td colspan="4" class="vazio">Nenhum coletor fora da lista.</td></tr>'];
  }
  $('#inv-cab').innerHTML = cab;
  $('#tb-inv').innerHTML = linhas.join('');
}

function renderHistorico() {
  const anteriores = estado.inventarios.filter((i) => i.situacao !== 'aberto');
  $('#tb-inventarios').innerHTML = anteriores.length ? anteriores.map((i) => `<tr>
    <td><b>${esc(i.numero)}</b></td><td>${dataHora(i.aberto_em)}<br><small class="suave">${esc(i.aberto_por)}</small></td>
    <td>${i.concluido_em ? tempoEntre(i.aberto_em, i.concluido_em) : ''}</td>
    <td class="num">${i.contados} de ${i.esperados}</td><td class="num">${i.situacao === 'concluido' ? i.divergencias : '—'}</td>
    <td>${i.situacao === 'concluido' ? '<span class="selo sucesso">Concluído</span>' : '<span class="selo neutro">Cancelado</span>'}</td>
    <td>${i.situacao === 'concluido' ? `<button class="btn pequeno secundario" data-imprimir="${esc(i.id)}">Imprimir</button>` : ''}</td></tr>`).join('')
    : '<tr><td colspan="7" class="vazio">Nenhum inventário concluído ainda.</td></tr>';
}

$('#inv-listas').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-lista]');
  if (!b) return;
  lista = b.dataset.lista;
  renderAberto();
});

// ---------------------------------------------------------------
// Abrir, concluir e cancelar
// ---------------------------------------------------------------
$('#inv-abrir').addEventListener('click', async (ev) => {
  const botao = ev.currentTarget;
  if (!confirm('Abrir um inventário agora? O número do documento será gerado e a contagem começa.')) return;
  botao.disabled = true;
  try {
    estado = await api('patrimonioInventarioAbrir', {});
    lista = 'faltam';
    render();
    toast(`Inventário ${estado.aberto.numero} aberto.`, 'sucesso');
    focarLeitura();
  } catch (e) {
    toast(mensagemErro(e), 'erro', 6000);
    carregar();
  }
  botao.disabled = false;
});

$('#inv-concluir').addEventListener('click', async (ev) => {
  const botao = ev.currentTarget;
  await esperarFila();
  const sem = faltam().filter((i) => !i.justificativa);
  if (sem.length) {
    lista = 'faltam';
    renderAberto();
    toast(`Falta justificar ${sem.length} coletor(es) não contado(s).`, 'alerta', 6000);
    return;
  }
  const nF = faltam().length;
  if (!confirm(`Concluir o inventário ${estado.aberto.numero}?\n\nApurados: ${contados().length} de ${esperados().length}\nNão contados: ${nF}\nFora da lista: ${fora().length}\n\nDepois de concluído, não pode mais ser alterado.`)) return;
  botao.disabled = true;
  try {
    const doc = await api('patrimonioInventarioConcluir', { id: estado.aberto.id, obs: $('#inv-obs').value });
    toast('Inventário concluído.', 'sucesso');
    $('#inv-obs').value = '';
    await carregar();
    imprimirInventario(doc);
  } catch (e) { toast(mensagemErro(e), 'erro', 7000); await carregar(); }
  botao.disabled = false;
});

$('#inv-cancelar').addEventListener('click', async () => {
  const motivo = prompt(`Cancelar o inventário ${estado.aberto.numero}? A contagem feita é descartada.\n\nEscreva o motivo do cancelamento:`);
  if (motivo == null) return;
  if (motivo.trim().length < 3) return toast('Escreva o motivo do cancelamento.', 'alerta');
  try {
    await api('patrimonioInventarioCancelar', { id: estado.aberto.id, obs: motivo });
    toast('Inventário cancelado.', 'sucesso');
    await carregar();
  } catch (e) { toast(mensagemErro(e), 'erro', 6000); }
});

// ---------------------------------------------------------------
// Contagem (bipador, teclado ou câmera)
// ---------------------------------------------------------------
function retorno(tipo, html) {
  const box = $('#inv-retorno');
  box.innerHTML = `<div class="aviso ${tipo}">${html}</div>`;
}

function contar(texto) {
  const serie = normalizarSerie(texto);
  if (!serie || !estado.aberto) return;
  const ja = estado.aberto.itens.find((i) => i.serie === serie && i.contado_em);
  if (ja || fila.includes(serie)) {
    navigator.vibrate?.([60, 60, 60]);
    retorno('alerta', `<b>${esc(serie)}</b> já tinha sido contado.`);
    return;
  }
  fila.push(serie);
  retorno('info', `Contando <b>${esc(serie)}</b>…${fila.length > 1 ? ` (${fila.length} na fila)` : ''}`);
  enviarFila();
}

async function enviarFila() {
  if (enviando) return;
  enviando = true;
  while (fila.length) {
    const serie = fila[0];
    try {
      const r = await api('patrimonioInventarioContar', { id: estado.aberto.id, serie });
      const i = estado.aberto.itens.findIndex((x) => x.serie === r.item.serie);
      if (i >= 0) estado.aberto.itens[i] = r.item; else estado.aberto.itens.push(r.item);
      const [tipo, txt] = RESULTADO[r.resultado] || ['info', r.resultado];
      if (r.resultado === 'ok') navigator.vibrate?.(60); else navigator.vibrate?.([120, 80, 120]);
      retorno(tipo, `<b>${esc(serie)}</b> · ${esc(txt)}${r.item.equipamento ? ` · ${esc(r.item.equipamento)}` : ''}${fila.length > 1 ? ` <small>(${fila.length - 1} na fila)</small>` : ''}`);
      if (r.resultado === 'fora' || r.resultado === 'nao_cadastrado') toast(`${serie}: ${txt}`, 'erro', 5000);
    } catch (e) {
      retorno('erro', `<b>${esc(serie)}</b> não foi contado: ${esc(mensagemErro(e))}. Bipe de novo.`);
      navigator.vibrate?.([200, 100, 200]);
      if (e.codigo === 'DADOS_INVALIDOS') { fila.length = 0; enviando = false; carregar(); return; }
    }
    fila.shift();
    renderAberto();
  }
  enviando = false;
}

async function esperarFila() {
  while (enviando || fila.length) await new Promise((r) => setTimeout(r, 200));
}

// Bipador: escreve no campo e termina com Enter (alguns usam Tab)
$('#inv-serie').addEventListener('keydown', (ev) => {
  if (ev.key !== 'Enter' && ev.key !== 'Tab') return;
  ev.preventDefault();
  const v = $('#inv-serie').value;
  $('#inv-serie').value = '';
  contar(v);
});

// Câmera: lê um após o outro até a pessoa cancelar
$('#inv-camera').addEventListener('click', async () => {
  for (;;) {
    const t = await lerCodigo();
    if (!t) break;
    contar(t);
    await new Promise((r) => setTimeout(r, 700));
  }
  focarLeitura();
});

// Desfazer uma contagem ou remover leitura fora da lista
$('#tb-inv').addEventListener('click', async (ev) => {
  const serie = ev.target.closest('[data-desfazer]')?.dataset.desfazer;
  if (!serie) return;
  if (!confirm(`Desfazer a contagem do ${serie}?`)) return;
  await esperarFila();
  try {
    await api('patrimonioInventarioDesfazer', { id: estado.aberto.id, serie });
    toast(`Contagem do ${serie} desfeita.`, 'sucesso');
    await carregar();
  } catch (e) { toast(mensagemErro(e), 'erro', 6000); }
});

// Justificativa de quem não foi contado: grava ao escolher
$('#tb-inv').addEventListener('change', async (ev) => {
  const sel = ev.target.closest('.inv-just');
  if (!sel) return;
  const serie = sel.dataset.serie;
  const item = estado.aberto.itens.find((i) => i.serie === serie);
  let justificativa = sel.value;
  if (justificativa === OUTRO) {
    const d = await abrirModal($('#dlg-justificar'), () => { $('#jus-serie').innerHTML = `Coletor <b>${esc(serie)}</b>`; });
    if (!d) { sel.value = item.justificativa || ''; return; }
    justificativa = d.texto.trim();
  }
  sel.disabled = true;
  try {
    const r = await api('patrimonioInventarioJustificar', { id: estado.aberto.id, serie, justificativa });
    Object.assign(item, r);
    renderAberto();
  } catch (e) {
    toast(mensagemErro(e), 'erro', 6000);
    sel.value = item.justificativa || '';
    sel.disabled = false;
  }
});

// ---------------------------------------------------------------
// Documento impresso
// ---------------------------------------------------------------
$('#tb-inventarios').addEventListener('click', async (ev) => {
  const id = ev.target.closest('[data-imprimir]')?.dataset.imprimir;
  if (!id) return;
  try { imprimirInventario(await api('patrimonioInventario', { id })); } catch (e) { toast(mensagemErro(e), 'erro', 6000); }
});

function imprimirInventario(inv) {
  const esp = inv.itens.filter((i) => i.esperado);
  const apurados = esp.filter((i) => i.contado_em).sort((a, b) => a.serie.localeCompare(b.serie));
  const naoContados = esp.filter((i) => !i.contado_em).sort((a, b) => a.serie.localeCompare(b.serie));
  const foraLista = inv.itens.filter((i) => !i.esperado && i.resultado !== 'removido');
  const divergencias = [
    ...naoContados.map((i) => ({ ...i, tipo: 'Não contado' })),
    ...foraLista.map((i) => ({ ...i, tipo: i.resultado === 'fora' ? 'Encontrado, mas baixado no cadastro' : 'Encontrado, mas não cadastrado' })),
  ];
  const linhaInfo = (r, v) => `<tr><th>${r}</th><td>${v}</td></tr>`;
  $('#impressao').innerHTML = `
    <div class="d-cabecalho"><h1>Inventário de coletores</h1><div class="d-numero">Documento nº <b>${esc(inv.numero)}</b></div></div>
    <table class="d-info">
      ${linhaInfo('Aberto em', `${dataHora(inv.aberto_em)} por ${esc(inv.aberto_por)}`)}
      ${linhaInfo('Concluído em', `${dataHora(inv.concluido_em)} por ${esc(inv.concluido_por)}`)}
      ${linhaInfo('Duração', tempoEntre(inv.aberto_em, inv.concluido_em))}
      ${linhaInfo('Coletores esperados', esp.length)}
      ${linhaInfo('Coletores apurados', `${apurados.length} (${esp.length ? Math.round((apurados.length / esp.length) * 100) : 0}%)`)}
      ${linhaInfo('Não contados', naoContados.length)}
      ${linhaInfo('Encontrados fora da lista', foraLista.length)}
      ${linhaInfo('Divergências', divergencias.length ? `<b>${divergencias.length}</b>` : 'Nenhuma')}
    </table>
    <h2>Divergências</h2>
    ${divergencias.length ? `<table class="d-tabela"><thead><tr><th>Nº de série</th><th>Equipamento</th><th>No cadastro</th><th>Divergência</th><th>Justificativa</th></tr></thead><tbody>
      ${divergencias.map((i) => `<tr><td>${esc(i.serie)}</td><td>${esc(i.equipamento || '—')}</td>
        <td>${esc(SITUACAO[i.situacao_sistema] || (i.situacao_sistema ? i.situacao_sistema : 'Sem cadastro'))}${i.com_quem ? `<br>${esc(i.com_quem)}` : ''}</td>
        <td>${esc(i.tipo)}</td><td>${esc(i.justificativa || (i.esperado ? '' : '—'))}</td></tr>`).join('')}
    </tbody></table>` : '<p>Nenhuma divergência: todos os coletores esperados foram contados e nenhum coletor fora da lista foi encontrado.</p>'}
    <h2>Coletores apurados (${apurados.length})</h2>
    ${apurados.length ? `<table class="d-tabela"><thead><tr><th>Nº de série</th><th>Equipamento</th><th>Com quem (no cadastro)</th><th>Contado em</th><th>Por</th></tr></thead><tbody>
      ${apurados.map((i) => `<tr><td>${esc(i.serie)}</td><td>${esc(i.equipamento || '—')}</td><td>${esc(i.com_quem || SITUACAO[i.situacao_sistema] || '')}</td>
        <td>${dataHora(i.contado_em)}</td><td>${esc(i.contado_por)}</td></tr>`).join('')}
    </tbody></table>` : '<p>Nenhum coletor contado.</p>'}
    ${inv.obs ? `<h2>Observação</h2><p>${esc(inv.obs)}</p>` : ''}
    <div class="p-assinaturas">
      <div class="p-assinatura"><div class="p-linha">Responsável pelo inventário</div></div>
      <div class="p-assinatura"><div class="p-linha">Conferido por</div></div>
    </div>
    <div class="p-rodape">Documento ${esc(inv.numero)} · impresso em ${dataHora(new Date().toISOString())}</div>`;
  document.body.classList.add('imprimindo');
  window.print();
  setTimeout(() => document.body.classList.remove('imprimindo'), 500);
}
