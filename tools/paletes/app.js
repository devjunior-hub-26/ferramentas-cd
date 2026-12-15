// Paletes: etiquetas numeradas a partir da 967, captura pela transpaleteira
// e pontos dos operadores que carregam os caminhões.
//
// Uma sequência (PAL-AAAA-00001) junta carregamentos e gera uma etiqueta por
// palete, cada uma com um código único no QR Code. O servidor garante que
// cada etiqueta seja capturada uma vez só e que o operador termine a
// sequência que começou antes de pegar outra.
import { exigirLogin, PERFIS, mensagemErro } from '../../assets/js/auth.js';
import { api } from '../../assets/js/api.js';
import { $, $$, esc, toast, iniciarAbas, dataHora, numero, hojeISO, inicioDoDia, inicioDoDiaSeguinte } from '../../assets/js/ui.js';
import { icone } from '../../assets/js/icones.js';
import { MENU, itemLiberado } from '../../assets/js/tools.js';
import { montarEtiquetas, desenharQRs, imprimirEtiquetas, aplicarTamanho, TAMANHO_PADRAO } from './etiquetas.js';

const perfil = await exigirLogin(['admin', 'lider', 'carregador']);

$('#btn-voltar').innerHTML = icone('voltar');
$('#cap-camera').innerHTML = icone('qr');
$('#t-usuario').textContent = `${perfil.nome} · ${PERFIS[perfil.perfil]}`;

// Só as abas que a conta pode usar (mesma regra do menu)
const itens = MENU.flatMap((g) => g.itens).filter((i) => i.link === 'tools/paletes/');
$$('#abas button[data-aba]').forEach((b) => {
  const item = itens.find((i) => i.aba === b.dataset.aba);
  b.hidden = !item || !itemLiberado(item, perfil);
});

const dois = (n) => String(n).padStart(2, '0');
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();
const somarDias = (iso, n) => { const [a, m, d] = iso.split('-').map(Number); return hojeISO(new Date(a, m - 1, d + n)); };
const dataBR = (iso) => (iso ? iso.split('-').reverse().join('/') : '');
const reais = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const vazio = (n, msg) => `<tr><td colspan="${n}" class="vazio">${msg}</td></tr>`;
const SITUACAO = {
  aberta: '<span class="selo alerta">Em andamento</span>',
  concluida: '<span class="selo sucesso">Concluída</span>',
  cancelada: '<span class="selo neutro">Cancelada</span>',
};

function erroServidor(e) {
  return e.codigo === 'ACAO_INVALIDA' ? 'O servidor precisa ser atualizado: publique a Nova versão do Apps Script.' : mensagemErro(e);
}

// Opções de impressão lembradas neste aparelho
const CH_OPCOES = 'cd-paletes-opcoes';
function opcoesImpressao() {
  return { numeroGrande: $('#e-grande').checked, ref: $('#e-ref').checked };
}
try {
  const o = JSON.parse(localStorage.getItem(CH_OPCOES) || 'null');
  if (o) { $('#e-grande').checked = !!o.numeroGrande; $('#e-ref').checked = !!o.ref; }
} catch { /* sem armazenamento */ }
['#e-grande', '#e-ref'].forEach((s) => $(s).addEventListener('change', () => {
  try { localStorage.setItem(CH_OPCOES, JSON.stringify(opcoesImpressao())); } catch { /* sem armazenamento */ }
}));

// Tamanho da etiqueta: vem do servidor (Configuração). Fica guardado no aparelho
// para imprimir no tamanho certo mesmo se o servidor demorar.
const CH_TAMANHO = 'cd-paletes-tamanho';
let tamanho = TAMANHO_PADRAO;
try { tamanho = { ...TAMANHO_PADRAO, ...JSON.parse(localStorage.getItem(CH_TAMANHO) || 'null') }; } catch { /* sem armazenamento */ }
aplicarTamanho(tamanho);
function guardarTamanho(t) {
  tamanho = { pal_etq_largura: Number(t.pal_etq_largura), pal_etq_altura: Number(t.pal_etq_altura) };
  aplicarTamanho(tamanho);
  try { localStorage.setItem(CH_TAMANHO, JSON.stringify(tamanho)); } catch { /* sem armazenamento */ }
}
const podeImprimir = ['etiquetas', 'sequencias', 'config'].some((a) => !$(`#abas button[data-aba="${a}"]`).hidden);
if (podeImprimir) {
  api('palEtiqueta').then((t) => { guardarTamanho(t); preencherTamanho(); })
    .catch(() => { /* servidor antigo ou sem rede: usa o tamanho guardado */ });
}

function imprimir(seq, so) {
  if (!imprimirEtiquetas(seq, { ...opcoesImpressao(), so })) toast('O gerador de QR Code não carregou. Verifique a internet e abra a tela de novo.', 'erro', 6000);
}

// ---------------------------------------------------------------
// CAPTURAR
// ---------------------------------------------------------------
const fila = [];
let enviando = false;
let estado = null;
let leitor = null;
let ultimoLido = { texto: '', tempo: 0 };
const enviandoAgora = new Set(); // códigos lidos que o servidor ainda está conferindo
const CH_CAMERA = 'cd-paletes-camera';

// Bipe + vibração na hora da leitura (igual à expedição)
let audioCtx = null;
function som(tipo) {
  try {
    audioCtx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const notas = { ok: [[1046, 0.12]], alerta: [[660, 0.15], [660, 0.15]], erro: [[220, 0.2], [170, 0.3]] }[tipo];
    let t = audioCtx.currentTime;
    for (const [freq, dur] of notas) {
      const osc = audioCtx.createOscillator();
      const ganho = audioCtx.createGain();
      osc.type = tipo === 'erro' ? 'square' : 'sine';
      osc.frequency.value = freq;
      ganho.gain.setValueAtTime(0.3, t);
      ganho.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(ganho).connect(audioCtx.destination);
      osc.start(t);
      osc.stop(t + dur);
      t += dur + 0.05;
    }
  } catch { /* sem áudio */ }
  navigator.vibrate?.({ ok: [90], alerta: [150, 80, 150], erro: [300, 100, 300] }[tipo]);
}
document.addEventListener('pointerdown', () => {
  try { audioCtx ??= new (window.AudioContext || window.webkitAudioContext)(); audioCtx.resume(); } catch { /* ignora */ }
}, { once: true });

function retorno(tipo, msg) {
  $('#cap-retorno').innerHTML = `<div class="aviso ${tipo}">${esc(msg)}</div>`;
}

function renderCaptura() {
  if (!estado) return;
  const s = estado.atual;
  $('#cap-atual').hidden = !s;
  $('#cap-livre').hidden = !!s;
  if (s) {
    const capt = s.itens.filter((p) => p.situacao === 'capturado').length;
    $('#cap-numero').textContent = s.numero;
    $('#cap-carg').textContent = `${s.destino}${s.box ? ` · Box ${s.box}` : ''} · ${s.carregamentos.join(', ')}`;
    $('#cap-conta').textContent = `${capt}/${s.paletes}`;
    $('#cap-barra').style.width = `${Math.round((capt / s.paletes) * 100)}%`;
    $('#cap-paletes').innerHTML = s.itens.map((p) => {
      const conferindo = p.situacao !== 'capturado' && enviandoAgora.has(`${s.numero}-${dois(p.palete)}`);
      const cls = conferindo ? 'meu enviando' : p.situacao === 'capturado' ? (p.usuario_nome === perfil.nome ? 'meu' : 'outro') : p.situacao === 'baixado' ? 'baixa' : '';
      const tit = conferindo ? 'Lido, conferindo' : p.situacao === 'capturado' ? `Capturado por ${p.usuario_nome}` : p.situacao === 'baixado' ? 'Baixa' : 'Falta';
      return `<span class="chip ${cls}" title="${esc(tit)}">${dois(p.palete)}</span>`;
    }).join('');
  }
  const h = estado.hoje;
  $('#cap-kpis').innerHTML = [
    ['Paletes', h.paletes], ['Sequências', h.sequencias], ['Pontos', numero(h.pontos)],
  ].map(([r, v]) => `<div class="kpi"><div class="rotulo">${r}</div><div class="valor">${v}</div></div>`).join('');
}

async function carregarCaptura() {
  try {
    estado = await api('palMinha', { ini: inicioDoDia(hojeISO()) });
    $('#aviso').hidden = true;
    renderCaptura();
  } catch (e) {
    $('#aviso').textContent = `Não foi possível carregar: ${erroServidor(e)}`;
    $('#aviso').hidden = false;
  }
}

function capturar(texto) {
  const codigo = String(texto || '').trim().toUpperCase();
  if (!codigo) return;
  const m = codigo.match(/PAL-\d{4}-\d{5}-\d{2}/);
  if (!m) { retorno('erro', 'Esta não é uma etiqueta de palete do sistema.'); som('erro'); return; }
  if (fila.includes(m[0])) { retorno('alerta', `${m[0]} já foi lido e está sendo conferido.`); som('alerta'); return; }
  const ja = estado?.atual?.itens.find((p) => `${estado.atual.numero}-${dois(p.palete)}` === m[0] && p.situacao === 'capturado');
  if (ja) { retorno('alerta', `O palete ${dois(ja.palete)}/${dois(ja.total)} já foi capturado por ${ja.usuario_nome}.`); som('alerta'); return; }
  // Confirma a leitura na hora; o servidor confere em segundo plano
  fila.push(m[0]);
  enviandoAgora.add(m[0]);
  som('ok');
  retorno('info', `Palete ${m[0].slice(-2)} lido (${m[0]}). Conferindo…`);
  renderCaptura();
  enviarFila();
}

async function enviarFila() {
  if (enviando) return;
  enviando = true;
  while (fila.length) {
    const codigo = fila[0];
    try {
      const r = await api('palCapturar', { codigo, ini: inicioDoDia(hojeISO()) });
      estado = r;
      enviandoAgora.delete(codigo);
      const p = r.capturado;
      retorno('sucesso', r.concluiu
        ? `Palete ${dois(p.palete)}/${dois(p.total)} capturado. Sequência ${r.sequencia.numero} concluída!`
        : `Palete ${dois(p.palete)}/${dois(p.total)} capturado (+${numero(p.pontos)} ponto${p.pontos === 1 ? '' : 's'}).`);
      renderCaptura();
    } catch (e) {
      if (e.codigo === 'REDE' || e.codigo === 'OCUPADO') {
        retorno('alerta', `Sem resposta do servidor. Tentando de novo… (${fila.length} na fila)`);
        await new Promise((r) => setTimeout(r, 4000));
        continue;
      }
      enviandoAgora.delete(codigo);
      som('erro');
      let msg = mensagemErro(e);
      if (!msg.includes(codigo)) msg = `${codigo}: ${msg}`;
      if (e.codigo === 'JA_CAPTURADO' && e.detalhe?.capturado_em) msg += ` (${dataHora(e.detalhe.capturado_em)})`;
      retorno('erro', msg);
      renderCaptura();
    }
    fila.shift();
  }
  enviando = false;
}

const campo = $('#cap-codigo');
campo.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Enter' && ev.key !== 'Tab') return;
  ev.preventDefault();
  const v = campo.value;
  campo.value = '';
  capturar(v);
});
// Câmera: fica aberta e lê um QR Code atrás do outro. A mesma etiqueta parada
// na frente da câmera é lida uma vez só enquanto a câmera estiver aberta.
async function abrirCamera() {
  if (leitor) return;
  try { localStorage.setItem(CH_CAMERA, '1'); } catch { /* sem armazenamento */ }
  const msg = $('#cap-leitor-msg');
  $('#cap-camera-area').hidden = false;
  msg.textContent = 'Abrindo a câmera…';
  if (typeof Html5Qrcode === 'undefined') { msg.textContent = 'O leitor da câmera não carregou (sem internet). Use o bipador.'; return; }
  // Usa o leitor nativo do aparelho quando existe (Android/Chrome): bem mais rápido
  const l = new Html5Qrcode('cap-leitor', {
    verbose: false,
    formatsToSupport: [Html5QrcodeSupportedFormats.QR_CODE],
    experimentalFeatures: { useBarCodeDetectorIfSupported: true },
  });
  leitor = l;
  try {
    await l.start(
      { facingMode: 'environment' },
      { fps: 15, aspectRatio: 1, qrbox: (w, h) => { const s = Math.floor(Math.min(w, h) * 0.8); return { width: s, height: s }; } },
      (texto) => {
        // A mesma etiqueta parada na frente da câmera é lida uma vez só
        const agora = Date.now();
        if (texto === ultimoLido.texto && agora - ultimoLido.tempo < 3000) return;
        ultimoLido = { texto, tempo: agora };
        capturar(texto);
      },
      () => {},
    );
    // Fechada enquanto abria (troca de aba, tela bloqueada): solta a câmera
    if (leitor !== l) { await pararLeitor(l); return; }
    msg.textContent = 'Aponte para o QR Code da etiqueta. A câmera continua aberta para o próximo palete.';
  } catch (e) {
    console.warn(e);
    if (leitor !== l) return;
    msg.textContent = 'Não foi possível abrir a câmera. Permita o uso da câmera nas configurações do navegador e tente de novo.';
    try { l.clear(); } catch { /* nada */ }
    leitor = null;
  }
}
async function pararLeitor(l) {
  try { await l.stop(); } catch { /* já parada */ }
  try { l.clear(); } catch { /* nada */ }
  // Garante que o aparelho solte a câmera, mesmo se a parada acima falhar
  document.querySelectorAll('#cap-leitor video').forEach((v) => v.srcObject?.getTracks().forEach((t) => t.stop()));
}
async function fecharCamera() {
  const l = leitor;
  leitor = null;
  $('#cap-camera-area').hidden = true;
  if (l) await pararLeitor(l);
}
$('#cap-camera').addEventListener('click', () => {
  if (!leitor) { abrirCamera(); return; }
  try { localStorage.removeItem(CH_CAMERA); } catch { /* sem armazenamento */ }
  fecharCamera();
});
$('#cap-camera-parar').addEventListener('click', () => {
  try { localStorage.removeItem(CH_CAMERA); } catch { /* sem armazenamento */ }
  fecharCamera();
  campo.focus();
});
// Quem usa a câmera não precisa tocar no botão toda vez: ela abre sozinha na aba Capturar
const querCamera = () => { try { return localStorage.getItem(CH_CAMERA) === '1'; } catch { return false; } };
document.addEventListener('visibilitychange', () => {
  if (document.hidden) fecharCamera();
  else if (abaAtual === 'capturar' && querCamera()) abrirCamera();
});
let abaAtual = '';

// ---------------------------------------------------------------
// GERAR ETIQUETAS
// ---------------------------------------------------------------
let carregs = [];
const marcados = new Set();
let ultima = null;

$('#e-ini').value = somarDias(hojeISO(), -3);
$('#e-fim').value = somarDias(hojeISO(), 1);

async function buscarCarregamentos() {
  const ini = $('#e-ini').value;
  const fim = $('#e-fim').value;
  if (!ini || !fim || ini > fim) { toast('Escolha um período válido.', 'erro'); return; }
  $('#tb-carg').innerHTML = vazio(7, 'Carregando…');
  try {
    carregs = await api('palCarregamentos', { dataIni: ini, dataFim: fim }, { tempo: 60000 });
  } catch (e) {
    $('#tb-carg').innerHTML = vazio(7, esc(`Não foi possível carregar: ${erroServidor(e)}`));
    return;
  }
  // Marcados que sumiram da lista ou ganharam etiqueta saem da seleção
  for (const n of [...marcados]) if (!carregs.some((c) => c.numero === n && !c.sequencia)) marcados.delete(n);
  renderCarregamentos();
}

function filtrados() {
  const b = semAcento($('#e-busca').value.trim());
  const sit = $('#e-situacao').value;
  return carregs.filter((c) => (!sit || (sit === 'sem' ? !c.sequencia : !!c.sequencia))
    && (!b || semAcento(`${c.numero} ${c.destino} ${c.rota}`).includes(b)));
}

function renderCarregamentos() {
  const lista = filtrados();
  $('#e-info').textContent = carregs.length
    ? `${lista.length} de ${carregs.length} carregamento(s) da 967 no período.`
    : '';
  $('#tb-carg').innerHTML = lista.length ? lista.map((c) => `
    <tr class="${marcados.has(c.numero) ? 'linha-marcada' : ''}">
      <td class="sel" data-label="">${c.sequencia ? '' : `<input type="checkbox" data-num="${esc(c.numero)}" ${marcados.has(c.numero) ? 'checked' : ''} aria-label="Marcar ${esc(c.numero)}">`}</td>
      <td data-label="Carregamento"><b>${esc(c.numero)}</b></td>
      <td data-label="Data">${dataBR(c.data_ref)}</td>
      <td data-label="Destino">${esc(c.destino)}</td>
      <td data-label="Rota">${esc(c.rota)}</td>
      <td data-label="Peso (kg)" class="num">${c.peso == null ? '' : numero(c.peso)}</td>
      <td data-label="Etiquetas">${c.sequencia ? `<span class="selo">${esc(c.sequencia)}</span>` : '<span class="selo neutro">Sem etiqueta</span>'}</td>
    </tr>`).join('') : vazio(7, carregs.length ? 'Nenhum carregamento com esses filtros.' : 'Nenhum carregamento da 967 no período. Importe a 967 em Dados › Importações.');
  const marcaveis = lista.filter((c) => !c.sequencia);
  $('#e-todos').checked = marcaveis.length > 0 && marcaveis.every((c) => marcados.has(c.numero));
  renderSelecao();
}

function renderSelecao() {
  const sel = carregs.filter((c) => marcados.has(c.numero));
  $('#e-marcados').innerHTML = sel.length
    ? `<b>${sel.length}</b> carregamento(s): ${sel.map((c) => esc(c.numero)).join(', ')}`
    : 'Marque um ou mais carregamentos na lista.';
  const destinos = [...new Set(sel.map((c) => c.destino).filter(Boolean))];
  $('#e-destinos').hidden = destinos.length < 2;
  $('#e-destinos').textContent = `Os carregamentos marcados têm destinos diferentes (${destinos.join(', ')}). Confira o destino da etiqueta.`;
  const campoDestino = $('#e-destino');
  if (!campoDestino.dataset.editado) campoDestino.value = destinos[0] || '';
  $('#e-btn-gerar').disabled = !sel.length;
}

$('#e-buscar').addEventListener('click', buscarCarregamentos);
$('#e-busca').addEventListener('input', renderCarregamentos);
$('#e-situacao').addEventListener('change', renderCarregamentos);
$('#e-box').addEventListener('input', (ev) => { ev.target.value = ev.target.value.toUpperCase(); });
$('#e-destino').addEventListener('input', (ev) => {
  ev.target.value = ev.target.value.toUpperCase();
  ev.target.dataset.editado = ev.target.value ? '1' : '';
});
$('#tb-carg').addEventListener('change', (ev) => {
  const n = ev.target.dataset?.num;
  if (!n) return;
  if (ev.target.checked) marcados.add(n); else marcados.delete(n);
  ev.target.closest('tr').classList.toggle('linha-marcada', ev.target.checked);
  renderSelecao();
});
$('#e-todos').addEventListener('change', (ev) => {
  filtrados().filter((c) => !c.sequencia).forEach((c) => { if (ev.target.checked) marcados.add(c.numero); else marcados.delete(c.numero); });
  renderCarregamentos();
});

$('#e-btn-gerar').addEventListener('click', async (ev) => {
  const botao = ev.currentTarget;
  const nums = carregs.filter((c) => marcados.has(c.numero)).map((c) => c.numero);
  const destino = $('#e-destino').value.trim().toUpperCase();
  const box = $('#e-box').value.trim().toUpperCase();
  const qtd = Number($('#e-qtd').value);
  if (!nums.length) return;
  if (!destino) { toast('Informe o destino que vai na etiqueta.', 'erro'); $('#e-destino').focus(); return; }
  if (!box) { toast('Informe o box.', 'erro'); $('#e-box').focus(); return; }
  if (!Number.isInteger(qtd) || qtd < 1 || qtd > 99) { toast('A quantidade de paletes deve ser de 1 a 99.', 'erro'); return; }
  if (!confirm(`Gerar ${qtd} etiqueta(s) para ${destino}, box ${box}?\nCarregamento(s): ${nums.join(', ')}`)) return;
  botao.disabled = true;
  try {
    const seq = await api('palGerar', { carregamentos: nums, destino, box, paletes: qtd });
    ultima = seq;
    marcados.clear();
    $('#e-destino').value = '';
    $('#e-destino').dataset.editado = '';
    $('#e-box').value = '';
    mostrarUltima();
    window.scrollTo(0, 0);
    toast(`Sequência ${seq.numero} gerada.`, 'sucesso');
    imprimir(seq);
    buscarCarregamentos();
  } catch (e) {
    toast(erroServidor(e), 'erro', 8000);
    botao.disabled = false;
  }
});

function mostrarUltima() {
  if (!ultima) return;
  $('#e-ultima').hidden = false;
  $('#e-ult-numero').textContent = ultima.numero;
  $('#e-ult-info').textContent = `${ultima.destino} · Box ${ultima.box} · ${ultima.paletes} palete(s) · ${ultima.carregamentos.join(', ')}`;
  $('#e-previa').innerHTML = montarEtiquetas(ultima, { ...opcoesImpressao(), so: [1] });
  desenharQRs($('#e-previa'));
}
$('#e-reimprimir').addEventListener('click', () => { if (ultima) imprimir(ultima); });

// ---------------------------------------------------------------
// SEQUÊNCIAS
// ---------------------------------------------------------------
let seqs = [];
$('#s-ini').value = somarDias(hojeISO(), -7);
$('#s-fim').value = hojeISO();

async function carregarSequencias() {
  const ini = $('#s-ini').value;
  const fim = $('#s-fim').value;
  if (!ini || !fim || ini > fim) { toast('Escolha um período válido.', 'erro'); return; }
  $('#tb-seq').innerHTML = vazio(7, 'Carregando…');
  try {
    seqs = await api('palSequencias', { ini: inicioDoDia(ini), fim: inicioDoDiaSeguinte(fim) }, { tempo: 60000 });
  } catch (e) {
    $('#tb-seq').innerHTML = vazio(7, esc(`Não foi possível carregar: ${erroServidor(e)}`));
    return;
  }
  renderSequencias();
}

function renderSequencias() {
  const b = semAcento($('#s-busca').value.trim());
  const sit = $('#s-situacao').value;
  const lista = seqs.filter((s) => (!sit || s.situacao === sit)
    && (!b || semAcento(`${s.numero} ${s.destino} ${s.carregamentos.join(' ')}`).includes(b)));
  $('#tb-seq').innerHTML = lista.length ? lista.map((s) => `
    <tr>
      <td data-label="Sequência"><b>${esc(s.numero)}</b></td>
      <td data-label="Gerada em">${dataHora(s.criado_em)}<br><small class="suave">${esc(s.criado_por)}</small></td>
      <td data-label="Destino">${esc(s.destino)}${s.box ? `<br><small class="suave">Box ${esc(s.box)}</small>` : ''}</td>
      <td data-label="Carregamentos">${esc(s.carregamentos.join(', '))}</td>
      <td data-label="Capturados" class="num">${s.capturados}/${s.paletes}</td>
      <td data-label="Situação">${SITUACAO[s.situacao] || esc(s.situacao)}${s.obs ? `<br><small class="suave">${esc(s.obs)}</small>` : ''}</td>
      <td data-label=""><div class="btns">
        <button class="btn pequeno secundario" data-ver="${esc(s.id)}">Ver paletes</button>
        ${s.situacao !== 'cancelada' ? `<button class="btn pequeno secundario" data-imprimir="${esc(s.id)}">Reimprimir</button>` : ''}
        ${s.situacao === 'aberta' && s.capturados === 0 ? `<button class="btn pequeno perigo" data-cancelar="${esc(s.id)}">Cancelar</button>` : ''}
        ${s.situacao === 'aberta' && s.capturados > 0 ? `<button class="btn pequeno perigo" data-encerrar="${esc(s.id)}">Encerrar</button>` : ''}
      </div></td>
    </tr>`).join('') : vazio(7, 'Nenhuma sequência com esses filtros.');
}

$('#s-buscar').addEventListener('click', carregarSequencias);
$('#s-busca').addEventListener('input', renderSequencias);
$('#s-situacao').addEventListener('change', renderSequencias);

let seqAberta = null;
async function verSequencia(id) {
  try {
    seqAberta = await api('palSequencia', { id });
  } catch (e) { toast(erroServidor(e), 'erro'); return; }
  const s = seqAberta;
  $('#dseq-titulo').textContent = `Sequência ${s.numero}`;
  $('#dseq-info').textContent = `${s.destino}${s.box ? ` · box ${s.box}` : ''} · carregamento(s) ${s.carregamentos.join(', ')} · gerada em ${dataHora(s.criado_em)} por ${s.criado_por}`;
  const SIT = { capturado: '<span class="selo sucesso">Capturado</span>', baixado: '<span class="selo neutro">Baixa</span>', pendente: '<span class="selo alerta">Falta</span>' };
  $('#tb-dseq').innerHTML = s.itens.map((p) => `
    <tr>
      <td data-label="Palete"><b>${dois(p.palete)}/${dois(p.total)}</b><br><small class="suave">${esc(p.codigo)}</small></td>
      <td data-label="Situação">${SIT[p.situacao] || ''}${p.situacao === 'baixado' && p.obs ? `<br><small class="suave">${esc(p.obs)}</small>` : ''}</td>
      <td data-label="Operador">${esc(p.usuario_nome || '')}</td>
      <td data-label="Quando">${dataHora(p.capturado_em)}</td>
      <td data-label="">${s.situacao === 'aberta' && p.situacao === 'pendente' ? `<button class="btn pequeno secundario" data-palete="${p.palete}">Reimprimir</button>` : ''}</td>
    </tr>`).join('');
  $('#dlg-seq').showModal();
}
$('#dseq-fechar').addEventListener('click', () => $('#dlg-seq').close());
$('#tb-dseq').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-palete]');
  if (b && seqAberta) { $('#dlg-seq').close(); imprimir(seqAberta, [Number(b.dataset.palete)]); }
});

$('#tb-seq').addEventListener('click', async (ev) => {
  const b = ev.target.closest('button');
  if (!b) return;
  const s = seqs.find((x) => x.id === (b.dataset.ver || b.dataset.imprimir || b.dataset.cancelar || b.dataset.encerrar));
  if (!s) return;
  if (b.dataset.ver) return verSequencia(s.id);
  if (b.dataset.imprimir) return imprimir(s);
  const cancelar = !!b.dataset.cancelar;
  const motivo = prompt(cancelar
    ? `Cancelar a sequência ${s.numero}? As etiquetas dela deixam de valer.\n\nMotivo:`
    : `Encerrar a sequência ${s.numero}? Os ${s.paletes - s.capturados} palete(s) não capturados recebem baixa e o operador fica livre para outra carga.\n\nMotivo:`);
  if (motivo === null) return;
  if (!motivo.trim()) { toast('Informe o motivo.', 'erro'); return; }
  b.disabled = true;
  try {
    await api(cancelar ? 'palCancelar' : 'palEncerrar', { id: s.id, motivo: motivo.trim() });
    toast(cancelar ? 'Sequência cancelada.' : 'Sequência encerrada.', 'sucesso');
    carregarSequencias();
  } catch (e) {
    toast(erroServidor(e), 'erro', 6000);
    b.disabled = false;
  }
});

// ---------------------------------------------------------------
// PONTUAÇÃO
// ---------------------------------------------------------------
$('#p-ini').value = `${hojeISO().slice(0, 8)}01`;
$('#p-fim').value = hojeISO();

async function carregarPontos() {
  const ini = $('#p-ini').value;
  const fim = $('#p-fim').value;
  if (!ini || !fim || ini > fim) { toast('Escolha um período válido.', 'erro'); return; }
  $('#tb-pontos').innerHTML = vazio(7, 'Carregando…');
  let r;
  try {
    r = await api('palPontuacao', { ini: inicioDoDia(ini), fim: inicioDoDiaSeguinte(fim) }, { tempo: 60000 });
  } catch (e) {
    $('#tb-pontos').innerHTML = vazio(7, esc(`Não foi possível carregar: ${erroServidor(e)}`));
    return;
  }
  preencherConfig(r.regra);
  const tot = r.operadores.reduce((t, o) => ({ paletes: t.paletes + o.paletes, pontos: t.pontos + o.pontos, valor: t.valor + o.valor }), { paletes: 0, pontos: 0, valor: 0 });
  $('#p-kpis').innerHTML = [
    ['Operadores', r.operadores.length], ['Paletes', tot.paletes], ['Pontos', numero(tot.pontos)], ['Valor', reais(tot.valor)],
  ].map(([k, v]) => `<div class="kpi"><div class="rotulo">${k}</div><div class="valor">${v}</div></div>`).join('');
  $('#p-regra').textContent = `Regra atual: ${numero(r.regra.pal_pontos_palete)} ponto(s) por palete, ${reais(r.regra.pal_valor_ponto)} por ponto.`;
  $('#tb-pontos').innerHTML = r.operadores.length ? r.operadores.map((o) => `
    <tr>
      <td data-label="Operador"><b>${esc(o.nome)}</b></td>
      <td data-label="Paletes" class="num">${o.paletes}</td>
      <td data-label="Sequências" class="num">${o.sequencias}</td>
      <td data-label="Pontos" class="num">${numero(o.pontos)}</td>
      <td data-label="Valor" class="num">${reais(o.valor)}</td>
      <td data-label="Primeira captura">${dataHora(o.primeiro)}</td>
      <td data-label="Última captura">${dataHora(o.ultimo)}</td>
    </tr>`).join('') : vazio(7, 'Nenhum palete capturado no período.');
  const caps = r.capturas.slice().reverse();
  $('#tb-capturas').innerHTML = caps.length ? caps.slice(0, 300).map((c) => `
    <tr>
      <td data-label="Quando">${dataHora(c.capturado_em)}</td>
      <td data-label="Operador">${esc(c.usuario_nome)}</td>
      <td data-label="Etiqueta">${esc(c.codigo)}</td>
      <td data-label="Destino">${esc(c.destino)}</td>
      <td data-label="Pontos" class="num">${numero(c.pontos)}</td>
    </tr>`).join('') + (caps.length > 300 ? vazio(5, `Mostrando as 300 mais recentes de ${caps.length}.`) : '') : vazio(5, 'Nenhuma captura no período.');
}
$('#p-buscar').addEventListener('click', carregarPontos);

// ---------------------------------------------------------------
// CONFIGURAÇÃO
// ---------------------------------------------------------------
function preencherConfig(regra) {
  if (!regra) return;
  $('#c-pontos').value = String(regra.pal_pontos_palete).replace('.', ',');
  $('#c-valor').value = String(regra.pal_valor_ponto).replace('.', ',');
}
$('#c-salvar').addEventListener('click', async (ev) => {
  const botao = ev.currentTarget;
  botao.disabled = true;
  try {
    preencherConfig(await api('palSalvarConfig', { pal_pontos_palete: $('#c-pontos').value, pal_valor_ponto: $('#c-valor').value }));
    toast('Configuração salva.', 'sucesso');
  } catch (e) {
    toast(erroServidor(e), 'erro', 6000);
  } finally { botao.disabled = false; }
});

// Tamanho da etiqueta
const EXEMPLO = {
  numero: 'PAL-2026-00001', paletes: 12, carregamentos: ['3354419', '3354420'],
  destino: 'LOJA 105', box: '7', criado_em: new Date().toISOString(),
};
const mm = (v) => String(v).replace('.', ',');
const numMm = (s) => Number(String(s).replace(',', '.'));
function desenharExemplo() {
  const l = numMm($('#c-largura').value);
  const a = numMm($('#c-altura').value);
  const ok = l >= 40 && l <= 200 && a >= 40 && a <= 200;
  // Mostra o tamanho digitado; a impressão só muda depois de salvar
  aplicarTamanho(ok ? { pal_etq_largura: l, pal_etq_altura: a } : tamanho);
  $$('#c-modelos button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.tam === `${l}x${a}`)));
  $('#c-previa').innerHTML = montarEtiquetas(EXEMPLO, { so: [3] });
  desenharQRs($('#c-previa'));
}
function preencherTamanho() {
  if (abaAtual !== 'config') return;
  $('#c-largura').value = mm(tamanho.pal_etq_largura);
  $('#c-altura').value = mm(tamanho.pal_etq_altura);
  desenharExemplo();
}
['#c-largura', '#c-altura'].forEach((s) => $(s).addEventListener('input', desenharExemplo));
$('#c-modelos').addEventListener('click', (ev) => {
  const t = ev.target.closest('[data-tam]')?.dataset.tam;
  if (!t) return;
  const [l, a] = t.split('x');
  $('#c-largura').value = l;
  $('#c-altura').value = a;
  desenharExemplo();
});
$('#c-salvar-tam').addEventListener('click', async (ev) => {
  const botao = ev.currentTarget;
  botao.disabled = true;
  try {
    guardarTamanho(await api('palSalvarEtiqueta', { pal_etq_largura: $('#c-largura').value, pal_etq_altura: $('#c-altura').value }));
    preencherTamanho();
    toast('Tamanho salvo. As próximas impressões já saem neste tamanho.', 'sucesso', 5000);
  } catch (e) {
    toast(erroServidor(e), 'erro', 6000);
  } finally { botao.disabled = false; }
});

// ---------------------------------------------------------------
const abertas = new Set();
iniciarAbas($('#abas'), (aba) => {
  if (aba !== 'capturar') fecharCamera();
  // Ao sair da Configuração sem salvar, volta ao tamanho salvo
  if (abaAtual === 'config' && aba !== 'config') aplicarTamanho(tamanho);
  abaAtual = aba;
  if (aba === 'config') preencherTamanho();
  if (aba === 'capturar') { carregarCaptura(); if (querCamera()) abrirCamera(); else setTimeout(() => campo.focus(), 50); }
  if (abertas.has(aba)) return;
  abertas.add(aba);
  if (aba === 'etiquetas') buscarCarregamentos();
  if (aba === 'sequencias') carregarSequencias();
  if (aba === 'pontos' || aba === 'config') carregarPontos();
});
