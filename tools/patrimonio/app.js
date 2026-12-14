// Patrimônio: coletores de dados, com quem estão e os termos de responsabilidade.
//
// O número de série é único e fica na aba Patrimonio da planilha. A pessoa
// vem do cadastro de Colaboradores (pela chapa) e pode mudar: cada entrega,
// transferência ou troca gera um termo novo, guardado com o histórico.
import { exigirLogin, PERFIS, mensagemErro } from '../../assets/js/auth.js';
import { api } from '../../assets/js/api.js';
import { $, $$, esc, toast, iniciarAbas, abrirModal, dataHora } from '../../assets/js/ui.js';
import { icone } from '../../assets/js/icones.js';
import { lerCodigo } from './leitor.js';
import { quadroDeAssinatura } from './assinatura.js';
import { abrirInventario } from './inventario.js';

const perfil = await exigirLogin(['admin']);

$('#btn-voltar').innerHTML = icone('voltar');
$('#t-usuario').textContent = `${perfil.nome} · ${PERFIS[perfil.perfil]}`;
['#btn-ler-busca', '#btn-ler-serie', '#btn-ler-novo'].forEach((s) => { $(s).innerHTML = icone('barras'); });

const SITUACAO = {
  em_uso: { rotulo: 'Em uso', selo: '' },
  disponivel: { rotulo: 'Disponível', selo: 'sucesso' },
  manutencao: { rotulo: 'Em manutenção', selo: 'alerta' },
  baixado: { rotulo: 'Baixado', selo: 'neutro' },
};
const seloSituacao = (s) => `<span class="selo ${SITUACAO[s]?.selo ?? 'neutro'}">${esc(SITUACAO[s]?.rotulo || s)}</span>`;
const normalizarSerie = (s) => String(s || '').toUpperCase().replace(/\s+/g, '');
const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase();

let db = { itens: [], vinculos: [], termos: [], pessoas: [], modelo: { empresa: '', texto: '' } };
let destaque = '';

const ativoDe = (serie) => db.vinculos.find((v) => v.serie === serie && !v.fim);
const termoPorId = (id) => db.termos.find((t) => t.id === id);
const itemPorSerie = (serie) => db.itens.find((i) => i.serie === serie);
const pessoaPorChapa = (chapa) => db.pessoas.find((p) => p.chapa === chapa);
const equipamentoDe = (i) => [i.marca, i.modelo].filter(Boolean).join(' ') || 'Coletor';

async function carregar(novo = false) {
  try {
    db = await api('patrimonioDados', {}, { novo, tempo: 60000 });
    $('#aviso').hidden = true;
  } catch (e) {
    $('#aviso').textContent = e.codigo === 'ACAO_INVALIDA'
      ? 'O servidor precisa ser atualizado: publique a Nova versão do Apps Script.'
      : `Não foi possível carregar: ${mensagemErro(e)}`;
    $('#aviso').hidden = false;
    return;
  }
  renderItens();
  renderTermos();
  renderModelo();
}

// ---------------------------------------------------------------
// Coletores
// ---------------------------------------------------------------
function renderItens() {
  const busca = semAcento($('#busca').value.trim());
  const serieBusca = normalizarSerie($('#busca').value);
  const filtro = $('#f-situacao').value;
  const linhas = db.itens.map((i) => {
    const v = ativoDe(i.serie);
    const t = v ? termoPorId(v.termo_id) : null;
    return { i, v, t, pendente: !!(t && !t.assinado_em) };
  });
  const n = (f) => linhas.filter(f).length;
  $('#kpis').innerHTML = [
    ['Coletores', linhas.length], ['Em uso', n((l) => l.i.situacao === 'em_uso')], ['Disponíveis', n((l) => l.i.situacao === 'disponivel')],
    ['Em manutenção', n((l) => l.i.situacao === 'manutencao')], ['Termos sem assinatura', n((l) => l.pendente)],
  ].map(([r, v]) => `<div class="kpi"><div class="rotulo">${r}</div><div class="valor">${v}</div></div>`).join('');

  const visiveis = linhas.filter((l) => {
    if (filtro === 'pendente' ? !l.pendente : filtro && l.i.situacao !== filtro) return false;
    if (!busca) return true;
    return l.i.serie.includes(serieBusca) || semAcento(l.v?.nome).includes(busca) || (l.v?.chapa || '') === busca
      || semAcento(equipamentoDe(l.i)).includes(busca);
  }).sort((a, b) => (a.v?.nome || '~').localeCompare(b.v?.nome || '~') || a.i.serie.localeCompare(b.i.serie));

  $('#tb-itens').innerHTML = visiveis.length ? visiveis.map(({ i, v, t, pendente }) => {
    const acoes = [];
    if (v) {
      acoes.push(`<button class="btn pequeno secundario" data-termo="${esc(v.termo_id)}">Termo</button>`);
      acoes.push(`<button class="btn pequeno secundario" data-transferir="${esc(i.serie)}">Transferir</button>`);
      acoes.push(`<button class="btn pequeno secundario" data-trocar="${esc(i.serie)}">Trocar coletor</button>`);
      acoes.push(`<button class="btn pequeno secundario" data-devolver="${esc(i.serie)}">Devolver</button>`);
    } else if (i.situacao !== 'baixado') {
      acoes.push(`<button class="btn pequeno" data-entregar="${esc(i.serie)}">Entregar</button>`);
    }
    acoes.push(`<button class="btn pequeno secundario" data-editar="${esc(i.serie)}">Editar</button>`);
    return `<tr class="${i.serie === destaque ? 'linha-destaque' : ''}">
      <td><b>${esc(i.serie)}</b></td>
      <td>${esc(equipamentoDe(i))}${i.obs ? `<br><small class="suave">${esc(i.obs)}</small>` : ''}</td>
      <td>${seloSituacao(i.situacao)}</td>
      <td>${v ? `${esc(v.nome)}<br><small class="suave">Chapa ${esc(v.chapa)} · desde ${dataHora(v.inicio)}</small>` : '—'}</td>
      <td>${t ? (pendente ? '<span class="selo alerta">Sem assinatura</span>' : '<span class="selo sucesso">Assinado</span>') : '—'}</td>
      <td><div class="btns">${acoes.join('')}</div></td></tr>`;
  }).join('') : `<tr><td colspan="6" class="vazio">${db.itens.length ? 'Nada encontrado.' : 'Nenhum coletor cadastrado ainda.'}</td></tr>`;
}

$('#busca').addEventListener('input', () => { destaque = ''; renderItens(); });
$('#f-situacao').addEventListener('change', renderItens);

/** Número lido ou bipado na busca: mostra o coletor ou oferece cadastrar. */
function procurarSerie(texto) {
  const serie = normalizarSerie(texto);
  if (!serie) return;
  $('#busca').value = serie;
  if (itemPorSerie(serie)) {
    destaque = serie;
    $('#f-situacao').value = '';
    renderItens();
    return;
  }
  renderItens();
  if (confirm(`O número ${serie} não está cadastrado. Cadastrar agora?`)) editarItem(null, serie);
}
// Bipador do coletor: escreve na busca e termina com Enter
$('#busca').addEventListener('keydown', (ev) => {
  if (ev.key !== 'Enter') return;
  ev.preventDefault();
  if (!$('#busca').value.trim()) return;
  const serie = normalizarSerie($('#busca').value);
  if (itemPorSerie(serie) || /^[A-Z0-9][A-Z0-9._/-]{2,39}$/.test(serie)) procurarSerie(serie);
});
$('#btn-ler-busca').addEventListener('click', async () => { const t = await lerCodigo(); if (t) procurarSerie(t); });

// ---------- Cadastro e edição ----------
async function editarItem(serie, serieNova = '') {
  const it = serie ? itemPorSerie(serie) : null;
  const emUso = it && ativoDe(it.serie);
  const dados = await abrirModal($('#dlg-item'), (f) => {
    $('#item-titulo').textContent = it ? `Editar coletor ${it.serie}` : 'Cadastrar coletor';
    f.serie.value = it ? it.serie : serieNova;
    f.serie.readOnly = !!it;
    f.marca.value = it?.marca || '';
    f.modelo.value = it?.modelo || '';
    f.obs.value = it?.obs || '';
    $('#item-sit-campo').hidden = !it || !!emUso;
    if (it && !emUso) f.situacao.value = it.situacao;
    $('#btn-ler-serie').hidden = !!it;
    setTimeout(() => (it ? f.marca : f.serie).focus(), 50);
  });
  if (!dados) return;
  try {
    const r = await api('patrimonioSalvarItem', { ...dados, novo: !it, tipo: 'COLETOR', situacao: it && !emUso ? dados.situacao : undefined });
    toast(it ? 'Coletor atualizado.' : `Coletor ${r.serie} cadastrado.`, 'sucesso');
    destaque = r.serie;
    await carregar(true);
  } catch (e) { toast(mensagemErro(e), 'erro', 6000); }
}
$('#btn-novo').addEventListener('click', () => editarItem(null));
// Na etiqueta lida pelo bipador, o Enter passa para o próximo campo em vez de salvar
$('#item-serie').addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter') { ev.preventDefault(); $('#item-serie').value = normalizarSerie($('#item-serie').value); $('#item-marca').focus(); }
});
$('#item-serie').addEventListener('change', () => { $('#item-serie').value = normalizarSerie($('#item-serie').value); });
$('#btn-ler-serie').addEventListener('click', async () => {
  const t = await lerCodigo();
  if (t) { $('#item-serie').value = normalizarSerie(t); $('#item-marca').focus(); }
});

// ---------- Entregar, transferir e trocar ----------
// modo 'entregar' / 'transferir': o coletor é fixo e se escolhe quem recebe.
// modo 'trocar': a pessoa é fixa e se escolhe o coletor novo; o antigo volta.
let ctxEntrega = null;

function listarPessoas() {
  const filtro = semAcento($('#ent-filtro').value.trim());
  const soConf = $('#ent-so-conf').checked;
  const atual = ctxEntrega?.de?.chapa;
  const lista = db.pessoas.filter((p) => p.chapa !== atual
    && (!soConf || semAcento(p.setor) === 'CONFERENCIA')
    && (!filtro || semAcento(p.nome).includes(filtro) || p.chapa.includes(filtro)));
  const antes = $('#ent-pessoa').value;
  $('#ent-pessoa').innerHTML = lista.map((p) => {
    const tem = db.vinculos.filter((v) => !v.fim && v.chapa === p.chapa).map((v) => v.serie);
    return `<option value="${esc(p.chapa)}">${esc(p.nome)} · ${esc(p.chapa)}${tem.length ? ` · já tem ${esc(tem.join(', '))}` : ''}</option>`;
  }).join('');
  if (lista.some((p) => p.chapa === antes)) $('#ent-pessoa').value = antes;
  mostrarTroca();
}

/** Quem recebe já tem coletor? Mostra a opção de recolher o antigo. */
function mostrarTroca() {
  let antigo = null;
  let pessoa = null;
  if (ctxEntrega.modo === 'trocar') {
    antigo = ctxEntrega.antigo;
    pessoa = ctxEntrega.de;
  } else {
    pessoa = pessoaPorChapa($('#ent-pessoa').value);
    const v = pessoa && db.vinculos.find((x) => !x.fim && x.chapa === pessoa.chapa && x.serie !== ctxEntrega.serie);
    antigo = v ? itemPorSerie(v.serie) : null;
  }
  $('#ent-troca').hidden = !antigo;
  $('#ent-substituir').parentElement.hidden = ctxEntrega.modo === 'trocar';
  if (ctxEntrega.modo === 'trocar') $('#ent-substituir').checked = true;
  if (antigo) {
    $('#ent-troca-texto').innerHTML = ctxEntrega.modo === 'trocar'
      ? `O coletor <b>${esc(antigo.serie)}</b> sai de ${esc(pessoa.nome)} e o novo entra no lugar.`
      : `${esc(pessoa.nome)} já está com o coletor <b>${esc(antigo.serie)}</b>.`;
    $('#ent-substituir-rotulo').textContent = `Recolher o ${antigo.serie} (troca de coletor)`;
  }
  $('#ent-sit-antigo').disabled = !$('#ent-substituir').checked;
  $('#ent-obs').disabled = !$('#ent-substituir').checked;
  ctxEntrega.antigoAtual = antigo;
}

async function entregar(modo, serie) {
  const item = itemPorSerie(serie);
  const v = ativoDe(serie);
  ctxEntrega = { modo, serie, de: v ? pessoaPorChapa(v.chapa) || { chapa: v.chapa, nome: v.nome } : null, antigo: modo === 'trocar' ? item : null };
  const dados = await abrirModal($('#dlg-entregar'), () => {
    const titulos = { entregar: 'Entregar coletor', transferir: 'Transferir coletor', trocar: 'Trocar o coletor de uma pessoa' };
    $('#ent-titulo').textContent = titulos[modo];
    $('#ent-resumo').innerHTML = modo === 'trocar'
      ? `${esc(v.nome)} recebe um coletor novo no lugar do <b>${esc(serie)}</b>.`
      : `Coletor <b>${esc(serie)}</b> · ${esc(equipamentoDe(item))}${v ? `<br>Hoje está com <b>${esc(v.nome)}</b>, que deixa de ser responsável.` : ''}`;
    $('#ent-escolher-pessoa').hidden = modo === 'trocar';
    $('#ent-escolher-item').hidden = modo !== 'trocar';
    $('#ent-pessoa').required = modo !== 'trocar';
    $('#ent-item').required = modo === 'trocar';
    $('#ent-filtro').value = '';
    $('#ent-so-conf').checked = true;
    if (modo === 'trocar') {
      const livres = db.itens.filter((i) => i.situacao === 'disponivel' && !ativoDe(i.serie));
      $('#ent-item').innerHTML = livres.length
        ? '<option value="">Escolha ou leia o coletor novo</option>' + livres.map((i) => `<option value="${esc(i.serie)}">${esc(i.serie)} · ${esc(equipamentoDe(i))}</option>`).join('')
        : '<option value="">Nenhum coletor disponível: cadastre um antes</option>';
    } else {
      listarPessoas();
    }
    mostrarTroca();
  });
  if (!dados) return;
  const corpo = modo === 'trocar'
    ? { serie: dados.serie, chapa: ctxEntrega.de.chapa, substituir: serie }
    : { serie, chapa: dados.chapa, substituir: $('#ent-substituir').checked && ctxEntrega.antigoAtual ? ctxEntrega.antigoAtual.serie : undefined };
  if (corpo.substituir) Object.assign(corpo, { situacao_antigo: dados.situacao_antigo, obs: dados.obs });
  try {
    const r = await api('patrimonioEntregar', corpo);
    toast('Coletor entregue. Falta a assinatura do termo.', 'sucesso');
    destaque = corpo.serie;
    await carregar(true);
    abrirTermo(r.termo_id);
  } catch (e) { toast(mensagemErro(e), 'erro', 6000); }
}
$('#ent-filtro').addEventListener('input', listarPessoas);
$('#ent-so-conf').addEventListener('change', listarPessoas);
$('#ent-pessoa').addEventListener('change', mostrarTroca);
$('#ent-substituir').addEventListener('change', mostrarTroca);
$('#btn-ler-novo').addEventListener('click', async () => {
  const serie = normalizarSerie(await lerCodigo());
  if (!serie) return;
  if ([...$('#ent-item').options].some((o) => o.value === serie)) $('#ent-item').value = serie;
  else toast(itemPorSerie(serie) ? `O ${serie} não está disponível.` : `O ${serie} não está cadastrado.`, 'alerta', 5000);
});

// ---------- Devolver ----------
async function devolver(serie) {
  const v = ativoDe(serie);
  const dados = await abrirModal($('#dlg-devolver'), () => {
    $('#dev-texto').innerHTML = `Coletor <b>${esc(serie)}</b> devolvido por <b>${esc(v.nome)}</b>.`;
  });
  if (!dados) return;
  try {
    await api('patrimonioDevolver', { serie, ...dados });
    toast('Devolução registrada.', 'sucesso');
    destaque = serie;
    await carregar(true);
  } catch (e) { toast(mensagemErro(e), 'erro', 6000); }
}

$('#tb-itens').addEventListener('click', (ev) => {
  const b = ev.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.termo) abrirTermo(d.termo);
  else if (d.entregar) entregar('entregar', d.entregar);
  else if (d.transferir) entregar('transferir', d.transferir);
  else if (d.trocar) entregar('trocar', d.trocar);
  else if (d.devolver) devolver(d.devolver);
  else if (d.editar) editarItem(d.editar);
});

// ---------------------------------------------------------------
// Termos
// ---------------------------------------------------------------
function renderTermos() {
  const busca = semAcento($('#t-busca').value.trim());
  const sit = $('#t-situacao').value;
  const lista = db.termos.filter((t) => (!sit || (sit === 'assinado') === !!t.assinado_em)
    && (!busca || semAcento(t.nome).includes(busca) || t.serie.includes(normalizarSerie(busca)) || t.chapa === busca))
    .sort((a, b) => (!!a.assinado_em - !!b.assinado_em) || b.criado_em.localeCompare(a.criado_em));
  $('#tb-termos').innerHTML = lista.length ? lista.map((t) => {
    const vigente = db.vinculos.some((v) => v.termo_id === t.id && !v.fim);
    return `<tr><td>${dataHora(t.criado_em)}</td><td>${esc(t.nome)}<br><small class="suave">Chapa ${esc(t.chapa)}</small></td>
      <td><b>${esc(t.serie)}</b>${vigente ? '' : '<br><small class="suave">Coletor já devolvido</small>'}</td>
      <td>${t.assinado_em ? `<span class="selo sucesso">Assinado</span><br><small class="suave">${dataHora(t.assinado_em)}</small>` : '<span class="selo alerta">Sem assinatura</span>'}</td>
      <td><button class="btn pequeno secundario" data-termo="${esc(t.id)}">Abrir</button></td></tr>`;
  }).join('') : '<tr><td colspan="5" class="vazio">Nenhum termo.</td></tr>';
}
$('#t-busca').addEventListener('input', renderTermos);
$('#t-situacao').addEventListener('change', renderTermos);
$('#tb-termos').addEventListener('click', (ev) => { const id = ev.target.closest('[data-termo]')?.dataset.termo; if (id) abrirTermo(id); });

let termoAberto = null;

function blocoAssinatura(t) {
  if (!t.assinatura) return '<div class="aviso alerta">Ainda sem assinatura. Assine na tela ou imprima para assinar no papel.</div>';
  return `<div class="assinatura-salva"><img src="${esc(t.assinatura)}" alt="Assinatura de ${esc(t.nome)}">
    <p>Assinado na tela por <b>${esc(t.nome)}</b> em ${dataHora(t.assinado_em)}${t.assinado_com ? ` · ${esc(t.assinado_com)}` : ''}<br>
    Registrado por ${esc(t.registrado_por)} · código de conferência ${esc(t.codigo)}</p></div>`;
}

async function abrirTermo(id) {
  const dlg = $('#dlg-termo');
  termoAberto = null;
  $('#termo-corpo').innerHTML = '<p class="suave">Carregando…</p>';
  $('#termo-assinar').hidden = true;
  $('#termo-imprimir').disabled = true;
  if (!dlg.open) dlg.showModal();
  try {
    termoAberto = await api('patrimonioTermo', { id });
  } catch (e) {
    $('#termo-corpo').innerHTML = `<div class="aviso erro">${esc(mensagemErro(e))}</div>`;
    return;
  }
  const t = termoAberto;
  $('#termo-corpo').innerHTML = `<pre class="texto-termo">${esc(t.texto)}</pre>${blocoAssinatura(t)}`;
  $('#termo-assinar').hidden = !!t.assinatura;
  $('#termo-imprimir').disabled = false;
}
$('#termo-fechar').addEventListener('click', () => $('#dlg-termo').close());

// ---------- Impressão ----------
$('#termo-imprimir').addEventListener('click', () => {
  const t = termoAberto;
  if (!t) return;
  const assinaturaPessoa = t.assinatura
    ? `<img src="${esc(t.assinatura)}" alt=""><div class="p-linha">${esc(t.nome)} · matrícula ${esc(t.chapa)}</div>`
    : `<div class="p-linha">${esc(t.nome)} · matrícula ${esc(t.chapa)}</div>`;
  $('#impressao').innerHTML = `<div class="p-texto">${esc(t.texto)}</div>
    <div class="p-assinaturas">
      <div class="p-assinatura">${assinaturaPessoa}</div>
      <div class="p-assinatura"><div class="p-linha">Responsável pela entrega${t.registrado_por ? `: ${esc(t.registrado_por)}` : ''}</div></div>
    </div>
    <div class="p-rodape">Termo gerado em ${dataHora(t.criado_em)}${t.assinatura ? ` · assinado eletronicamente em ${dataHora(t.assinado_em)}` : ''} · código de conferência ${esc(t.codigo)}</div>`;
  document.body.classList.add('imprimindo');
  window.print();
  setTimeout(() => document.body.classList.remove('imprimindo'), 500);
});

// ---------- Assinatura na tela ----------
const quadro = quadroDeAssinatura($('#ass-canvas'), () => atualizarBotaoAssinar());
function atualizarBotaoAssinar() {
  const vazio = quadro.vazio();
  $('#ass-ok').disabled = vazio || !$('#ass-li').checked;
  $('#ass-dica').hidden = !vazio;
}
$('#ass-li').addEventListener('change', atualizarBotaoAssinar);
$('#ass-limpar').addEventListener('click', () => quadro.limpar());
$('#ass-cancelar').addEventListener('click', () => $('#dlg-assinar').close());

$('#termo-assinar').addEventListener('click', () => {
  if (!termoAberto) return;
  $('#ass-nome').textContent = termoAberto.nome;
  $('#ass-li').checked = false;
  $('#dlg-assinar').showModal();
  requestAnimationFrame(() => { quadro.ajustarTamanho(); quadro.limpar(); });
});

$('#ass-ok').addEventListener('click', async () => {
  const imagem = quadro.imagem();
  if (!imagem) return toast('Assinatura grande demais. Limpe e assine de novo, um pouco menor.', 'erro', 6000);
  $('#ass-ok').disabled = true;
  try {
    const aparelho = quadro.usouCaneta() ? 'assinado com caneta' : 'assinado com o dedo ou mouse';
    termoAberto = await api('patrimonioAssinar', { id: termoAberto.id, imagem, aparelho });
    $('#dlg-assinar').close();
    toast('Termo assinado.', 'sucesso');
    await carregar(true);
    abrirTermo(termoAberto.id);
  } catch (e) {
    toast(mensagemErro(e), 'erro', 6000);
    atualizarBotaoAssinar();
  }
});

// ---------- Modelo do termo ----------
function renderModelo() {
  $('#m-empresa').value = db.modelo.empresa || '';
  $('#m-texto').value = db.modelo.texto || '';
}
$('#m-salvar').addEventListener('click', async (ev) => {
  const botao = ev.currentTarget;
  botao.disabled = true;
  try {
    db.modelo = await api('patrimonioSalvarModelo', { empresa: $('#m-empresa').value, texto: $('#m-texto').value });
    renderModelo();
    toast('Modelo salvo. Vale para os próximos termos.', 'sucesso');
  } catch (e) { toast(mensagemErro(e), 'erro', 6000); }
  botao.disabled = false;
});
$('#m-padrao').addEventListener('click', async () => {
  if (!confirm('Voltar ao texto padrão do termo? O texto atual do modelo será trocado.')) return;
  try {
    db.modelo = await api('patrimonioSalvarModelo', { empresa: $('#m-empresa').value, texto: '', padrao: true });
    renderModelo();
    toast('Texto padrão restaurado.', 'sucesso');
  } catch (e) { toast(mensagemErro(e), 'erro', 6000); }
});

iniciarAbas($('#abas'), (aba) => { if (aba === 'inventario') abrirInventario(); });
carregar();
