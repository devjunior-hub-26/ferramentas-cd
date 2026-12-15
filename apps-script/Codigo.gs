/**
 * =====================================================================
 *  Ferramentas do CD — servidor (Google Apps Script + Google Planilhas)
 * =====================================================================
 *  Este código fica DENTRO da planilha (Extensões → Apps Script).
 *  A planilha só é acessível pela sua conta Google; o site conversa
 *  apenas com este script, que confere login, perfil e equipe em
 *  TODAS as ações. Nada do que vem do celular é aceito sem conferência.
 *
 *  Instalação (detalhes no README):
 *   1. Preencha LOGIN_INICIAL_ADMIN e SENHA_INICIAL_ADMIN abaixo.
 *   2. Selecione a função "instalar" no topo e clique em Executar.
 *   3. Volte os dois valores para TROQUE-... e salve (não deixe a senha aqui).
 *   4. Implantar → Nova implantação → App da Web
 *      (Executar como: Eu · Quem pode acessar: Qualquer pessoa).
 *   5. Copie a URL do app da Web para assets/js/config.js.
 * =====================================================================
 */

// Primeiro administrador, criado pela função instalar. Preencha só aqui no
// editor do Apps Script, NUNCA no arquivo que vai para o GitHub.
const LOGIN_INICIAL_ADMIN = 'TROQUE-ESTE-LOGIN';
const SENHA_INICIAL_ADMIN = 'TROQUE-ESTA-SENHA';

// Mostrada no rodapé do app. Aumente sempre que este arquivo mudar.
const VERSAO_SERVIDOR = 'v3.13.0';

const DIAS_SESSAO = 60;         // por quanto tempo o celular fica logado
const MAX_TENTATIVAS_LOGIN = 5;  // erros seguidos antes de bloquear por 5 minutos

const TABELAS = {
  Usuarios: ['id', 'login', 'nome', 'perfil', 'ativo', 'senha_hash', 'sal', 'criado_em', 'telas'],
  Equipes: ['id', 'nome', 'lider_id', 'ativa', 'criado_em'],
  Membros: ['id', 'equipe_id', 'usuario_id', 'inicio', 'fim', 'alterado_por'],
  Leituras: ['id', 'carregamento', 'box', 'transacao', 'usuario_id', 'usuario_nome', 'equipe_id', 'equipe_nome',
    'lido_em', 'recebido_em', 'primeira_do_carregamento', 'aviso', 'cancelada', 'motivo_cancelamento',
    'corrigido_por', 'corrigido_em', 'lancamento_id'],
  // Lançamento = um caminhão: várias leituras, de vários carregamentos, salvas juntas
  Lancamentos: ['id', 'usuario_id', 'usuario_nome', 'equipe_id', 'equipe_nome', 'iniciado_em', 'salvo_em',
    'recebido_em', 'qtd_leituras', 'carregamentos'],
  Carregamentos967: ['numero', 'destino', 'rota', 'peso', 'data_ref', 'importado_em', 'importado_por'],
  Config: ['chave', 'valor'],
  Sessoes: ['token_hash', 'usuario_id', 'criado_em', 'expira_em'],
  // Quadro da Expedição: status = chamada atual de cada colaborador
  ExpColaboradores: ['chapa', 'nome', 'funcao', 'setor', 'nivel', 'admissao', 'ferias_mes', 'status', 'usuario_id'],
  ExpHistorico: ['data', 'ts', 'obs', 'foto'],
  // Patrimônio: o número de série não se repete; a pessoa ligada muda com o tempo
  Patrimonio: ['serie', 'tipo', 'marca', 'modelo', 'situacao', 'obs', 'criado_em', 'alterado_em'],
  PatrimonioVinculos: ['id', 'serie', 'chapa', 'nome', 'inicio', 'fim', 'motivo', 'termo_id', 'por'],
  PatrimonioTermos: ['id', 'serie', 'chapa', 'nome', 'texto', 'texto_hash', 'criado_em', 'assinado_em', 'assinado_com', 'registrado_por'],
  PatrimonioAssinaturas: ['termo_id', 'imagem'],
  PatrimonioInventarios: ['id', 'numero', 'situacao', 'aberto_em', 'aberto_por', 'concluido_em', 'concluido_por', 'esperados', 'contados', 'divergencias', 'obs'],
  PatrimonioInventarioItens: ['inventario_id', 'serie', 'equipamento', 'situacao_sistema', 'com_quem', 'esperado', 'contado_em', 'contado_por', 'resultado', 'justificativa'],
  // Paletes: sequência de etiquetas (número único), cada etiqueta e cada captura
  PalSequencias: ['id', 'numero', 'carregamentos', 'destino', 'paletes', 'capturados', 'situacao', 'operadores', 'criado_em', 'criado_por', 'concluido_em', 'obs', 'box'],
  PalPaletes: ['codigo', 'sequencia_id', 'numero', 'palete', 'total', 'situacao', 'capturado_em', 'usuario_id', 'usuario_nome', 'pontos', 'obs'],
  PalCapturas: ['codigo', 'sequencia_id', 'numero', 'destino', 'usuario_id', 'usuario_nome', 'capturado_em', 'pontos'],
  // Aparelhos que recebem o aviso da chamada
  Avisos: ['endereco', 'usuario_id', 'criado_em'],
  // Painel de conferência: cada parte do painel guardada como texto JSON,
  // dividida em pedaços (uma célula aceita no máximo 50 mil caracteres)
  ConfDados: ['parte', 'ordem', 'json', 'alterado_em', 'alterado_por'],
};

const PERFIS = ['admin', 'lider', 'carregador'];
const SIM = 'SIM';
const NAO = 'NAO';

// =====================================================================
// ENTRADA: o site manda POST com { acao, token, dados }
// =====================================================================

function doPost(e) {
  _tabelas = {};
  let resp;
  try {
    const req = JSON.parse(e.postData.contents);
    const acao = ACOES[req.acao];
    if (!acao) throw new ErroApp('ACAO_INVALIDA', 'Ação desconhecida.');
    const usuario = acao.publica ? null : autenticar(req.token, acao);
    resp = { ok: true, dados: acao.fn(req.dados || {}, usuario) };
  } catch (err) {
    if (err instanceof ErroApp) {
      resp = { ok: false, erro: err.codigo, msg: err.message, detalhe: err.detalhe || null };
    } else {
      console.error(err && err.stack || err);
      resp = { ok: false, erro: 'ERRO_INTERNO', msg: 'Erro no servidor: ' + (err && err.message || err) };
    }
  }
  return ContentService.createTextOutput(JSON.stringify(resp)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return ContentService.createTextOutput('Servidor das Ferramentas do CD funcionando.');
}

class ErroApp extends Error {
  constructor(codigo, msg, detalhe) {
    super(msg);
    this.codigo = codigo;
    this.detalhe = detalhe;
  }
}

// perfis: null = qualquer usuário logado.
// telas: itens do menu (assets/js/tools.js) que liberam a ação para quem tem
// acessos escolhidos na tela Acessos. Sem "telas", só o perfil decide.
const T_PAINEL = ['prod', 'lanc', 'carr', 'leit', 'div', 'config'];
const T_QUADRO = ['org', 'att', 'hist', 'ferias', 'cfg'];
const T_CONF = ['cf-painel', 'cf-conferentes', 'cf-metas', 'cf-acomp', 'cf-qualidade', 'cf-lanc', 'cf-tempos',
  'cf-historico', 'cf-feedback', 'cf-config', 'importacoes'];
const ACOES = {
  versao: { publica: true, fn: () => ({ versao: VERSAO_SERVIDOR }) },
  login: { publica: true, fn: acaoLogin },
  sair: { fn: acaoSair },
  eu: { fn: (d, u) => perfilPublico(u) },

  // Leitura de QR Code
  minhaEquipe: { fn: acaoMinhaEquipe },
  conferirLeitura: { perfis: ['lider', 'carregador'], telas: ['ler'], fn: acaoConferirLeitura },
  registrarLancamento: { perfis: ['lider', 'carregador'], telas: ['ler'], fn: acaoRegistrarLancamento },
  minhasLeituras: { fn: acaoMinhasLeituras },
  leiturasEquipe: { perfis: ['admin', 'lider'], telas: ['minhas', 'corrigir'], fn: acaoLeiturasEquipe },
  corrigirLeitura: { perfis: ['admin', 'lider'], telas: ['corrigir'], fn: acaoCorrigirLeitura },

  // Painel
  painelOpcoes: { perfis: ['admin', 'lider'], telas: T_PAINEL, fn: acaoPainelOpcoes },
  painelDados: { perfis: ['admin', 'lider'], telas: T_PAINEL, fn: acaoPainelDados },
  lerConfig: { fn: () => Object.assign({ permitir_multiplas_equipes: permitirMultiplas() }, regraPontos()) },
  salvarConfig: { perfis: ['admin'], telas: ['config'], fn: acaoSalvarConfig },
  existentes967: { perfis: ['admin'], telas: ['importacoes'], fn: acaoExistentes967 },
  importar967: { perfis: ['admin'], telas: ['importacoes'], fn: acaoImportar967 },

  // Administração (contas: só o administrador)
  adminListar: { perfis: ['admin'], telas: ['equipes', 'eq-hist'].concat(T_QUADRO), fn: acaoAdminListar },
  criarUsuario: { perfis: ['admin'], fn: acaoCriarUsuario },
  criarUsuariosEmLote: { perfis: ['admin'], fn: acaoCriarUsuariosEmLote },
  atualizarUsuario: { perfis: ['admin'], fn: acaoAtualizarUsuario },
  salvarEquipe: { perfis: ['admin'], telas: ['equipes'], fn: acaoSalvarEquipe },
  moverUsuario: { perfis: ['admin'], telas: ['equipes', 'cfg'], fn: acaoMoverUsuario },
  removerUsuario: { perfis: ['admin'], telas: ['equipes', 'cfg'], fn: acaoRemoverUsuario },
  desativarEquipe: { perfis: ['admin'], telas: ['equipes'], fn: acaoDesativarEquipe },
  reativarEquipe: { perfis: ['admin'], telas: ['equipes'], fn: acaoReativarEquipe },

  // Acessos: contas e o que cada uma pode abrir (só o administrador)
  acessosDados: { perfis: ['admin'], fn: acaoAcessosDados },
  acessosSalvar: { perfis: ['admin'], fn: acaoAcessosSalvar },

  // Quadro da Expedição
  expedicaoDados: { perfis: ['admin'], telas: T_QUADRO, fn: acaoExpedicaoDados },
  expedicaoImportar: { perfis: ['admin'], telas: ['cfg'], fn: acaoExpedicaoImportar },
  expedicaoSalvar: { perfis: ['admin'], telas: T_QUADRO, fn: acaoExpedicaoSalvar },
  expedicaoSalvarColaborador: { perfis: ['admin'], telas: ['cfg'], fn: acaoExpedicaoSalvarColaborador },
  expedicaoExcluirColaborador: { perfis: ['admin'], telas: ['cfg'], fn: acaoExpedicaoExcluirColaborador },
  expedicaoVincularConta: { perfis: ['admin'], fn: acaoExpedicaoVincularConta },
  expedicaoSalvarDia: { perfis: ['admin'], telas: ['att'], fn: acaoExpedicaoSalvarDia },
  expedicaoLimparHistorico: { perfis: ['admin'], telas: ['hist'], fn: acaoExpedicaoLimparHistorico },

  // Patrimônio (coletores e termos de responsabilidade)
  patrimonioDados: { perfis: ['admin'], telas: ['coletores', 'termos'], fn: acaoPatrimonioDados },
  patrimonioTermo: { perfis: ['admin'], telas: ['coletores', 'termos'], fn: acaoPatrimonioTermo },
  patrimonioSalvarItem: { perfis: ['admin'], telas: ['coletores'], fn: acaoPatrimonioSalvarItem },
  patrimonioEntregar: { perfis: ['admin'], telas: ['coletores'], fn: acaoPatrimonioEntregar },
  patrimonioDevolver: { perfis: ['admin'], telas: ['coletores'], fn: acaoPatrimonioDevolver },
  patrimonioAssinar: { perfis: ['admin'], telas: ['coletores', 'termos'], fn: acaoPatrimonioAssinar },
  patrimonioSalvarModelo: { perfis: ['admin'], telas: ['termos'], fn: acaoPatrimonioSalvarModelo },
  patrimonioInventarios: { perfis: ['admin'], telas: ['inventario'], fn: acaoPatrimonioInventarios },
  patrimonioInventario: { perfis: ['admin'], telas: ['inventario'], fn: acaoPatrimonioInventario },
  patrimonioInventarioAbrir: { perfis: ['admin'], telas: ['inventario'], fn: acaoPatrimonioInventarioAbrir },
  patrimonioInventarioContar: { perfis: ['admin'], telas: ['inventario'], fn: acaoPatrimonioInventarioContar },
  patrimonioInventarioDesfazer: { perfis: ['admin'], telas: ['inventario'], fn: acaoPatrimonioInventarioDesfazer },
  patrimonioInventarioJustificar: { perfis: ['admin'], telas: ['inventario'], fn: acaoPatrimonioInventarioJustificar },
  patrimonioInventarioConcluir: { perfis: ['admin'], telas: ['inventario'], fn: acaoPatrimonioInventarioConcluir },
  patrimonioInventarioCancelar: { perfis: ['admin'], telas: ['inventario'], fn: acaoPatrimonioInventarioCancelar },

  // Paletes (etiquetas, captura pela transpaleteira e pontos)
  palCarregamentos: { perfis: ['admin', 'lider'], telas: ['pal-etiquetas'], fn: acaoPalCarregamentos },
  palGerar: { perfis: ['admin', 'lider'], telas: ['pal-etiquetas'], fn: acaoPalGerar },
  palSequencias: { perfis: ['admin', 'lider'], telas: ['pal-etiquetas', 'pal-sequencias'], fn: acaoPalSequencias },
  palSequencia: { perfis: ['admin', 'lider'], telas: ['pal-etiquetas', 'pal-sequencias'], fn: acaoPalSequencia },
  palCancelar: { perfis: ['admin', 'lider'], telas: ['pal-sequencias'], fn: acaoPalCancelar },
  palEncerrar: { perfis: ['admin', 'lider'], telas: ['pal-sequencias'], fn: acaoPalEncerrar },
  palCapturar: { perfis: ['admin', 'lider', 'carregador'], telas: ['pal-capturar'], fn: acaoPalCapturar },
  palMinha: { perfis: ['admin', 'lider', 'carregador'], telas: ['pal-capturar'], fn: acaoPalMinha },
  palPontuacao: { perfis: ['admin', 'lider'], telas: ['pal-pontos', 'pal-config'], fn: acaoPalPontuacao },
  palSalvarConfig: { perfis: ['admin'], telas: ['pal-config'], fn: acaoPalSalvarConfig },
  palEtiqueta: { perfis: ['admin', 'lider'], telas: ['pal-etiquetas', 'pal-sequencias', 'pal-config'], fn: acaoPalEtiqueta },
  palSalvarEtiqueta: { perfis: ['admin'], telas: ['pal-config'], fn: acaoPalSalvarEtiqueta },

  // Avisos da chamada
  avisosDados: { perfis: ['admin'], telas: ['att'], fn: acaoAvisosDados },
  avisosSalvar: { perfis: ['admin'], telas: ['att'], fn: acaoAvisosSalvar },
  avisosInscrever: { perfis: ['admin'], telas: ['att'], fn: acaoAvisosInscrever },
  avisosTestar: { perfis: ['admin'], telas: ['att'], fn: acaoAvisosTestar },
  avisosRemover: { fn: acaoAvisosRemover },

  // Painel de conferência
  conferenciaDados: { perfis: ['admin'], telas: T_CONF, fn: acaoConferenciaDados },
  conferenciaSalvar: { perfis: ['admin'], telas: T_CONF, fn: acaoConferenciaSalvar },
};

// =====================================================================
// ACESSO ÀS PLANILHAS (todas as células como texto)
// =====================================================================

let _tabelas = {}; // leitura em memória durante uma requisição
const _cabecalhoConferido = {};

function aba(nome) {
  const planilha = SpreadsheetApp.getActive();
  let sh = planilha.getSheetByName(nome);
  // Versão nova do código com aba nova: cria as abas que faltam sozinha
  if (!sh && planilha.getSheetByName('Usuarios')) {
    prepararPlanilha();
    sh = planilha.getSheetByName(nome);
  }
  if (!sh) throw new ErroApp('NAO_INSTALADO', 'A planilha ainda não foi preparada. Rode a função "instalar" no Apps Script.');
  // Coluna nova no fim de uma aba que já existe: escreve o cabeçalho que falta
  if (!_cabecalhoConferido[nome]) {
    _cabecalhoConferido[nome] = true;
    const cab = TABELAS[nome];
    if (cab && sh.getLastColumn() < cab.length) sh.getRange(1, 1, 1, cab.length).setValues([cab]).setFontWeight('bold');
  }
  return sh;
}

function texto(v) {
  if (v instanceof Date) return v.toISOString();
  return v === null || v === undefined ? '' : String(v);
}

function paraObjeto(nome, valores, linha) {
  const o = { _linha: linha };
  TABELAS[nome].forEach((c, j) => { o[c] = texto(valores[j]); });
  return o;
}

function paraLinha(nome, o) {
  return TABELAS[nome].map((c) => (o[c] === undefined || o[c] === null ? '' : String(o[c])));
}

/** Tabela inteira (use só nas tabelas pequenas). */
function ler(nome) {
  if (_tabelas[nome]) return _tabelas[nome];
  const sh = aba(nome);
  const n = sh.getLastRow() - 1;
  const vals = n > 0 ? sh.getRange(2, 1, n, TABELAS[nome].length).getValues() : [];
  _tabelas[nome] = vals.map((v, i) => paraObjeto(nome, v, i + 2));
  return _tabelas[nome];
}

function inserir(nome, objs) {
  if (!objs.length) return;
  const sh = aba(nome);
  const ncol = TABELAS[nome].length;
  const ini = sh.getLastRow() + 1;
  const ult = ini + objs.length - 1;
  if (ult > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), ult - sh.getMaxRows() + 500);
  sh.getRange(ini, 1, objs.length, ncol).setNumberFormat('@').setValues(objs.map((o) => paraLinha(nome, o)));
  objs.forEach((o, i) => { o._linha = ini + i; });
  delete _tabelas[nome];
}

function atualizar(nome, o) {
  aba(nome).getRange(o._linha, 1, 1, TABELAS[nome].length).setNumberFormat('@').setValues([paraLinha(nome, o)]);
  delete _tabelas[nome];
}

/** Regrava várias linhas já existentes (todas vindas de ler()) de uma vez. */
function regravar(nome, objs) {
  if (!objs.length) return;
  const sh = aba(nome);
  const min = Math.min.apply(null, objs.map((o) => o._linha));
  const max = Math.max.apply(null, objs.map((o) => o._linha));
  const bloco = ler(nome).filter((o) => o._linha >= min && o._linha <= max);
  const novos = {};
  objs.forEach((o) => { novos[o._linha] = o; });
  sh.getRange(min, 1, max - min + 1, TABELAS[nome].length).setNumberFormat('@')
    .setValues(bloco.map((o) => paraLinha(nome, novos[o._linha] || o)));
  delete _tabelas[nome];
}

/** Troca todas as linhas da tabela: grava primeiro e só depois limpa as que sobraram. */
function substituirTabela(nome, objs) {
  const sh = aba(nome);
  const ncol = TABELAS[nome].length;
  const antes = Math.max(0, sh.getLastRow() - 1);
  if (objs.length) {
    const ult = objs.length + 1;
    if (ult > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), ult - sh.getMaxRows() + 500);
    sh.getRange(2, 1, objs.length, ncol).setNumberFormat('@').setValues(objs.map((o) => paraLinha(nome, o)));
  }
  if (antes > objs.length) sh.getRange(objs.length + 2, 1, antes - objs.length, ncol).clearContent();
  delete _tabelas[nome];
}

/** Linhas em que `campo` é exatamente `valor` (busca rápida, sem ler a tabela toda). */
function buscar(nome, campo, valor) {
  const sh = aba(nome);
  const n = sh.getLastRow() - 1;
  if (n < 1 || valor === '' || valor === null || valor === undefined) return [];
  const col = TABELAS[nome].indexOf(campo) + 1;
  const achados = sh.getRange(2, col, n, 1).createTextFinder(String(valor)).matchEntireCell(true).findAll();
  if (!achados.length) return [];
  const linhas = achados.map((r) => r.getRow());
  const min = Math.min.apply(null, linhas);
  const max = Math.max.apply(null, linhas);
  const vals = sh.getRange(min, 1, max - min + 1, TABELAS[nome].length).getValues();
  const quero = {};
  linhas.forEach((l) => { quero[l] = true; });
  const out = [];
  vals.forEach((v, i) => { if (quero[min + i]) out.push(paraObjeto(nome, v, min + i)); });
  return out;
}

/**
 * Leituras com lido_em em [ini, fim). As linhas entram em ordem de chegada,
 * então lê de baixo para cima e para quando chega antes de (ini − 7 dias),
 * o atraso máximo aceito para leituras feitas offline.
 */
function leiturasEntre(ini, fim) {
  const sh = aba('Leituras');
  const ncol = TABELAS.Leituras.length;
  const colRecebido = TABELAS.Leituras.indexOf('recebido_em');
  const limite = new Date(new Date(ini).getTime() - 8 * 86400000).toISOString();
  const out = [];
  const BLOCO = 3000;
  let fimBloco = sh.getLastRow();
  while (fimBloco >= 2) {
    const iniBloco = Math.max(2, fimBloco - BLOCO + 1);
    const vals = sh.getRange(iniBloco, 1, fimBloco - iniBloco + 1, ncol).getValues();
    for (let i = vals.length - 1; i >= 0; i--) {
      const o = paraObjeto('Leituras', vals[i], iniBloco + i);
      if (o.lido_em >= ini && o.lido_em < fim) out.push(o);
    }
    if (texto(vals[0][colRecebido]) < limite) break;
    fimBloco = iniBloco - 1;
  }
  return out.sort((a, b) => (a.lido_em < b.lido_em ? -1 : a.lido_em > b.lido_em ? 1 : 0));
}

/** Uma coluna inteira (rápido mesmo com muitas linhas). */
function coluna(nome, campo) {
  const sh = aba(nome);
  const n = sh.getLastRow() - 1;
  if (n < 1) return [];
  return sh.getRange(2, TABELAS[nome].indexOf(campo) + 1, n, 1).getValues().map((v) => texto(v[0]));
}

function comTrava(fn) {
  const trava = LockService.getScriptLock();
  if (!trava.tryLock(25000)) throw new ErroApp('OCUPADO', 'Servidor ocupado. Tente de novo em alguns segundos.');
  try { return fn(); } finally { trava.releaseLock(); }
}

const agoraISO = () => new Date().toISOString();
const uuid = () => Utilities.getUuid();
const sim = (v) => v === SIM;

// =====================================================================
// LOGIN E SESSÕES
// =====================================================================

function sha256(s) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8));
}

function hashSenha(senha, sal) {
  let h = sal + '|' + senha;
  for (let i = 0; i < 300; i++) h = sha256(h + '|' + sal);
  return h;
}

function perfilPublico(u) {
  return { id: u.id, login: u.login, nome: u.nome, perfil: u.perfil, ativo: sim(u.ativo), telas: telasDe(u) };
}

function acaoLogin(d) {
  const login = String(d.login || '').trim().toLowerCase();
  const senha = String(d.senha || '');
  const cache = CacheService.getScriptCache();
  const chave = 'falhas:' + login;
  const falhas = Number(cache.get(chave) || 0);
  if (falhas >= MAX_TENTATIVAS_LOGIN) {
    throw new ErroApp('MUITAS_TENTATIVAS', 'Muitas tentativas erradas. Aguarde 5 minutos e tente de novo.');
  }
  const u = ler('Usuarios').find((x) => x.login === login);
  if (!u || !senha || hashSenha(senha, u.sal) !== u.senha_hash) {
    cache.put(chave, String(falhas + 1), 300);
    throw new ErroApp('LOGIN_INVALIDO', 'Usuário ou senha incorretos.');
  }
  if (!sim(u.ativo)) throw new ErroApp('USUARIO_INATIVO', 'Usuário desativado. Procure o administrador.');
  cache.remove(chave);

  const token = uuid() + '-' + uuid();
  const agora = new Date();
  inserir('Sessoes', [{
    token_hash: sha256(token),
    usuario_id: u.id,
    criado_em: agora.toISOString(),
    expira_em: new Date(agora.getTime() + DIAS_SESSAO * 86400000).toISOString(),
  }]);
  return { token: token, perfil: perfilPublico(u) };
}

function autenticar(token, acao) {
  if (!token) throw new ErroApp('SESSAO_INVALIDA', 'Sessão expirada. Entre novamente.');
  const th = sha256(String(token));
  const cache = CacheService.getScriptCache();
  let uid = cache.get('sessao:' + th);
  if (!uid) {
    const s = buscar('Sessoes', 'token_hash', th)[0];
    if (!s || s.expira_em < agoraISO()) throw new ErroApp('SESSAO_INVALIDA', 'Sessão expirada. Entre novamente.');
    uid = s.usuario_id;
    cache.put('sessao:' + th, uid, 21600);
  }
  const u = ler('Usuarios').find((x) => x.id === uid);
  if (!u || !sim(u.ativo)) {
    cache.remove('sessao:' + th);
    throw new ErroApp('USUARIO_INATIVO', 'Seu usuário foi desativado. Procure o administrador.');
  }
  if (!podeUsar(u, acao)) throw new ErroApp('ACESSO_NEGADO', 'Você não tem permissão para esta ação.');
  u._tokenHash = th;
  return u;
}

/** Telas escolhidas para a conta na tela Acessos (null = padrão do perfil). */
function telasDe(u) {
  const t = String(u.telas || '').split(',').map((x) => x.trim()).filter(Boolean);
  return t.length ? t : null;
}

/**
 * Administrador: o que o perfil dele permite. Demais contas: se o administrador
 * escolheu as telas, vale a escolha; se não, vale o perfil.
 */
function podeUsar(u, acao) {
  if (!acao.perfis) return true;
  const telas = u.perfil === 'admin' ? null : telasDe(u);
  if (telas) return (acao.telas || []).some((t) => telas.indexOf(t) >= 0);
  return acao.perfis.indexOf(u.perfil) >= 0;
}

function acaoSair(d, u) {
  encerrarSessoes((s) => s.token_hash === u._tokenHash);
  return true;
}

/** Expira as sessões que passam no filtro (troca de senha, sair). */
function encerrarSessoes(filtro) {
  const agora = agoraISO();
  const cache = CacheService.getScriptCache();
  const alvo = ler('Sessoes').filter((s) => s.expira_em > agora && filtro(s));
  alvo.forEach((s) => { s.expira_em = agora; cache.remove('sessao:' + s.token_hash); });
  regravar('Sessoes', alvo);
}

// =====================================================================
// EQUIPES (regras usadas por várias ações)
// =====================================================================

function equipePorId(id) {
  return ler('Equipes').find((e) => e.id === id) || null;
}

function vinculoAtivo(usuarioId) {
  return ler('Membros').find((m) => m.usuario_id === usuarioId && !m.fim) || null;
}

/** Equipe em que o usuário estava no momento `quando` (pelo histórico). */
function equipeNoMomento(usuarioId, quando) {
  const meus = ler('Membros').filter((m) => m.usuario_id === usuarioId);
  const naHora = meus
    .filter((m) => m.inicio <= quando && (!m.fim || m.fim > quando))
    .sort((a, b) => (a.inicio < b.inicio ? 1 : -1))[0];
  // Tolerância a relógio do celular errado: usa a equipe atual
  const v = naHora || meus.find((m) => !m.fim);
  return v ? v.equipe_id : null;
}

/** Equipes que o usuário lidera (ativas ou não, como no histórico). */
function equipesLideradas(u) {
  return ler('Equipes').filter((e) => e.lider_id === u.id);
}

function podeVerEquipe(u, equipeId) {
  return u.perfil === 'admin' || equipesLideradas(u).some((e) => e.id === equipeId);
}

function permitirMultiplas() {
  const c = ler('Config').find((x) => x.chave === 'permitir_multiplas_equipes');
  return !!c && c.valor === 'true';
}

function nomeEquipeAtual(id, reserva) {
  const e = equipePorId(id);
  return e ? e.nome : reserva || '';
}

/** Primeira leitura (não cancelada) do carregamento feita por OUTRA equipe. */
function outraEquipeNoCarregamento(carregamento, equipeId, ignorarId) {
  return buscar('Leituras', 'carregamento', carregamento)
    .filter((l) => !sim(l.cancelada) && l.equipe_id !== equipeId && l.id !== ignorarId)
    .sort((a, b) => (a.lido_em < b.lido_em ? -1 : 1))[0] || null;
}

// =====================================================================
// LEITURAS
// =====================================================================

const RE_NUM20 = /^\d{1,20}$/;
const RE_NUM10 = /^\d{1,10}$/;
const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function leituraPublica(l) {
  const usuarios = ler('Usuarios');
  const us = usuarios.find((x) => x.id === l.usuario_id);
  return {
    id: l.id, carregamento: l.carregamento, box: l.box, transacao: l.transacao,
    usuario_id: l.usuario_id, usuario_nome: us ? us.nome : l.usuario_nome, usuario_login: us ? us.login : '',
    equipe_id: l.equipe_id, equipe_nome: nomeEquipeAtual(l.equipe_id, l.equipe_nome),
    lido_em: l.lido_em, primeira_do_carregamento: sim(l.primeira_do_carregamento), aviso: l.aviso || null,
    cancelada: sim(l.cancelada), motivo_cancelamento: l.motivo_cancelamento || null, corrigido_em: l.corrigido_em || null,
    lancamento_id: l.lancamento_id || null,
  };
}

function acaoMinhaEquipe(d, u) {
  const v = vinculoAtivo(u.id);
  const e = v && equipePorId(v.equipe_id);
  return {
    equipe: e && sim(e.ativa) ? { id: e.id, nome: e.nome } : null,
    lideradas: equipesLideradas(u).filter((x) => sim(x.ativa))
      .map((x) => ({ id: x.id, nome: x.nome }))
      .sort((a, b) => a.nome.localeCompare(b.nome)),
  };
}

function validarLeitura(d) {
  const l = {
    carregamento: String(d.carregamento || '').trim(),
    box: String(d.box || '').trim(),
    transacao: String(d.transacao || '').trim(),
  };
  if (!RE_NUM20.test(l.carregamento) || !RE_NUM10.test(l.box) || !RE_NUM20.test(l.transacao)) {
    throw new ErroApp('FORMATO_INVALIDO', 'Formato esperado: carregamento|box|transação (somente números).');
  }
  return l;
}

/** Hora informada pelo celular (vale para leituras feitas offline), com limites. */
function horaDoCelular(valor, agora) {
  let t = valor ? new Date(valor) : agora;
  if (isNaN(t.getTime()) || t.getTime() > agora.getTime() + 10 * 60000) t = agora;
  if (t.getTime() < agora.getTime() - 7 * 86400000) {
    throw new ErroApp('LEITURA_ANTIGA', 'Leituras com mais de 7 dias não podem ser enviadas.');
  }
  return t;
}

/** Destino do carregamento na 967 (para mostrar a cidade na hora da leitura). */
function destino967(carregamento) {
  const c = buscar('Carregamentos967', 'numero', carregamento)[0];
  return c ? c.destino || null : null;
}

/**
 * Confere uma leitura SEM gravar, para avisar na hora enquanto o lançamento
 * está aberto. A conferência que vale é a do registrarLancamento.
 */
function acaoConferirLeitura(d, u) {
  const l = validarLeitura(d);
  const equipeId = equipeNoMomento(u.id, agoraISO());
  if (!equipeId) throw new ErroApp('SEM_EQUIPE', 'Você não está em nenhuma equipe. Procure o administrador.');
  const doCarregamento = buscar('Leituras', 'carregamento', l.carregamento).filter((x) => !sim(x.cancelada));
  if (doCarregamento.some((x) => x.equipe_id === equipeId)) {
    throw new ErroApp('CARREGAMENTO_DUPLICADO', 'O carregamento ' + l.carregamento + ' já foi lançado anteriormente.');
  }
  const outra = doCarregamento.filter((x) => x.equipe_id !== equipeId)
    .sort((a, b) => (a.lido_em < b.lido_em ? -1 : 1))[0];
  let aviso = null;
  if (outra) {
    const nomeOutra = nomeEquipeAtual(outra.equipe_id, outra.equipe_nome);
    if (!permitirMultiplas()) throw new ErroApp('OUTRA_EQUIPE', 'Carregamento já iniciado pela ' + nomeOutra + '.', nomeOutra);
    aviso = 'OUTRA_EQUIPE:' + nomeOutra;
  }
  return {
    aviso: aviso,
    destino: destino967(l.carregamento),
  };
}

function lancamentoPublico(l) {
  const us = ler('Usuarios').find((x) => x.id === l.usuario_id);
  return {
    id: l.id, usuario_id: l.usuario_id, usuario_nome: us ? us.nome : l.usuario_nome,
    equipe_id: l.equipe_id, equipe_nome: nomeEquipeAtual(l.equipe_id, l.equipe_nome),
    iniciado_em: l.iniciado_em, salvo_em: l.salvo_em, qtd_leituras: Number(l.qtd_leituras || 0),
  };
}

/**
 * Salva um lançamento (um caminhão) com todas as leituras de uma vez.
 * Tudo ou nada: se alguma leitura for recusada, nada é gravado e a resposta
 * lista as recusadas, para o carregador tirar e salvar de novo.
 */
function acaoRegistrarLancamento(d, u) {
  const id = String(d.id || '').trim().toLowerCase();
  if (!RE_UUID.test(id)) throw new ErroApp('FORMATO_INVALIDO', 'Identificador do lançamento inválido.');
  const lista = (d.leituras || []).slice().sort((a, b) => (String(a.lido_em) < String(b.lido_em) ? -1 : 1));
  if (!lista.length) throw new ErroApp('DADOS_INVALIDOS', 'O lançamento não tem leituras.');
  if (lista.length > 3000) throw new ErroApp('DADOS_INVALIDOS', 'Lançamento grande demais (máximo 3.000 leituras).');
  const agora = new Date();

  return comTrava(() => {
    // Reenvio de um lançamento que já chegou (resposta perdida com sinal fraco)
    const ja = buscar('Lancamentos', 'id', id)[0];
    if (ja) return { lancamento: lancamentoPublico(ja), leituras: buscar('Leituras', 'lancamento_id', id).map(leituraPublica) };

    const inicio = horaDoCelular(lista[0].lido_em, agora);
    const equipeId = equipeNoMomento(u.id, inicio.toISOString());
    if (!equipeId) throw new ErroApp('SEM_EQUIPE', 'Você não está em nenhuma equipe. Procure o administrador.');
    const nomeEquipe = nomeEquipeAtual(equipeId);
    const multiplas = permitirMultiplas();

    // Uma leitura de colunas inteiras é bem mais rápida que uma busca por leitura
    const colCarregamento = coluna('Leituras', 'carregamento');
    const colEquipe = coluna('Leituras', 'equipe_id');
    const colNomeEquipe = coluna('Leituras', 'equipe_nome');
    const colLido = coluna('Leituras', 'lido_em');
    const colCancelada = coluna('Leituras', 'cancelada');
    const noLote = {};
    lista.forEach((x) => { noLote[String(x.carregamento || '').trim()] = true; });
    const carregamentos = {}; // número → { outra: nome da 1ª outra equipe, daEquipe: já tem leitura desta equipe }
    colCarregamento.forEach((c, i) => {
      if (colCancelada[i] === SIM || !noLote[c]) return;
      const info = carregamentos[c] || (carregamentos[c] = { outra: null, outraEm: '', daEquipe: false });
      if (colEquipe[i] === equipeId) info.daEquipe = true;
      else if (!info.outra || colLido[i] < info.outraEm) {
        info.outra = nomeEquipeAtual(colEquipe[i], colNomeEquipe[i]);
        info.outraEm = colLido[i];
      }
    });

    const erros = [];
    const leituras = [];
    const noLancamento = {};
    lista.forEach((x) => {
      const falha = (codigo, msg) => erros.push({ client_id: x.client_id, carregamento: x.carregamento, erro: codigo, msg: msg });
      let l;
      let lido;
      try {
        l = validarLeitura(x);
        lido = horaDoCelular(x.lido_em, agora);
      } catch (e) {
        return falha(e.codigo, e.message);
      }
      const cid = String(x.client_id || '').trim().toLowerCase();
      if (!RE_UUID.test(cid)) return falha('FORMATO_INVALIDO', 'Identificador da leitura inválido.');
      if (noLancamento[l.carregamento]) return falha('CARREGAMENTO_DUPLICADO', 'Carregamento lido duas vezes neste lançamento.');
      noLancamento[l.carregamento] = true;
      const info = carregamentos[l.carregamento] || (carregamentos[l.carregamento] = { outra: null, daEquipe: false });
      if (info.daEquipe) return falha('CARREGAMENTO_DUPLICADO', 'Já lançado anteriormente.');
      let aviso = '';
      if (info.outra) {
        if (!multiplas) return falha('OUTRA_EQUIPE', 'Carregamento ' + l.carregamento + ' já iniciado pela ' + info.outra + '.');
        aviso = 'OUTRA_EQUIPE:' + info.outra;
      }
      leituras.push({
        id: cid, carregamento: l.carregamento, box: l.box, transacao: l.transacao,
        usuario_id: u.id, usuario_nome: u.nome, equipe_id: equipeId, equipe_nome: nomeEquipe,
        lido_em: lido.toISOString(), recebido_em: agora.toISOString(),
        primeira_do_carregamento: SIM,
        aviso: aviso, cancelada: NAO, lancamento_id: id,
      });
    });
    if (erros.length) {
      throw new ErroApp('LANCAMENTO_RECUSADO', erros.length + ' leitura(s) recusada(s). Tire essas leituras e salve de novo.', erros);
    }

    let salvo = horaDoCelular(d.salvo_em, agora).toISOString();
    const ultima = leituras[leituras.length - 1].lido_em;
    if (salvo < ultima) salvo = ultima;
    const ordem = [];
    leituras.forEach((l) => { if (ordem.indexOf(l.carregamento) < 0) ordem.push(l.carregamento); });
    const lanc = {
      id: id, usuario_id: u.id, usuario_nome: u.nome, equipe_id: equipeId, equipe_nome: nomeEquipe,
      iniciado_em: leituras[0].lido_em, salvo_em: salvo, recebido_em: agora.toISOString(),
      qtd_leituras: String(leituras.length), carregamentos: ordem.join(', '),
    };
    inserir('Leituras', leituras);
    inserir('Lancamentos', [lanc]);
    return { lancamento: lancamentoPublico(lanc), leituras: leituras.map(leituraPublica) };
  });
}

function intervalo(d) {
  const ini = new Date(d.ini);
  const fim = new Date(d.fim);
  if (isNaN(ini.getTime()) || isNaN(fim.getTime()) || fim <= ini) throw new ErroApp('PERIODO_INVALIDO', 'Período inválido.');
  if (fim.getTime() - ini.getTime() > 400 * 86400000) throw new ErroApp('PERIODO_INVALIDO', 'Escolha um período de até 1 ano.');
  return [ini.toISOString(), fim.toISOString()];
}

/** Leituras da equipe atual da pessoa: o que um lança aparece para todos. */
function acaoMinhasLeituras(d, u) {
  const [ini, fim] = intervalo(d);
  const v = vinculoAtivo(u.id);
  return leiturasEntre(ini, fim).filter((l) => (v ? l.equipe_id === v.equipe_id : l.usuario_id === u.id))
    .reverse().map(leituraPublica);
}

function acaoLeiturasEquipe(d, u) {
  if (!podeVerEquipe(u, d.equipe_id)) throw new ErroApp('ACESSO_NEGADO', 'Você não tem permissão para ver esta equipe.');
  const [ini, fim] = intervalo(d);
  return leiturasEntre(ini, fim).filter((l) => l.equipe_id === d.equipe_id).reverse().map(leituraPublica);
}

/** Líder corrige carregamento/box ou cancela (com motivo). Nada é apagado. */
function acaoCorrigirLeitura(d, u) {
  return comTrava(() => {
    const l = buscar('Leituras', 'id', String(d.id || ''))[0];
    if (!l) throw new ErroApp('NAO_ENCONTRADO', 'Leitura não encontrada.');
    if (!podeVerEquipe(u, l.equipe_id)) throw new ErroApp('ACESSO_NEGADO', 'Só o líder da equipe pode alterar esta leitura.');
    if (sim(l.cancelada)) throw new ErroApp('JA_CANCELADA', 'Esta leitura já foi cancelada.');

    if (d.cancelar) {
      const motivo = String(d.motivo || '').trim();
      if (!motivo) throw new ErroApp('MOTIVO_OBRIGATORIO', 'Informe o motivo do cancelamento.');
      l.cancelada = SIM;
      l.motivo_cancelamento = motivo.slice(0, 300);
    } else {
      const carregamento = String(d.carregamento || '').trim();
      const box = String(d.box || '').trim();
      if (!RE_NUM20.test(carregamento) || !RE_NUM10.test(box)) throw new ErroApp('FORMATO_INVALIDO', 'Carregamento e box devem ter só números.');
      if (carregamento !== l.carregamento && buscar('Leituras', 'carregamento', carregamento)
        .some((x) => !sim(x.cancelada) && x.equipe_id === l.equipe_id)) {
        throw new ErroApp('CARREGAMENTO_DUPLICADO', 'O carregamento ' + carregamento + ' já foi lançado anteriormente.');
      }
      if (carregamento !== l.carregamento && !permitirMultiplas()) {
        const outra = outraEquipeNoCarregamento(carregamento, l.equipe_id, l.id);
        if (outra) {
          const nome = nomeEquipeAtual(outra.equipe_id, outra.equipe_nome);
          throw new ErroApp('OUTRA_EQUIPE', 'Carregamento já iniciado pela ' + nome + '.', nome);
        }
      }
      l.carregamento = carregamento;
      l.box = box;
    }
    l.corrigido_por = u.id;
    l.corrigido_em = agoraISO();
    atualizar('Leituras', l);
    return leituraPublica(l);
  });
}

// =====================================================================
// PAINEL
// =====================================================================

function acaoPainelOpcoes(d, u) {
  const admin = u.perfil === 'admin';
  const equipes = (admin ? ler('Equipes') : equipesLideradas(u))
    .map((e) => ({ id: e.id, nome: e.nome, ativa: sim(e.ativa) }))
    .sort((a, b) => a.nome.localeCompare(b.nome));
  let usuarios = ler('Usuarios');
  if (!admin) {
    const minhas = {};
    equipes.forEach((e) => { minhas[e.id] = true; });
    const ids = {};
    ler('Membros').forEach((m) => { if (minhas[m.equipe_id]) ids[m.usuario_id] = true; });
    usuarios = usuarios.filter((x) => ids[x.id]);
  }
  return {
    equipes: equipes,
    usuarios: usuarios.filter((x) => x.perfil !== 'admin').map((x) => ({ id: x.id, nome: x.nome })).sort((a, b) => a.nome.localeCompare(b.nome)),
  };
}

function registro967(c) {
  return { numero: c.numero, destino: c.destino, rota: c.rota, peso: c.peso === '' ? null : Number(c.peso), data_ref: c.data_ref || null };
}

function acaoPainelDados(d, u) {
  const admin = u.perfil === 'admin';
  const [ini, fim] = intervalo(d);
  const minhas = {};
  if (!admin) equipesLideradas(u).forEach((e) => { minhas[e.id] = true; });

  // Quem estava em cada equipe: a produção da equipe conta para todos eles
  const pessoas = {};
  ler('Usuarios').forEach((x) => { pessoas[x.id] = x; });
  const membros = ler('Membros').filter((m) => (admin || minhas[m.equipe_id])
    && pessoas[m.usuario_id] && pessoas[m.usuario_id].perfil !== 'admin');
  const contaPara = (usuarioId, l) => l.usuario_id === usuarioId || membros.some((m) => m.usuario_id === usuarioId
    && m.equipe_id === l.equipe_id && m.inicio <= l.lido_em && (!m.fim || m.fim > l.lido_em));

  const leituras = leiturasEntre(ini, fim).filter((l) => !sim(l.cancelada)
    && (admin || minhas[l.equipe_id])
    && (!d.equipe || l.equipe_id === d.equipe)
    && (!d.usuario || contaPara(d.usuario, l))
    && (!d.carregamento || l.carregamento === d.carregamento)).map(leituraPublica);

  const lidos = {};
  leituras.forEach((l) => { lidos[l.carregamento] = true; });
  const todos967 = ler('Carregamentos967');
  const c967 = todos967.filter((c) => lidos[c.numero]).map(registro967);

  // Carregamentos da 967 que ninguém lançou (só Admin, sem filtro de equipe/usuário)
  let naoLancados = null;
  if (admin && !d.equipe && !d.usuario) {
    const comLeitura = {};
    const carregs = coluna('Leituras', 'carregamento');
    const canc = coluna('Leituras', 'cancelada');
    carregs.forEach((c, i) => { if (canc[i] !== SIM) comLeitura[c] = true; });
    naoLancados = todos967.filter((c) => c.data_ref >= d.dataIni && c.data_ref <= d.dataFim
      && !comLeitura[c.numero] && (!d.carregamento || c.numero === d.carregamento))
      .map(registro967).sort((a, b) => (a.numero < b.numero ? -1 : 1));
  }
  // Lançamentos do período (sem filtro de usuário/carregamento: o tempo entre
  // um lançamento e outro da equipe precisa da sequência completa)
  const lancamentos = ler('Lancamentos').filter((l) => l.salvo_em >= ini && l.salvo_em < fim
    && (admin || minhas[l.equipe_id]) && (!d.equipe || l.equipe_id === d.equipe)).map(lancamentoPublico);

  return {
    leituras: leituras, c967: c967, naoLancados: naoLancados, lancamentos: lancamentos,
    membros: membros.map((m) => ({
      usuario_id: m.usuario_id, usuario_nome: pessoas[m.usuario_id].nome, usuario_login: pessoas[m.usuario_id].login,
      equipe_id: m.equipe_id, inicio: m.inicio, fim: m.fim || null,
    })),
    admins: Object.keys(pessoas).filter((id) => pessoas[id].perfil === 'admin'),
  };
}

// Pontos da Expedição (mesma regra do SQL do auxiliar de embarque, sem retrabalho):
// unidades = parte inteira de (peso / kg por unidade); pontos = parte inteira de
// (unidades × pontos por unidade); valor = pontos × valor do ponto.
const REGRA_PONTOS = { prod_kg_unidade: 5000, prod_pontos_unidade: 1.2, prod_valor_ponto: 0 };

function regraPontos() {
  const cfg = {};
  ler('Config').forEach((c) => { cfg[c.chave] = c.valor; });
  const r = {};
  Object.keys(REGRA_PONTOS).forEach((k) => {
    const v = Number(cfg[k]);
    r[k] = cfg[k] !== undefined && cfg[k] !== '' && isFinite(v) ? v : REGRA_PONTOS[k];
  });
  return r;
}

function gravarConfig(chave, valor) {
  const c = ler('Config').find((x) => x.chave === chave);
  if (c) { c.valor = valor; atualizar('Config', c); } else inserir('Config', [{ chave: chave, valor: valor }]);
}

/** Grava só o que veio: regra de leitura e/ou regra de pontos. */
function acaoSalvarConfig(d) {
  const numeros = {};
  Object.keys(REGRA_PONTOS).forEach((k) => {
    if (d[k] === undefined) return;
    const v = Number(String(d[k]).replace(',', '.'));
    const minimo = k === 'prod_valor_ponto' ? 0 : 0.0001;
    if (!isFinite(v) || v < minimo || v > 1e9) throw new ErroApp('DADOS_INVALIDOS', 'Valor inválido na regra de pontos.');
    numeros[k] = String(v);
  });
  return comTrava(() => {
    if (d.permitir_multiplas_equipes !== undefined) gravarConfig('permitir_multiplas_equipes', d.permitir_multiplas_equipes ? 'true' : 'false');
    Object.keys(numeros).forEach((k) => gravarConfig(k, numeros[k]));
    return Object.assign({ permitir_multiplas_equipes: permitirMultiplas() }, regraPontos());
  });
}

function acaoExistentes967(d) {
  const quero = {};
  (d.numeros || []).forEach((n) => { quero[String(n)] = true; });
  return coluna('Carregamentos967', 'numero').filter((n) => quero[n]);
}

/** Atualiza pelo número do carregamento, sem duplicar. Só grava os campos enviados. */
function acaoImportar967(d, u) {
  const regs = d.registros || [];
  if (!regs.length) return { novos: 0, atualizados: 0 };
  if (regs.length > 20000) throw new ErroApp('MUITOS_REGISTROS', 'Importe no máximo 20.000 carregamentos por vez.');
  return comTrava(() => {
    const porNumero = {};
    ler('Carregamentos967').forEach((c) => { porNumero[c.numero] = c; });
    const agora = agoraISO();
    const novos = [];
    const alterados = [];
    regs.forEach((r) => {
      const numero = String(r.numero || '').trim();
      if (!RE_NUM20.test(numero)) return;
      const c = porNumero[numero] || { numero: numero };
      ['destino', 'rota', 'data_ref'].forEach((k) => { if (k in r) c[k] = r[k] === null ? '' : String(r[k]).slice(0, 200); });
      if ('peso' in r) c.peso = r.peso === null || isNaN(Number(r.peso)) ? '' : String(Number(r.peso));
      c.importado_em = agora;
      c.importado_por = u.id;
      if (c._linha) alterados.push(c); else if (!porNumero[numero]) { porNumero[numero] = c; novos.push(c); }
    });
    regravar('Carregamentos967', alterados);
    inserir('Carregamentos967', novos);
    return { novos: novos.length, atualizados: alterados.length };
  });
}

// =====================================================================
// ADMINISTRAÇÃO
// =====================================================================

const RE_LOGIN = /^[a-z0-9._-]{3,40}$/;

function acaoAdminListar() {
  return {
    usuarios: ler('Usuarios').map(perfilPublico).sort((a, b) => a.nome.localeCompare(b.nome)),
    equipes: ler('Equipes').map((e) => ({ id: e.id, nome: e.nome, lider_id: e.lider_id || null, ativa: sim(e.ativa) }))
      .sort((a, b) => a.nome.localeCompare(b.nome)),
    membros: ler('Membros').map((m) => ({
      id: m.id, equipe_id: m.equipe_id, usuario_id: m.usuario_id, inicio: m.inicio, fim: m.fim || null, alterado_por: m.alterado_por || null,
    })).sort((a, b) => (a.inicio < b.inicio ? 1 : -1)),
  };
}

function validarNomePerfil(nome, perfil) {
  if (!String(nome || '').trim()) throw new ErroApp('DADOS_INVALIDOS', 'Informe o nome.');
  if (PERFIS.indexOf(perfil) < 0) throw new ErroApp('DADOS_INVALIDOS', 'Perfil inválido.');
}

function validarSenha(senha) {
  if (String(senha || '').length < 6) throw new ErroApp('DADOS_INVALIDOS', 'A senha precisa ter pelo menos 6 caracteres.');
}

/** Valida os dados e monta a linha de um usuário novo (ainda não gravada). */
function novoUsuario(d, prefixoErro) {
  const p = prefixoErro || '';
  const login = String(d.login || '').trim().toLowerCase();
  if (!RE_LOGIN.test(login)) throw new ErroApp('DADOS_INVALIDOS', p + 'Usuário inválido: use de 3 a 40 letras minúsculas, números, ponto, hífen ou sublinhado.');
  try {
    validarNomePerfil(d.nome, d.perfil);
    validarSenha(d.senha);
  } catch (e) {
    e.message = p + e.message;
    throw e;
  }
  const sal = uuid();
  return {
    id: uuid(), login: login, nome: String(d.nome).trim().slice(0, 100), perfil: d.perfil, ativo: SIM,
    senha_hash: hashSenha(String(d.senha), sal), sal: sal, criado_em: agoraISO(),
  };
}

function acaoCriarUsuario(d) {
  const u = novoUsuario(d);
  return comTrava(() => {
    if (ler('Usuarios').some((x) => x.login === u.login)) throw new ErroApp('DUPLICADO', 'Já existe um usuário com esse login.');
    inserir('Usuarios', [u]);
    return perfilPublico(u);
  });
}

/** Cadastro de vários colaboradores de uma vez. Logins que já existem são pulados. */
function acaoCriarUsuariosEmLote(d) {
  const lista = d.usuarios || [];
  if (!lista.length) throw new ErroApp('DADOS_INVALIDOS', 'Nenhum colaborador informado.');
  if (lista.length > 200) throw new ErroApp('DADOS_INVALIDOS', 'Cadastre no máximo 200 colaboradores por vez.');
  return comTrava(() => {
    const existentes = {};
    ler('Usuarios').forEach((u) => { existentes[u.login] = true; });
    const novos = [];
    const jaExistiam = [];
    lista.forEach((x, i) => {
      const login = String(x.login || '').trim().toLowerCase();
      if (existentes[login]) { jaExistiam.push(login); return; }
      const u = novoUsuario(x, 'Linha ' + (i + 1) + ': ');
      existentes[u.login] = true;
      novos.push(u);
    });
    inserir('Usuarios', novos);
    return { criados: novos.map((u) => u.login), jaExistiam: jaExistiam };
  });
}

function acaoAtualizarUsuario(d, admin) {
  return comTrava(() => {
    const u = ler('Usuarios').find((x) => x.id === d.id);
    if (!u) throw new ErroApp('NAO_ENCONTRADO', 'Usuário não encontrado.');
    if (u.id === admin.id && (d.ativo === false || (d.perfil && d.perfil !== 'admin'))) {
      throw new ErroApp('DADOS_INVALIDOS', 'Você não pode desativar nem tirar o perfil de administrador de si mesmo.');
    }
    if (d.nome !== undefined) { validarNomePerfil(d.nome, d.perfil || u.perfil); u.nome = String(d.nome).trim().slice(0, 100); }
    if (d.perfil !== undefined) { validarNomePerfil(u.nome, d.perfil); u.perfil = d.perfil; }
    if (d.ativo !== undefined) u.ativo = d.ativo ? SIM : NAO;
    let trocouSenha = false;
    if (d.senha) {
      validarSenha(d.senha);
      u.sal = uuid();
      u.senha_hash = hashSenha(String(d.senha), u.sal);
      trocouSenha = true;
    }
    atualizar('Usuarios', u);
    if (u.perfil === 'admin') tirarAdminDasEquipes(u, admin);
    // Senha nova ou usuário desativado: desconecta os celulares dessa pessoa
    if (trocouSenha || !sim(u.ativo)) encerrarSessoes((s) => s.usuario_id === u.id && s.token_hash !== admin._tokenHash);
    return perfilPublico(u);
  });
}

/** O administrador é o gestor: não participa nem lidera equipes. */
function tirarAdminDasEquipes(u, admin) {
  const v = vinculoAtivo(u.id);
  if (v) { v.fim = agoraISO(); v.alterado_por = admin.id; atualizar('Membros', v); }
  equipesLideradas(u).forEach((e) => { e.lider_id = ''; atualizar('Equipes', e); });
}

function acaoSalvarEquipe(d, admin) {
  const nome = String(d.nome || '').trim().slice(0, 60);
  if (!nome) throw new ErroApp('DADOS_INVALIDOS', 'Informe o nome da equipe.');
  const liderId = d.lider_id || '';
  return comTrava(() => {
    if (liderId) {
      const l = ler('Usuarios').find((x) => x.id === liderId);
      if (!l || !sim(l.ativo) || l.perfil !== 'lider') throw new ErroApp('DADOS_INVALIDOS', 'O líder precisa ser um usuário ativo com perfil Líder.');
    }
    const equipes = ler('Equipes');
    if (equipes.some((e) => e.nome.toLowerCase() === nome.toLowerCase() && e.id !== d.id)) {
      throw new ErroApp('DUPLICADO', 'Já existe uma equipe com esse nome.');
    }
    let e;
    if (d.id) {
      e = equipes.find((x) => x.id === d.id);
      if (!e) throw new ErroApp('NAO_ENCONTRADO', 'Equipe não encontrada.');
      e.nome = nome;
      e.lider_id = liderId;
      atualizar('Equipes', e);
    } else {
      e = { id: uuid(), nome: nome, lider_id: liderId, ativa: SIM, criado_em: agoraISO() };
      inserir('Equipes', [e]);
    }
    return { id: e.id };
  });
}

/** Coloca o usuário na equipe, encerrando o vínculo anterior (fica no histórico). */
function acaoMoverUsuario(d, admin) {
  return comTrava(() => {
    const u = ler('Usuarios').find((x) => x.id === d.usuario_id);
    if (!u) throw new ErroApp('NAO_ENCONTRADO', 'Usuário não encontrado.');
    if (u.perfil === 'admin') throw new ErroApp('DADOS_INVALIDOS', 'O administrador não faz parte de equipes.');
    const e = equipePorId(d.equipe_id);
    if (!e || !sim(e.ativa)) throw new ErroApp('EQUIPE_INATIVA', 'Equipe inexistente ou desativada.');
    const v = vinculoAtivo(u.id);
    if (v && v.equipe_id === e.id) return true;
    const agora = agoraISO();
    if (v) { v.fim = agora; v.alterado_por = admin.id; atualizar('Membros', v); }
    inserir('Membros', [{ id: uuid(), equipe_id: e.id, usuario_id: u.id, inicio: agora, fim: '', alterado_por: admin.id }]);
    return true;
  });
}

function encerrarVinculos(filtro, adminId) {
  const agora = agoraISO();
  const alvo = ler('Membros').filter((m) => !m.fim && filtro(m));
  alvo.forEach((m) => { m.fim = agora; m.alterado_por = adminId; });
  regravar('Membros', alvo);
}

function acaoRemoverUsuario(d, admin) {
  return comTrava(() => { encerrarVinculos((m) => m.usuario_id === d.usuario_id, admin.id); return true; });
}

function acaoDesativarEquipe(d, admin) {
  return comTrava(() => {
    const e = equipePorId(d.equipe_id);
    if (!e) throw new ErroApp('NAO_ENCONTRADO', 'Equipe não encontrada.');
    encerrarVinculos((m) => m.equipe_id === e.id, admin.id);
    e.ativa = NAO;
    atualizar('Equipes', equipePorId(e.id));
    return true;
  });
}

function acaoReativarEquipe(d) {
  return comTrava(() => {
    const e = equipePorId(d.equipe_id);
    if (!e) throw new ErroApp('NAO_ENCONTRADO', 'Equipe não encontrada.');
    e.ativa = SIM;
    atualizar('Equipes', e);
    return true;
  });
}

// =====================================================================
// QUADRO DA EXPEDIÇÃO (somente administrador)
// =====================================================================

const EXP_STATUS = ['presente', 'falta', 'atestado', 'segundo_turno', 'folga', 'ferias'];
const RE_CHAPA = /^[1-9]\d{0,11}$/;
const RE_DIA_BR = /^(\d{2})\/(\d{2})\/(\d{4})$/;
const EXP_MAX_DIAS = 365;

const expStatus = (v) => (EXP_STATUS.indexOf(v) >= 0 ? v : '');

function expMes(v) {
  const n = parseInt(v, 10);
  return n >= 0 && n <= 11 ? String(n) : '';
}

/** Valida os campos cadastrais de um colaborador (status fica de fora). */
function expColaborador(d) {
  const chapa = texto(d.Chapa).trim();
  const nome = texto(d.Nome).trim().slice(0, 120);
  if (!RE_CHAPA.test(chapa)) throw new ErroApp('DADOS_INVALIDOS', 'Chapa inválida: ' + chapa);
  if (!nome) throw new ErroApp('DADOS_INVALIDOS', 'Informe o nome da chapa ' + chapa + '.');
  const admissao = texto(d.Admissao).trim();
  return {
    chapa: chapa,
    nome: nome,
    funcao: texto(d['Nome Funcão']).trim().slice(0, 80),
    setor: texto(d.Setor).trim().slice(0, 60),
    nivel: texto(d.NIVEL).trim().slice(0, 20),
    admissao: /^\d{4}-\d{2}-\d{2}$/.test(admissao) ? admissao : '',
    ferias_mes: expMes(d.FeriasMes),
  };
}

function expPublico(c) {
  return {
    Chapa: Number(c.chapa), Nome: c.nome, 'Nome Funcão': c.funcao, Setor: c.setor, NIVEL: c.nivel,
    Admissao: c.admissao, FeriasMes: c.ferias_mes === '' ? null : Number(c.ferias_mes),
  };
}

function expFoto(foto) {
  const out = {};
  Object.keys(foto || {}).forEach((c) => { if (RE_CHAPA.test(c)) out[c] = expStatus(foto[c]) || null; });
  const json = JSON.stringify(out);
  if (json.length > 45000) throw new ErroApp('DADOS_INVALIDOS', 'Chamada grande demais para guardar no histórico.');
  return json;
}

function expDia(d) {
  const data = texto(d.date).trim();
  const m = RE_DIA_BR.exec(data);
  if (!m) throw new ErroApp('DADOS_INVALIDOS', 'Data inválida no histórico: ' + data);
  return {
    data: data,
    ts: texto(d.ts).slice(0, 40) || (m[3] + '-' + m[2] + '-' + m[1] + 'T12:00:00.000Z'),
    obs: texto(d.obs).slice(0, 500),
    foto: expFoto(d.snapshot),
  };
}

/** Mais recentes primeiro, um registro por data, no máximo EXP_MAX_DIAS. */
function expGravarHistorico(dias) {
  const vistos = {};
  const lista = dias.slice().sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0))
    .filter((d) => { if (vistos[d.data]) return false; vistos[d.data] = true; return true; })
    .slice(0, EXP_MAX_DIAS);
  substituirTabela('ExpHistorico', lista);
}

function expDiaPublico(d) {
  let foto = {};
  try { foto = JSON.parse(d.foto); } catch (e) { /* linha editada à mão: mostra vazio */ }
  return { date: d.data, ts: d.ts, obs: d.obs, snapshot: foto };
}

/**
 * Une colaboradores e contas: liga quem tem login igual à chapa e ainda não
 * tem vínculo. Não apaga nada e pode rodar sempre.
 */
function expLigarContas() {
  const sh = aba('ExpColaboradores');
  const ncol = TABELAS.ExpColaboradores.length;
  if (texto(sh.getRange(1, ncol, 1, 1).getValues()[0][0]) !== 'usuario_id') {
    sh.getRange(1, 1, 1, ncol).setNumberFormat('@').setValues([TABELAS.ExpColaboradores]).setFontWeight('bold');
  }
  const lista = ler('ExpColaboradores');
  const usados = {};
  lista.forEach((c) => { if (c.usuario_id) usados[c.usuario_id] = true; });
  const porLogin = {};
  ler('Usuarios').forEach((u) => { if (!usados[u.id] && u.perfil !== 'admin') porLogin[u.login] = u; });
  const ligar = lista.filter((c) => !c.usuario_id && porLogin[c.chapa]);
  if (!ligar.length) return;
  comTrava(() => {
    ligar.forEach((c) => { c.usuario_id = porLogin[c.chapa].id; });
    regravar('ExpColaboradores', ligar);
  });
}

function acaoExpedicaoDados() {
  expLigarContas();
  const lista = ler('ExpColaboradores');
  const chamada = {};
  lista.forEach((c) => { chamada[c.chapa] = c.status || null; });
  const usuarios = {};
  ler('Usuarios').forEach((u) => { usuarios[u.id] = u; });
  const equipes = {};
  ler('Equipes').forEach((e) => { equipes[e.id] = e.nome; });
  const equipeDe = {};
  ler('Membros').forEach((m) => { if (!m.fim) equipeDe[m.usuario_id] = equipes[m.equipe_id] || ''; });
  const ligadas = {};
  const conta = (u) => ({ id: u.id, login: u.login, perfil: u.perfil, ativo: sim(u.ativo), equipe: equipeDe[u.id] || '' });
  const employees = lista.map((c) => {
    const p = expPublico(c);
    const u = usuarios[c.usuario_id];
    if (u) { ligadas[u.id] = true; p.Usuario = conta(u); }
    return p;
  });
  return {
    employees: employees,
    contas: Object.keys(usuarios).filter((id) => !ligadas[id]).map((id) => perfilPublico(usuarios[id]))
      .sort((a, b) => a.nome.localeCompare(b.nome)),
    attendance: chamada,
    history: ler('ExpHistorico').map(expDiaPublico).sort((a, b) => (a.ts < b.ts ? 1 : a.ts > b.ts ? -1 : 0)),
  };
}

/** Troca a lista inteira. Sem `attendance`, mantém a chamada de quem já existia. */
function acaoExpedicaoImportar(d) {
  const lista = d.employees || [];
  if (!lista.length) throw new ErroApp('DADOS_INVALIDOS', 'Nenhum colaborador informado.');
  if (lista.length > 1000) throw new ErroApp('DADOS_INVALIDOS', 'Importe no máximo 1000 colaboradores por vez.');
  return comTrava(() => {
    const atual = {};
    ler('ExpColaboradores').forEach((c) => { atual[c.chapa] = c; });
    const vistos = {};
    const novos = [];
    lista.forEach((x) => {
      const c = expColaborador(x);
      if (vistos[c.chapa]) return;
      vistos[c.chapa] = true;
      const antes = atual[c.chapa];
      c.status = d.attendance ? expStatus(d.attendance[c.chapa]) : (antes ? antes.status : '');
      c.usuario_id = antes ? antes.usuario_id : '';
      novos.push(c);
    });
    const dias = Array.isArray(d.history) ? d.history.map(expDia) : null;
    substituirTabela('ExpColaboradores', novos);
    if (dias) expGravarHistorico(dias);
    return { colaboradores: novos.length };
  });
}

/** Lote de marcações: chamada { chapa: status } e férias { chapa: mês ou null }. */
function acaoExpedicaoSalvar(d) {
  const chamada = d.chamada || {};
  const ferias = d.ferias || {};
  return comTrava(() => {
    const mudou = ler('ExpColaboradores').filter((c) => {
      const temChamada = Object.prototype.hasOwnProperty.call(chamada, c.chapa);
      const temFerias = Object.prototype.hasOwnProperty.call(ferias, c.chapa);
      if (temChamada) c.status = expStatus(chamada[c.chapa]);
      if (temFerias) c.ferias_mes = expMes(ferias[c.chapa]);
      return temChamada || temFerias;
    });
    regravar('ExpColaboradores', mudou);
    return true;
  });
}

/** Bloqueia a conta e desconecta os aparelhos dela. O histórico é mantido. */
function expBloquearConta(u, admin) {
  if (u.id === admin.id) throw new ErroApp('DADOS_INVALIDOS', 'Você não pode bloquear o próprio acesso.');
  u.ativo = NAO;
  atualizar('Usuarios', u);
  encerrarSessoes((s) => s.usuario_id === u.id);
}

/**
 * Aplica "Tem acesso à plataforma?" no colaborador `c`.
 * acesso = { ativo, login, senha, perfil }. Grava só a conta; o vínculo
 * fica em c.usuario_id para quem chamou salvar o colaborador.
 */
function expAplicarAcesso(c, acesso, admin) {
  const usuarios = ler('Usuarios');
  let u = c.usuario_id ? usuarios.find((x) => x.id === c.usuario_id) : null;
  if (!acesso.ativo) {
    if (u && sim(u.ativo)) expBloquearConta(u, admin);
    return;
  }
  const login = texto(acesso.login).trim().toLowerCase();
  if (!RE_LOGIN.test(login)) throw new ErroApp('DADOS_INVALIDOS', 'Usuário inválido: use de 3 a 40 letras minúsculas, números, ponto, hífen ou sublinhado.');
  validarNomePerfil(c.nome, acesso.perfil);
  const outro = usuarios.find((x) => x.login === login && (!u || x.id !== u.id));
  if (outro) {
    const dono = ler('ExpColaboradores').find((x) => x.usuario_id === outro.id && x.chapa !== c.chapa);
    if (u || dono) throw new ErroApp('DUPLICADO', 'Já existe uma conta com esse usuário.');
    u = outro; // conta solta com o mesmo login: passa a ser desta pessoa
  }
  if (!u) {
    const nova = novoUsuario({ login: login, nome: c.nome, perfil: acesso.perfil, senha: acesso.senha });
    inserir('Usuarios', [nova]);
    c.usuario_id = nova.id;
    return;
  }
  if (u.id === admin.id && acesso.perfil !== 'admin') throw new ErroApp('DADOS_INVALIDOS', 'Você não pode tirar o próprio perfil de administrador.');
  u.login = login;
  u.nome = c.nome.slice(0, 100);
  u.perfil = acesso.perfil;
  u.ativo = SIM;
  if (acesso.senha) {
    validarSenha(acesso.senha);
    u.sal = uuid();
    u.senha_hash = hashSenha(String(acesso.senha), u.sal);
  }
  atualizar('Usuarios', u);
  c.usuario_id = u.id;
  if (acesso.senha) encerrarSessoes((s) => s.usuario_id === u.id && s.token_hash !== admin._tokenHash);
  if (u.perfil === 'admin') tirarAdminDasEquipes(u, admin);
}

function acaoExpedicaoSalvarColaborador(d, admin) {
  const c = expColaborador(d);
  // Contas de acesso são só do administrador, mesmo para quem tem a tela Colaboradores
  if (d.acesso && admin.perfil !== 'admin') throw new ErroApp('SEM_PERMISSAO', 'Só o administrador pode criar ou alterar acessos.');
  return comTrava(() => {
    const atual = ler('ExpColaboradores').find((x) => x.chapa === c.chapa);
    let alvo;
    if (d.novo) {
      if (atual) throw new ErroApp('DUPLICADO', 'Chapa já cadastrada.');
      c.status = '';
      c.usuario_id = '';
      alvo = c;
      if (d.acesso) expAplicarAcesso(alvo, d.acesso, admin);
      inserir('ExpColaboradores', [alvo]);
    } else {
      if (!atual) throw new ErroApp('NAO_ENCONTRADO', 'Colaborador não encontrado.');
      Object.keys(c).forEach((k) => { atual[k] = c[k]; });
      alvo = atual;
      if (d.acesso) expAplicarAcesso(alvo, d.acesso, admin);
      atualizar('ExpColaboradores', alvo);
    }
    const u = alvo.usuario_id ? ler('Usuarios').find((x) => x.id === alvo.usuario_id) : null;
    return { usuario: u ? { id: u.id, login: u.login, perfil: u.perfil, ativo: sim(u.ativo), equipe: '' } : null };
  });
}

/** Tira da lista. Se a pessoa tinha acesso, a conta é bloqueada (histórico fica). */
function acaoExpedicaoExcluirColaborador(d, admin) {
  const chapa = texto(d.chapa);
  return comTrava(() => {
    const lista = ler('ExpColaboradores');
    const c = lista.find((x) => x.chapa === chapa);
    const u = c && c.usuario_id ? ler('Usuarios').find((x) => x.id === c.usuario_id) : null;
    if (u && sim(u.ativo)) {
      if (admin.perfil !== 'admin') throw new ErroApp('SEM_PERMISSAO', 'Esta pessoa tem acesso ao sistema. Só o administrador pode excluir.');
      expBloquearConta(u, admin);
    }
    substituirTabela('ExpColaboradores', ler('ExpColaboradores').filter((x) => x.chapa !== chapa));
    return true;
  });
}

/** Liga uma conta sem colaborador a uma pessoa da lista. */
function acaoExpedicaoVincularConta(d) {
  const chapa = texto(d.chapa);
  return comTrava(() => {
    const u = ler('Usuarios').find((x) => x.id === d.usuario_id);
    if (!u) throw new ErroApp('NAO_ENCONTRADO', 'Conta não encontrada.');
    if (u.perfil === 'admin') throw new ErroApp('DADOS_INVALIDOS', 'A conta do administrador fica à parte.');
    const lista = ler('ExpColaboradores');
    const c = lista.find((x) => x.chapa === chapa);
    if (!c) throw new ErroApp('NAO_ENCONTRADO', 'Colaborador não encontrado.');
    if (c.usuario_id && c.usuario_id !== u.id) throw new ErroApp('DUPLICADO', 'Esse colaborador já tem uma conta.');
    if (lista.some((x) => x.usuario_id === u.id && x.chapa !== chapa)) throw new ErroApp('DUPLICADO', 'Essa conta já está ligada a outro colaborador.');
    c.usuario_id = u.id;
    atualizar('ExpColaboradores', c);
    return true;
  });
}

// =====================================================================
// ACESSOS: contas de acesso e telas liberadas para cada uma
// =====================================================================

/** Versão nova com coluna nova: escreve o cabeçalho que falta. */
function garantirCabecalho(nome) {
  const sh = aba(nome);
  const cab = TABELAS[nome];
  const atual = sh.getRange(1, 1, 1, cab.length).getValues()[0].map(texto);
  if (atual.join('|') !== cab.join('|')) {
    sh.getRange(1, 1, 1, cab.length).setNumberFormat('@').setValues([cab]).setFontWeight('bold');
  }
}

function acaoAcessosDados() {
  garantirCabecalho('Usuarios');
  expLigarContas();
  return {
    pessoas: ler('ExpColaboradores').map((c) => ({
      chapa: c.chapa, nome: c.nome, funcao: c.funcao, setor: c.setor, usuario_id: c.usuario_id || null,
    })).sort((a, b) => a.nome.localeCompare(b.nome)),
    contas: ler('Usuarios').map(perfilPublico).sort((a, b) => a.nome.localeCompare(b.nome)),
  };
}

/** Lista de telas recebida do site → texto guardado (vazio = padrão do perfil). */
function limparTelas(lista) {
  if (lista === null) return '';
  if (!Array.isArray(lista) || lista.length > 80) throw new ErroApp('DADOS_INVALIDOS', 'Lista de telas inválida.');
  const ok = lista.map((t) => String(t)).filter((t) => /^[a-z0-9-]{1,30}$/.test(t));
  if (!ok.length) throw new ErroApp('DADOS_INVALIDOS', 'Marque pelo menos uma tela ou use o padrão do perfil.');
  return ok.filter((t, i) => ok.indexOf(t) === i).join(',');
}

/**
 * Salva o acesso de uma pessoa (chapa) ou de uma conta sem colaborador (usuario_id).
 * d = { chapa?, usuario_id?, ativo, login, senha, perfil, telas: [..] | null }
 */
function acaoAcessosSalvar(d, admin) {
  garantirCabecalho('Usuarios');
  return comTrava(() => {
    let u = null;
    if (d.chapa) {
      const lista = ler('ExpColaboradores');
      const c = lista.find((x) => x.chapa === texto(d.chapa));
      if (!c) throw new ErroApp('NAO_ENCONTRADO', 'Colaborador não encontrado.');
      expAplicarAcesso(c, { ativo: !!d.ativo, login: d.login, senha: d.senha, perfil: d.perfil }, admin);
      atualizar('ExpColaboradores', c);
      u = c.usuario_id ? ler('Usuarios').find((x) => x.id === c.usuario_id) : null;
    } else {
      u = ler('Usuarios').find((x) => x.id === d.usuario_id);
      if (!u) throw new ErroApp('NAO_ENCONTRADO', 'Conta não encontrada.');
      const proprio = u.id === admin.id;
      if (d.perfil !== undefined) {
        validarNomePerfil(u.nome, d.perfil);
        if (proprio && d.perfil !== 'admin') throw new ErroApp('DADOS_INVALIDOS', 'Você não pode tirar o próprio perfil de administrador.');
        u.perfil = d.perfil;
      }
      if (d.ativo !== undefined) {
        if (proprio && !d.ativo) throw new ErroApp('DADOS_INVALIDOS', 'Você não pode bloquear o próprio acesso.');
        u.ativo = d.ativo ? SIM : NAO;
      }
      let trocouSenha = false;
      if (d.senha) {
        validarSenha(d.senha);
        u.sal = uuid();
        u.senha_hash = hashSenha(String(d.senha), u.sal);
        trocouSenha = true;
      }
      atualizar('Usuarios', u);
      if (u.perfil === 'admin') tirarAdminDasEquipes(u, admin);
      if (trocouSenha || !sim(u.ativo)) encerrarSessoes((s) => s.usuario_id === u.id && s.token_hash !== admin._tokenHash);
      u = ler('Usuarios').find((x) => x.id === d.usuario_id);
    }
    if (u && d.telas !== undefined) {
      u.telas = u.perfil === 'admin' ? '' : limparTelas(d.telas);
      atualizar('Usuarios', u);
    }
    return u ? perfilPublico(u) : null;
  });
}

function acaoExpedicaoSalvarDia(d) {
  const dia = expDia({ date: d.date, ts: agoraISO(), obs: d.obs, snapshot: d.snapshot });
  return comTrava(() => {
    expGravarHistorico([dia].concat(ler('ExpHistorico')));
    return expDiaPublico(dia);
  });
}

function acaoExpedicaoLimparHistorico() {
  return comTrava(() => { substituirTabela('ExpHistorico', []); return true; });
}

// =====================================================================
// AVISOS DA CHAMADA (notificação no aparelho, mesmo com o app fechado)
// =====================================================================
// Rode a função "ligarAvisos" uma vez no editor: ela pede a autorização e
// programa a verificação automática. Só recebe quem pode abrir a Chamada.

const PODE_CHAMADA = { perfis: ['admin'], telas: ['att'] };
const AVISO_PADRAO = { ligado: true, hora: '08:00', dias: [1, 2, 3, 4, 5, 6], fuso: 'America/Sao_Paulo' }; // 1 = segunda … 7 = domingo
// Só os serviços de notificação dos navegadores (o servidor não chama outro endereço)
const RE_SERVICO_AVISO = /^https:\/\/(fcm\.googleapis\.com|android\.googleapis\.com|jmt17\.google\.com|([a-z0-9-]+\.)*(push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com))\/[\w\-.~:/?=&%+]+$/;

/** Execute esta função no editor do Apps Script (uma vez). */
function ligarAvisos() {
  ScriptApp.getProjectTriggers().forEach((t) => {
    if (t.getHandlerFunction() === 'verificarAvisoChamada') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('verificarAvisoChamada').timeBased().everyMinutes(5).create();
  UrlFetchApp.getRequest('https://fcm.googleapis.com/'); // faz o Google pedir a autorização de envio
  aba('Avisos');
  chaveAvisos();
  verificarAvisoChamada();
}

function configAvisos() {
  try {
    return Object.assign({}, AVISO_PADRAO, JSON.parse(PropertiesService.getScriptProperties().getProperty('avisos_config') || '{}'));
  } catch (e) { return Object.assign({}, AVISO_PADRAO); }
}

/** Agora no fuso de quem configurou: { data, hora, dia }. */
function agoraAviso(fuso) {
  const p = Utilities.formatDate(new Date(), fuso, 'yyyy-MM-dd HH:mm u').split(' ');
  return { data: p[0], hora: p[1], dia: Number(p[2]) };
}
const emMinutos = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));

/** Chamada pelo acionador a cada 5 minutos. */
function verificarAvisoChamada() {
  _tabelas = {};
  const props = PropertiesService.getScriptProperties();
  props.setProperty('avisos_visto', agoraISO());
  const cfg = configAvisos();
  const agora = agoraAviso(cfg.fuso);
  const atraso = emMinutos(agora.hora) - emMinutos(cfg.hora);
  const marca = agora.data + ' ' + cfg.hora;
  if (!cfg.ligado || cfg.dias.indexOf(agora.dia) < 0 || atraso < 0 || atraso > 60) return;
  if (props.getProperty('avisos_enviado') === marca) return;
  props.setProperty('avisos_enviado', marca);
  const hojeBR = agora.data.split('-').reverse().join('/');
  if (ler('ExpHistorico').some((d) => d.data === hojeBR)) return; // a chamada de hoje já foi salva
  const pode = {};
  ler('Usuarios').forEach((u) => { pode[u.id] = sim(u.ativo) && podeUsar(u, PODE_CHAMADA); });
  enviarAvisos(ler('Avisos').filter((a) => pode[a.usuario_id]));
}

/** Manda o aviso e apaga os aparelhos que não existem mais. Devolve quantos aceitaram. */
function enviarAvisos(aparelhos) {
  const mortos = {};
  const cabecalhos = {};
  let ok = 0;
  aparelhos.forEach((a) => {
    try {
      const origem = /^https:\/\/[^/]+/.exec(a.endereco)[0];
      cabecalhos[origem] = cabecalhos[origem] || assinaturaAviso(origem);
      const r = UrlFetchApp.fetch(a.endereco, {
        method: 'post', payload: '', muteHttpExceptions: true, followRedirects: false,
        headers: { Authorization: cabecalhos[origem], TTL: '3600', Urgency: 'high' },
      });
      const cod = r.getResponseCode();
      if (cod >= 200 && cod < 300) ok++;
      else if (cod === 404 || cod === 410) mortos[a.endereco] = true;
      else console.error('Aviso recusado: ' + cod + ' ' + String(r.getContentText()).slice(0, 200));
    } catch (e) { console.error(e && e.stack || e); }
  });
  if (Object.keys(mortos).length) comTrava(() => { delete _tabelas.Avisos; substituirTabela('Avisos', ler('Avisos').filter((a) => !mortos[a.endereco])); });
  return ok;
}

function acaoAvisosDados() {
  const visto = PropertiesService.getScriptProperties().getProperty('avisos_visto');
  const cfg = configAvisos();
  return {
    chave: chaveAvisos().publica, ligado: cfg.ligado, hora: cfg.hora, dias: cfg.dias,
    servidor_ligado: !!visto && Date.now() - new Date(visto).getTime() < 30 * 60000,
  };
}

function acaoAvisosSalvar(d) {
  const dias = (Array.isArray(d.dias) ? d.dias : []).map(Number).filter((x, i, l) => x >= 1 && x <= 7 && l.indexOf(x) === i);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(d.hora)) throw new ErroApp('DADOS_INVALIDOS', 'Horário inválido.');
  if (d.ligado && !dias.length) throw new ErroApp('DADOS_INVALIDOS', 'Escolha pelo menos um dia.');
  const fuso = /^[A-Za-z_]+(\/[A-Za-z_-]+){1,2}$/.test(d.fuso) ? d.fuso : AVISO_PADRAO.fuso;
  const props = PropertiesService.getScriptProperties();
  props.setProperty('avisos_config', JSON.stringify({ ligado: !!d.ligado, hora: d.hora, dias: dias, fuso: fuso }));
  // Horário que já passou hoje: começa a valer no próximo dia
  const agora = agoraAviso(fuso);
  if (agora.hora > d.hora) props.setProperty('avisos_enviado', agora.data + ' ' + d.hora);
  return acaoAvisosDados();
}

function acaoAvisosInscrever(d, u) {
  const endereco = texto(d.endereco);
  if (endereco.length > 1000 || !RE_SERVICO_AVISO.test(endereco)) throw new ErroApp('DADOS_INVALIDOS', 'Este navegador usa um serviço de notificação não reconhecido.');
  return comTrava(() => {
    const lista = ler('Avisos').filter((a) => a.endereco !== endereco);
    lista.push({ endereco: endereco, usuario_id: u.id, criado_em: agoraISO() });
    substituirTabela('Avisos', lista.slice(-500));
    return true;
  });
}

function acaoAvisosRemover(d) {
  return comTrava(() => {
    const lista = ler('Avisos');
    if (lista.some((a) => a.endereco === d.endereco)) substituirTabela('Avisos', lista.filter((a) => a.endereco !== d.endereco));
    return true;
  });
}

/** Aviso de teste, só para o aparelho de quem pediu. */
function acaoAvisosTestar(d, u) {
  const meu = ler('Avisos').filter((a) => a.endereco === d.endereco && a.usuario_id === u.id);
  if (!meu.length) throw new ErroApp('NAO_ENCONTRADO', 'Ative os avisos neste aparelho primeiro.');
  if (!enviarAvisos(meu)) throw new ErroApp('AVISO_RECUSADO', 'O aviso não foi aceito. Desative e ative de novo neste aparelho.');
  return true;
}

// ---------- Assinatura exigida pelos serviços de notificação (VAPID) ----------
// O Apps Script não assina com curva elíptica (P-256); a conta é feita aqui.
// A chave é criada pelo próprio servidor e fica só nas propriedades do script.

const EC = (() => {
  const b = (h) => BigInt('0x' + h);
  return {
    p: b('ffffffff00000001000000000000000000000000ffffffffffffffffffffffff'),
    n: b('ffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551'),
    g: [b('6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'),
      b('4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5')],
    zero: BigInt(0), um: BigInt(1), dois: BigInt(2), tres: BigInt(3),
  };
})();
const ecMod = (a, m) => { const r = a % m; return r < EC.zero ? r + m : r; };
function ecInverso(a, m) {
  let r0 = m, r1 = ecMod(a, m), t0 = EC.zero, t1 = EC.um;
  while (r1 > EC.zero) {
    const q = r0 / r1;
    const r2 = r0 - q * r1; r0 = r1; r1 = r2;
    const t2 = t0 - q * t1; t0 = t1; t1 = t2;
  }
  return ecMod(t0, m);
}
function ecSomar(a, b) {
  if (!a) return b;
  if (!b) return a;
  let m;
  if (a[0] === b[0]) {
    if (a[1] !== b[1]) return null;
    m = (EC.tres * a[0] * a[0] - EC.tres) * ecInverso(EC.dois * a[1], EC.p);
  } else {
    m = (b[1] - a[1]) * ecInverso(b[0] - a[0], EC.p);
  }
  m = ecMod(m, EC.p);
  const x = ecMod(m * m - a[0] - b[0], EC.p);
  return [x, ecMod(m * (a[0] - x) - a[1], EC.p)];
}
function ecVezes(k) {
  let r = null;
  let p = EC.g;
  k.toString(2).split('').reverse().forEach((bit) => {
    if (bit === '1') r = ecSomar(r, p);
    p = ecSomar(p, p);
  });
  return r;
}
const hexDe = (n) => ('0'.repeat(64) + n.toString(16)).slice(-64);
const hashHex = (s) => Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
  .reduce((h, b) => h + ('0' + (b & 255).toString(16)).slice(-2), '');
function base64Hex(hex) {
  const bytes = hex.match(/../g).map((x) => { const b = parseInt(x, 16); return b > 127 ? b - 256 : b; });
  return Utilities.base64EncodeWebSafe(bytes).replace(/=+$/, '');
}
const base64Texto = (s) => base64Hex(s.split('').map((c) => ('0' + c.charCodeAt(0).toString(16)).slice(-2)).join(''));
/** Número secreto entre 1 e n-1. */
function ecSorteio() {
  const s = () => hashHex(uuid() + uuid() + uuid() + uuid());
  return ecMod(BigInt('0x' + s() + s()), EC.n - EC.um) + EC.um;
}

function chaveAvisos() {
  const props = PropertiesService.getScriptProperties();
  const ja = props.getProperty('avisos_chave');
  if (ja) return JSON.parse(ja);
  return comTrava(() => {
    const outra = props.getProperty('avisos_chave');
    if (outra) return JSON.parse(outra);
    const d = ecSorteio();
    const q = ecVezes(d);
    const chave = { privada: hexDe(d), publica: base64Hex('04' + hexDe(q[0]) + hexDe(q[1])) };
    props.setProperty('avisos_chave', JSON.stringify(chave));
    return chave;
  });
}

function assinaturaAviso(origem) {
  const chave = chaveAvisos();
  const corpo = base64Texto(JSON.stringify({ typ: 'JWT', alg: 'ES256' })) + '.' + base64Texto(JSON.stringify({
    aud: origem, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'mailto:avisos@example.com',
  }));
  const d = BigInt('0x' + chave.privada);
  const z = BigInt('0x' + hashHex(corpo));
  let r = EC.zero;
  let s = EC.zero;
  while (r === EC.zero || s === EC.zero) {
    const k = ecSorteio();
    r = ecMod(ecVezes(k)[0], EC.n);
    s = ecMod(ecInverso(k, EC.n) * (z + r * d), EC.n);
  }
  return 'vapid t=' + corpo + '.' + base64Hex(hexDe(r) + hexDe(s)) + ', k=' + chave.publica;
}

// =====================================================================
// PATRIMÔNIO: coletores de dados, com quem estão e os termos assinados
// =====================================================================
// O número de série é a chave e não se repete (aba Patrimonio). A pessoa
// ligada a ele muda com o tempo (aba PatrimonioVinculos, que guarda o histórico).
// Cada entrega gera um termo de responsabilidade; a assinatura feita na tela
// fica em PatrimonioAssinaturas e não pode ser trocada depois.

const RE_SERIE = /^[A-Z0-9][A-Z0-9._\/-]{2,39}$/;
const TERMO_PADRAO = [
  'TERMO DE RESPONSABILIDADE PELO USO DE EQUIPAMENTO',
  '',
  'Eu, {nome}, matrícula {chapa}, declaro ter recebido da empresa {empresa}, nesta data, o equipamento abaixo, em perfeito estado de funcionamento, para uso exclusivo nas minhas atividades de trabalho:',
  '',
  'Equipamento: {tipo} {marca} {modelo}',
  'Número de série: {serie}',
  '',
  'Comprometo-me a:',
  '1. Usar o equipamento com cuidado, somente no trabalho, seguindo as orientações recebidas;',
  '2. Não emprestar, ceder ou trocar o equipamento com outra pessoa sem autorização;',
  '3. Comunicar imediatamente à liderança qualquer defeito, dano, perda, furto ou roubo;',
  '4. Devolver o equipamento quando solicitado, ao mudar de função ou ao deixar a empresa, nas mesmas condições em que o recebi, ressalvado o desgaste natural do uso.',
  '',
  'Estou ciente de que, em caso de dano, perda ou extravio causado por mau uso, negligência ou dolo, poderá ser descontado o valor correspondente, conforme o artigo 462, parágrafo 1º, da CLT.',
  '',
  '{data}',
].join('\n');

function normalizarSerie(s) {
  return texto(s).toUpperCase().replace(/\s+/g, '');
}

function modeloTermo() {
  const cfg = {};
  ler('Config').forEach((c) => { cfg[c.chave] = c.valor; });
  return { empresa: cfg.termo_empresa || '', texto: cfg.termo_texto || TERMO_PADRAO };
}

/** Texto do termo já preenchido para a entrega. */
function textoDoTermo(item, pessoa) {
  const m = modeloTermo();
  const valores = {
    nome: pessoa.nome, chapa: pessoa.chapa, empresa: m.empresa, serie: item.serie,
    tipo: item.tipo === 'COLETOR' ? 'Coletor de dados' : item.tipo, marca: item.marca, modelo: item.modelo,
    data: agoraAviso(configAvisos().fuso).data.split('-').reverse().join('/'),
  };
  return m.texto.replace(/\{(\w+)\}/g, (t, k) => (k in valores ? String(valores[k] || '').trim() : t))
    .replace(/[ \t]{2,}/g, ' ').replace(/ +([,.;:])/g, '$1');
}

function pessoaDaChapa(chapa) {
  const c = ler('ExpColaboradores').find((x) => x.chapa === texto(chapa).trim());
  if (!c) throw new ErroApp('NAO_ENCONTRADO', 'Colaborador não encontrado em Colaboradores.');
  return c;
}

function itemDaSerie(serie) {
  const it = ler('Patrimonio').find((x) => x.serie === normalizarSerie(serie));
  if (!it) throw new ErroApp('NAO_ENCONTRADO', 'Número de série não cadastrado.');
  return it;
}

const vinculoPatrimonio = (serie) => ler('PatrimonioVinculos').find((v) => v.serie === serie && !v.fim);

function acaoPatrimonioDados() {
  const assinados = {};
  coluna('PatrimonioAssinaturas', 'termo_id').forEach((id) => { assinados[id] = true; });
  return {
    itens: ler('Patrimonio').map((i) => ({
      serie: i.serie, tipo: i.tipo, marca: i.marca, modelo: i.modelo, situacao: i.situacao, obs: i.obs, criado_em: i.criado_em,
    })),
    vinculos: ler('PatrimonioVinculos').map((v) => ({
      id: v.id, serie: v.serie, chapa: v.chapa, nome: v.nome, inicio: v.inicio, fim: v.fim, motivo: v.motivo, termo_id: v.termo_id, por: v.por,
    })),
    termos: ler('PatrimonioTermos').map((t) => ({
      id: t.id, serie: t.serie, chapa: t.chapa, nome: t.nome, criado_em: t.criado_em, registrado_por: t.registrado_por,
      assinado_em: assinados[t.id] ? t.assinado_em : '',
    })),
    pessoas: ler('ExpColaboradores').map((c) => ({ chapa: c.chapa, nome: c.nome, setor: c.setor, funcao: c.funcao }))
      .sort((a, b) => a.nome.localeCompare(b.nome)),
    modelo: modeloTermo(),
  };
}

/** Um termo completo, com a assinatura (só quando a pessoa abre o termo). */
function acaoPatrimonioTermo(d) {
  const t = ler('PatrimonioTermos').find((x) => x.id === texto(d.id));
  if (!t) throw new ErroApp('NAO_ENCONTRADO', 'Termo não encontrado.');
  const a = buscar('PatrimonioAssinaturas', 'termo_id', t.id)[0];
  return {
    id: t.id, serie: t.serie, chapa: t.chapa, nome: t.nome, texto: t.texto, codigo: t.texto_hash.slice(0, 16),
    criado_em: t.criado_em, registrado_por: t.registrado_por,
    assinado_em: a ? t.assinado_em : '', assinatura: a ? a.imagem : '', assinado_com: a ? t.assinado_com : '',
  };
}

function acaoPatrimonioSalvarItem(d) {
  const serie = normalizarSerie(d.serie);
  if (!RE_SERIE.test(serie)) throw new ErroApp('DADOS_INVALIDOS', 'Número de série inválido: use de 3 a 40 letras, números, ponto, barra ou hífen.');
  const dados = {
    tipo: (texto(d.tipo).trim().toUpperCase() || 'COLETOR').slice(0, 30),
    marca: texto(d.marca).trim().slice(0, 40), modelo: texto(d.modelo).trim().slice(0, 60), obs: texto(d.obs).trim().slice(0, 300),
  };
  return comTrava(() => {
    const atual = ler('Patrimonio').find((x) => x.serie === serie);
    if (d.novo) {
      if (atual) throw new ErroApp('DUPLICADO', 'Este número de série já está cadastrado.');
      inserir('Patrimonio', [Object.assign({ serie: serie, situacao: 'disponivel', criado_em: agoraISO(), alterado_em: agoraISO() }, dados)]);
      return { serie: serie };
    }
    if (!atual) throw new ErroApp('NAO_ENCONTRADO', 'Número de série não cadastrado.');
    // Só muda o que veio: campo ausente não apaga o valor gravado
    ['marca', 'modelo', 'obs'].forEach((k) => { if (d[k] !== undefined) atual[k] = dados[k]; });
    if (d.tipo !== undefined) atual.tipo = dados.tipo;
    atual.alterado_em = agoraISO();
    // Situação manual só para quem não está com ninguém
    if (d.situacao && !vinculoPatrimonio(serie)) {
      if (['disponivel', 'manutencao', 'baixado'].indexOf(d.situacao) < 0) throw new ErroApp('DADOS_INVALIDOS', 'Situação inválida.');
      atual.situacao = d.situacao;
    }
    atualizar('Patrimonio', atual);
    return { serie: serie };
  });
}

/** Encerra o vínculo ativo do equipamento (devolução, transferência ou troca). */
function encerrarVinculo(item, situacao, motivo) {
  const v = vinculoPatrimonio(item.serie);
  if (v) {
    v.fim = agoraISO();
    v.motivo = [v.motivo, motivo].filter(Boolean).join(' · ').slice(0, 300);
    atualizar('PatrimonioVinculos', v);
  }
  item.situacao = situacao;
  item.alterado_em = agoraISO();
  atualizar('Patrimonio', item);
  return v;
}

/** Entrega o equipamento a uma pessoa e gera o termo dela. */
function entregar(item, pessoa, motivo, u) {
  if (item.situacao === 'baixado') throw new ErroApp('DADOS_INVALIDOS', 'Este equipamento foi baixado e não pode ser entregue.');
  const agora = agoraISO();
  const txt = textoDoTermo(item, pessoa);
  const termo = {
    id: uuid(), serie: item.serie, chapa: pessoa.chapa, nome: pessoa.nome, texto: txt, texto_hash: sha256(txt),
    criado_em: agora, assinado_em: '', assinado_com: '', registrado_por: u.nome,
  };
  inserir('PatrimonioTermos', [termo]);
  inserir('PatrimonioVinculos', [{
    id: uuid(), serie: item.serie, chapa: pessoa.chapa, nome: pessoa.nome, inicio: agora, fim: '', motivo: motivo, termo_id: termo.id, por: u.nome,
  }]);
  item.situacao = 'em_uso';
  item.alterado_em = agora;
  atualizar('Patrimonio', item);
  return termo.id;
}

/**
 * Entrega ou transfere: se o equipamento está com outra pessoa, sai dela.
 * Se quem recebe já tem um equipamento do mesmo tipo e `substituir` vier
 * preenchido, o antigo volta com essa situação (troca de coletor).
 */
function acaoPatrimonioEntregar(d, u) {
  return comTrava(() => {
    const item = itemDaSerie(d.serie);
    const pessoa = pessoaDaChapa(d.chapa);
    const atual = vinculoPatrimonio(item.serie);
    if (atual && atual.chapa === pessoa.chapa) throw new ErroApp('DADOS_INVALIDOS', 'Este equipamento já está com essa pessoa.');
    let motivo = atual ? 'Transferido de ' + atual.nome : 'Entrega';
    if (d.substituir) {
      const antigo = itemDaSerie(d.substituir);
      const va = vinculoPatrimonio(antigo.serie);
      if (!va || va.chapa !== pessoa.chapa) throw new ErroApp('DADOS_INVALIDOS', 'O equipamento a substituir não está com essa pessoa.');
      const sit = ['disponivel', 'manutencao', 'baixado'].indexOf(d.situacao_antigo) >= 0 ? d.situacao_antigo : 'disponivel';
      encerrarVinculo(antigo, sit, 'Substituído por ' + item.serie + (d.obs ? ': ' + texto(d.obs).slice(0, 200) : ''));
      motivo = 'Substitui ' + antigo.serie + (atual ? ' · transferido de ' + atual.nome : '');
    }
    if (atual) encerrarVinculo(item, 'em_uso', 'Transferido para ' + pessoa.nome);
    return { termo_id: entregar(item, pessoa, motivo, u) };
  });
}

function acaoPatrimonioDevolver(d) {
  return comTrava(() => {
    const item = itemDaSerie(d.serie);
    if (!vinculoPatrimonio(item.serie)) throw new ErroApp('DADOS_INVALIDOS', 'Este equipamento não está com ninguém.');
    const sit = ['disponivel', 'manutencao', 'baixado'].indexOf(d.situacao) >= 0 ? d.situacao : 'disponivel';
    encerrarVinculo(item, sit, 'Devolvido' + (d.obs ? ': ' + texto(d.obs).slice(0, 200) : ''));
    return true;
  });
}

/** Grava a assinatura feita na tela. Termo assinado não muda mais. */
function acaoPatrimonioAssinar(d) {
  const img = texto(d.imagem);
  if (!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(img) || img.length > 45000) {
    throw new ErroApp('DADOS_INVALIDOS', 'Assinatura inválida ou grande demais. Limpe e assine de novo.');
  }
  return comTrava(() => {
    const t = ler('PatrimonioTermos').find((x) => x.id === texto(d.id));
    if (!t) throw new ErroApp('NAO_ENCONTRADO', 'Termo não encontrado.');
    if (buscar('PatrimonioAssinaturas', 'termo_id', t.id).length) throw new ErroApp('DUPLICADO', 'Este termo já foi assinado.');
    if (sha256(t.texto) !== t.texto_hash) throw new ErroApp('DADOS_INVALIDOS', 'O texto deste termo foi alterado na planilha. Gere um termo novo.');
    inserir('PatrimonioAssinaturas', [{ termo_id: t.id, imagem: img }]);
    t.assinado_em = agoraISO();
    t.assinado_com = texto(d.aparelho).slice(0, 60);
    atualizar('PatrimonioTermos', t);
    return acaoPatrimonioTermo({ id: t.id });
  });
}

function acaoPatrimonioSalvarModelo(d) {
  const txt = d.padrao ? TERMO_PADRAO : texto(d.texto).trim();
  if (txt.length < 50 || txt.length > 8000) throw new ErroApp('DADOS_INVALIDOS', 'O texto do termo deve ter entre 50 e 8000 caracteres.');
  if (txt.indexOf('{nome}') < 0 || txt.indexOf('{serie}') < 0) throw new ErroApp('DADOS_INVALIDOS', 'O texto precisa ter {nome} e {serie}.');
  return comTrava(() => {
    [['termo_empresa', texto(d.empresa).trim().slice(0, 120)], ['termo_texto', txt === TERMO_PADRAO ? '' : txt]].forEach(([chave, valor]) => {
      const c = ler('Config').find((x) => x.chave === chave);
      if (c) { c.valor = valor; atualizar('Config', c); } else inserir('Config', [{ chave: chave, valor: valor }]);
    });
    return modeloTermo();
  });
}

// ---------------------------------------------------------------------
// Inventário dos coletores
// ---------------------------------------------------------------------
// Ao abrir, recebe um número de documento único (INV-AAAA-0001) e guarda a
// lista do que deveria existir (todos os coletores, menos os baixados).
// Cada coletor é contado pelo número de série. O que não for contado precisa
// de justificativa antes de concluir. O que aparecer fora da lista é divergência.

const JUSTIFICATIVAS_INVENTARIO = [
  'Em manutenção', 'Com colaborador afastado ou de férias', 'Em outro setor ou unidade',
  'Extraviado', 'Furtado ou roubado', 'Danificado, aguardando baixa',
];

function inventarioAberto() {
  return ler('PatrimonioInventarios').find((i) => i.situacao === 'aberto') || null;
}

function inventarioPorId(id) {
  const inv = ler('PatrimonioInventarios').find((i) => i.id === texto(id));
  if (!inv) throw new ErroApp('NAO_ENCONTRADO', 'Inventário não encontrado.');
  return inv;
}

function inventarioEmAndamento(id) {
  const inv = inventarioPorId(id);
  if (inv.situacao !== 'aberto') throw new ErroApp('DADOS_INVALIDOS', 'Este inventário já foi ' + (inv.situacao === 'concluido' ? 'concluído.' : 'cancelado.'));
  return inv;
}

const itensDoInventario = (id) => buscar('PatrimonioInventarioItens', 'inventario_id', id);

function resumoInventario(inv) {
  return {
    id: inv.id, numero: inv.numero, situacao: inv.situacao, aberto_em: inv.aberto_em, aberto_por: inv.aberto_por,
    concluido_em: inv.concluido_em, concluido_por: inv.concluido_por, obs: inv.obs,
    esperados: Number(inv.esperados) || 0, contados: Number(inv.contados) || 0, divergencias: Number(inv.divergencias) || 0,
  };
}

const itemInventario = (i) => ({
  serie: i.serie, equipamento: i.equipamento, situacao_sistema: i.situacao_sistema, com_quem: i.com_quem,
  esperado: i.esperado === SIM, contado_em: i.contado_em, contado_por: i.contado_por, resultado: i.resultado, justificativa: i.justificativa,
});

/** Lista dos inventários e, se houver um aberto, os itens dele. */
function acaoPatrimonioInventarios() {
  const lista = ler('PatrimonioInventarios').map(resumoInventario).sort((a, b) => (a.aberto_em < b.aberto_em ? 1 : -1));
  const aberto = lista.find((i) => i.situacao === 'aberto');
  return {
    inventarios: lista,
    aberto: aberto ? Object.assign({}, aberto, { itens: itensDoInventario(aberto.id).map(itemInventario) }) : null,
    justificativas: JUSTIFICATIVAS_INVENTARIO,
  };
}

/** Um inventário completo (para ver ou imprimir o documento). */
function acaoPatrimonioInventario(d) {
  const inv = inventarioPorId(d.id);
  return Object.assign(resumoInventario(inv), { itens: itensDoInventario(inv.id).map(itemInventario) });
}

function acaoPatrimonioInventarioAbrir(d, u) {
  return comTrava(() => {
    const atual = inventarioAberto();
    if (atual) throw new ErroApp('DUPLICADO', 'Já existe um inventário aberto: ' + atual.numero + '. Conclua ou cancele antes de abrir outro.');
    const ano = agoraAviso(configAvisos().fuso).data.slice(0, 4);
    const doAno = ler('PatrimonioInventarios').map((i) => i.numero).filter((n) => n.indexOf('INV-' + ano + '-') === 0)
      .map((n) => Number(n.split('-')[2]) || 0);
    const numero = 'INV-' + ano + '-' + String((doAno.length ? Math.max.apply(null, doAno) : 0) + 1).padStart(4, '0');
    const pessoa = {};
    ler('PatrimonioVinculos').forEach((v) => { if (!v.fim) pessoa[v.serie] = v.nome + ' (' + v.chapa + ')'; });
    const itens = ler('Patrimonio').filter((i) => i.situacao !== 'baixado');
    if (!itens.length) throw new ErroApp('DADOS_INVALIDOS', 'Não há coletores cadastrados para inventariar.');
    const inv = {
      id: uuid(), numero: numero, situacao: 'aberto', aberto_em: agoraISO(), aberto_por: u.nome,
      concluido_em: '', concluido_por: '', esperados: itens.length, contados: 0, divergencias: 0, obs: '',
    };
    inserir('PatrimonioInventarios', [inv]);
    inserir('PatrimonioInventarioItens', itens.map((i) => ({
      inventario_id: inv.id, serie: i.serie, equipamento: [i.marca, i.modelo].filter(Boolean).join(' '), situacao_sistema: i.situacao,
      com_quem: pessoa[i.serie] || '', esperado: SIM, contado_em: '', contado_por: '', resultado: '', justificativa: '',
    })));
    return acaoPatrimonioInventarios();
  });
}

function contarInventario(inv, itens) {
  inv.contados = itens.filter((i) => i.esperado === SIM && i.contado_em).length;
  atualizar('PatrimonioInventarios', inv);
}

/**
 * Conta um coletor pelo número de série. Resultado:
 * ok, repetido, fora (cadastrado, mas baixado) ou nao_cadastrado.
 */
function acaoPatrimonioInventarioContar(d, u) {
  const serie = normalizarSerie(d.serie);
  if (!serie) throw new ErroApp('DADOS_INVALIDOS', 'Informe o número de série.');
  return comTrava(() => {
    const inv = inventarioEmAndamento(d.id);
    const itens = itensDoInventario(inv.id);
    let it = itens.find((i) => i.serie === serie);
    let resultado = 'ok';
    if (it && it.contado_em) {
      resultado = 'repetido';
    } else if (it) {
      it.contado_em = agoraISO();
      it.contado_por = u.nome;
      it.resultado = 'contado';
      it.justificativa = '';
      atualizar('PatrimonioInventarioItens', it);
    } else {
      const cad = ler('Patrimonio').find((i) => i.serie === serie);
      resultado = cad ? 'fora' : 'nao_cadastrado';
      it = {
        inventario_id: inv.id, serie: serie, equipamento: cad ? [cad.marca, cad.modelo].filter(Boolean).join(' ') : '',
        situacao_sistema: cad ? cad.situacao : '', com_quem: '', esperado: NAO, contado_em: agoraISO(), contado_por: u.nome,
        resultado: resultado, justificativa: '',
      };
      inserir('PatrimonioInventarioItens', [it]);
      itens.push(it);
    }
    contarInventario(inv, itens);
    return { resultado: resultado, item: itemInventario(it), contados: Number(inv.contados), esperados: Number(inv.esperados) };
  });
}

/** Desfaz uma contagem feita por engano. */
function acaoPatrimonioInventarioDesfazer(d) {
  const serie = normalizarSerie(d.serie);
  return comTrava(() => {
    const inv = inventarioEmAndamento(d.id);
    const itens = itensDoInventario(inv.id);
    const it = itens.find((i) => i.serie === serie);
    if (!it || !it.contado_em) throw new ErroApp('NAO_ENCONTRADO', 'Este coletor não foi contado neste inventário.');
    if (it.esperado === SIM) {
      Object.assign(it, { contado_em: '', contado_por: '', resultado: '' });
      atualizar('PatrimonioInventarioItens', it);
    } else {
      // Leitura fora da lista: some da contagem (a linha fica vazia e é ignorada)
      Object.assign(it, { inventario_id: 'removido:' + inv.id, resultado: 'removido' });
      atualizar('PatrimonioInventarioItens', it);
    }
    contarInventario(inv, itensDoInventario(inv.id));
    return true;
  });
}

function acaoPatrimonioInventarioJustificar(d) {
  const serie = normalizarSerie(d.serie);
  const just = texto(d.justificativa).trim().slice(0, 200);
  return comTrava(() => {
    const inv = inventarioEmAndamento(d.id);
    const it = itensDoInventario(inv.id).find((i) => i.serie === serie && i.esperado === SIM);
    if (!it) throw new ErroApp('NAO_ENCONTRADO', 'Coletor fora deste inventário.');
    if (it.contado_em) throw new ErroApp('DADOS_INVALIDOS', 'Este coletor já foi contado: não precisa de justificativa.');
    it.justificativa = just;
    atualizar('PatrimonioInventarioItens', it);
    return itemInventario(it);
  });
}

function acaoPatrimonioInventarioConcluir(d, u) {
  return comTrava(() => {
    const inv = inventarioEmAndamento(d.id);
    const itens = itensDoInventario(inv.id);
    const faltam = itens.filter((i) => i.esperado === SIM && !i.contado_em && !i.justificativa);
    if (faltam.length) {
      throw new ErroApp('DADOS_INVALIDOS', 'Justifique os coletores não contados: ' + faltam.slice(0, 5).map((i) => i.serie).join(', ') + (faltam.length > 5 ? ' e mais ' + (faltam.length - 5) : '') + '.');
    }
    itens.filter((i) => i.esperado === SIM && !i.contado_em).forEach((i) => { i.resultado = 'nao_contado'; });
    regravar('PatrimonioInventarioItens', itens.filter((i) => i.resultado === 'nao_contado'));
    Object.assign(inv, {
      situacao: 'concluido', concluido_em: agoraISO(), concluido_por: u.nome, obs: texto(d.obs).trim().slice(0, 500),
      contados: itens.filter((i) => i.esperado === SIM && i.contado_em).length,
      divergencias: itens.filter((i) => i.resultado === 'nao_contado' || i.esperado !== SIM).length,
    });
    atualizar('PatrimonioInventarios', inv);
    return acaoPatrimonioInventario({ id: inv.id });
  });
}

function acaoPatrimonioInventarioCancelar(d, u) {
  return comTrava(() => {
    const inv = inventarioEmAndamento(d.id);
    Object.assign(inv, { situacao: 'cancelado', concluido_em: agoraISO(), concluido_por: u.nome, obs: texto(d.obs).trim().slice(0, 500) });
    atualizar('PatrimonioInventarios', inv);
    return true;
  });
}

// =====================================================================
// PALETES: etiquetas numeradas, captura pela transpaleteira e pontos
// =====================================================================
// Uma sequência junta um ou mais carregamentos da 967 e gera N etiquetas.
// Cada etiqueta tem um código único (PAL-AAAA-00001-03) que vai no QR Code.
// Regras da captura: cada etiqueta é capturada uma vez só, e o operador só
// passa para outra sequência depois de terminar a que começou.

const RE_ETIQUETA = /PAL-\d{4}-\d{5}-\d{2}/;
const REGRA_PALETES = { pal_pontos_palete: 1, pal_valor_ponto: 0 };
// Tamanho da etiqueta impressa, em milímetros
const ETIQUETA_PALETES = { pal_etq_largura: 96, pal_etq_altura: 96 };
const ETQ_MIN = 40;
const ETQ_MAX = 200;
const dois = (n) => String(n).padStart(2, '0');

function configPaletes(padrao) {
  const cfg = {};
  ler('Config').forEach((c) => { cfg[c.chave] = c.valor; });
  const r = {};
  Object.keys(padrao).forEach((k) => {
    const v = Number(cfg[k]);
    r[k] = cfg[k] !== undefined && cfg[k] !== '' && isFinite(v) ? v : padrao[k];
  });
  return r;
}

function regraPaletes() {
  return configPaletes(REGRA_PALETES);
}

function acaoPalEtiqueta() {
  return configPaletes(ETIQUETA_PALETES);
}

function acaoPalSalvarEtiqueta(d) {
  const medida = (v, nome) => {
    const n = Math.round(Number(String(v).replace(',', '.')) * 10) / 10;
    if (!isFinite(n) || n < ETQ_MIN || n > ETQ_MAX) throw new ErroApp('DADOS_INVALIDOS', nome + ': use de ' + ETQ_MIN + ' a ' + ETQ_MAX + ' mm.');
    return n;
  };
  const largura = medida(d.pal_etq_largura, 'Largura');
  const altura = medida(d.pal_etq_altura, 'Altura');
  return comTrava(() => {
    gravarConfig('pal_etq_largura', String(largura));
    gravarConfig('pal_etq_altura', String(altura));
    return configPaletes(ETIQUETA_PALETES);
  });
}

function registroSequencia(s) {
  return {
    id: s.id, numero: s.numero, carregamentos: s.carregamentos ? s.carregamentos.split(',') : [], destino: s.destino, box: s.box || '',
    paletes: Number(s.paletes) || 0, capturados: Number(s.capturados) || 0, situacao: s.situacao,
    criado_em: s.criado_em, criado_por: s.criado_por, concluido_em: s.concluido_em, obs: s.obs,
  };
}

function registroPalete(p) {
  return {
    codigo: p.codigo, palete: Number(p.palete), total: Number(p.total), situacao: p.situacao || 'pendente',
    capturado_em: p.capturado_em, usuario_nome: p.usuario_nome, pontos: Number(p.pontos) || 0, obs: p.obs,
  };
}

function sequenciaPorId(id) {
  const s = buscar('PalSequencias', 'id', String(id || ''))[0];
  if (!s) throw new ErroApp('NAO_ENCONTRADO', 'Sequência não encontrada.');
  return s;
}

const paletesDaSequencia = (id) => buscar('PalPaletes', 'sequencia_id', id).sort((a, b) => Number(a.palete) - Number(b.palete));
const comSequencia = (s) => Object.assign(registroSequencia(s), { itens: paletesDaSequencia(s.id).map(registroPalete) });

/** Regrava as etiquetas de uma sequência (são linhas seguidas) de uma vez só. */
function regravarPaletes(lista) {
  const ord = lista.slice().sort((a, b) => a._linha - b._linha);
  if (!ord.length) return;
  if (!ord.every((p, i) => p._linha === ord[0]._linha + i)) { ord.forEach((p) => atualizar('PalPaletes', p)); return; }
  aba('PalPaletes').getRange(ord[0]._linha, 1, ord.length, TABELAS.PalPaletes.length).setNumberFormat('@')
    .setValues(ord.map((p) => paraLinha('PalPaletes', p)));
  delete _tabelas.PalPaletes;
}

/** Sequência que o operador começou e ainda não terminou (fora a `exceto`). */
function sequenciaPendente(u, exceto) {
  return buscar('PalSequencias', 'situacao', 'aberta')
    .find((s) => s.id !== exceto && s.operadores.split(',').indexOf(u.id) >= 0) || null;
}

/** Capturas com capturado_em em [ini, fim). Entram em ordem, então lê de baixo para cima. */
function capturasEntre(ini, fim) {
  const sh = aba('PalCapturas');
  const ncol = TABELAS.PalCapturas.length;
  const col = TABELAS.PalCapturas.indexOf('capturado_em');
  const out = [];
  let fimBloco = sh.getLastRow();
  while (fimBloco >= 2) {
    const iniBloco = Math.max(2, fimBloco - 2999);
    const vals = sh.getRange(iniBloco, 1, fimBloco - iniBloco + 1, ncol).getValues();
    for (let i = vals.length - 1; i >= 0; i--) {
      const em = texto(vals[i][col]);
      if (em < ini) return out.reverse();
      if (em < fim) out.push(paraObjeto('PalCapturas', vals[i], iniBloco + i));
    }
    fimBloco = iniBloco - 1;
  }
  return out.reverse();
}

const RE_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
function periodoISO(d) {
  const ini = String(d.ini || '');
  const fim = String(d.fim || '');
  if (!RE_ISO.test(ini) || !RE_ISO.test(fim) || ini >= fim) throw new ErroApp('DADOS_INVALIDOS', 'Período inválido.');
  if (new Date(fim) - new Date(ini) > 93 * 86400000) throw new ErroApp('DADOS_INVALIDOS', 'Escolha um período de até 3 meses.');
  return { ini: ini, fim: fim };
}

/** Situação do operador: a sequência em andamento e o que ele fez desde `ini` (início do dia dele). */
function estadoOperador(u, ini) {
  const desde = RE_ISO.test(String(ini || '')) ? String(ini) : agoraISO().slice(0, 10);
  const hoje = capturasEntre(desde, '9999').filter((c) => c.usuario_id === u.id);
  const atual = sequenciaPendente(u, '');
  const seqs = {};
  hoje.forEach((c) => { seqs[c.sequencia_id] = true; });
  return {
    atual: atual ? comSequencia(atual) : null,
    hoje: { paletes: hoje.length, sequencias: Object.keys(seqs).length, pontos: hoje.reduce((t, c) => t + (Number(c.pontos) || 0), 0) },
    regra: regraPaletes(),
  };
}

/** Carregamento → número da sequência que já tem etiquetas (fora as canceladas). */
function carregamentosComEtiqueta() {
  const nums = coluna('PalSequencias', 'numero');
  const sit = coluna('PalSequencias', 'situacao');
  const m = {};
  coluna('PalSequencias', 'carregamentos').forEach((cs, i) => {
    if (sit[i] !== 'cancelada') cs.split(',').forEach((n) => { if (n) m[n] = nums[i]; });
  });
  return m;
}

/** Carregamentos da 967 com data no período, com a sequência de cada um. */
function acaoPalCarregamentos(d) {
  const ini = String(d.dataIni || '');
  const fim = String(d.dataFim || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ini) || !/^\d{4}-\d{2}-\d{2}$/.test(fim) || ini > fim) throw new ErroApp('DADOS_INVALIDOS', 'Período inválido.');
  const usados = carregamentosComEtiqueta();
  return ler('Carregamentos967').filter((c) => c.data_ref >= ini && c.data_ref <= fim).map((c) => ({
    numero: c.numero, destino: c.destino, rota: c.rota, peso: c.peso === '' ? null : Number(c.peso),
    data_ref: c.data_ref, sequencia: usados[c.numero] || '',
  })).sort((a, b) => (a.data_ref !== b.data_ref ? (a.data_ref < b.data_ref ? 1 : -1) : (a.numero < b.numero ? -1 : 1)));
}

function acaoPalGerar(d, u) {
  const nums = [];
  (d.carregamentos || []).forEach((n) => { n = String(n).trim(); if (nums.indexOf(n) < 0) nums.push(n); });
  if (!nums.length) throw new ErroApp('DADOS_INVALIDOS', 'Marque ao menos um carregamento.');
  if (nums.length > 30) throw new ErroApp('DADOS_INVALIDOS', 'Junte no máximo 30 carregamentos em uma sequência.');
  if (nums.some((n) => !RE_NUM20.test(n))) throw new ErroApp('DADOS_INVALIDOS', 'Número de carregamento inválido.');
  const destino = texto(d.destino).trim().toUpperCase().slice(0, 40);
  if (!destino) throw new ErroApp('DADOS_INVALIDOS', 'Informe o destino que vai na etiqueta.');
  const box = texto(d.box).trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9 -]{0,9}$/.test(box)) throw new ErroApp('DADOS_INVALIDOS', 'Informe o box (até 10 letras ou números).');
  const qtd = Number(d.paletes);
  if (!Number.isInteger(qtd) || qtd < 1 || qtd > 99) throw new ErroApp('DADOS_INVALIDOS', 'A quantidade de paletes deve ser de 1 a 99.');
  return comTrava(() => {
    const na967 = {};
    coluna('Carregamentos967', 'numero').forEach((n) => { na967[n] = true; });
    const fora = nums.filter((n) => !na967[n]);
    if (fora.length) throw new ErroApp('NAO_ENCONTRADO', 'Não está na 967: ' + fora.join(', ') + '.');
    const usados = carregamentosComEtiqueta();
    const ja = nums.filter((n) => usados[n]);
    if (ja.length) {
      throw new ErroApp('DUPLICADO', 'Já tem etiquetas: ' + ja.map((n) => n + ' (' + usados[n] + ')').join(', ')
        + '. Para gerar de novo, cancele a sequência antiga ou reimprima as etiquetas dela.');
    }
    const ano = agoraAviso(configAvisos().fuso).data.slice(0, 4);
    const doAno = coluna('PalSequencias', 'numero').filter((n) => n.indexOf('PAL-' + ano + '-') === 0).map((n) => Number(n.split('-')[2]) || 0);
    const numero = 'PAL-' + ano + '-' + String((doAno.length ? Math.max.apply(null, doAno) : 0) + 1).padStart(5, '0');
    const s = {
      id: uuid(), numero: numero, carregamentos: nums.join(','), destino: destino, box: box, paletes: qtd, capturados: 0,
      situacao: 'aberta', operadores: '', criado_em: agoraISO(), criado_por: u.nome, concluido_em: '', obs: '',
    };
    inserir('PalSequencias', [s]);
    const paletes = [];
    for (let i = 1; i <= qtd; i++) {
      paletes.push({ codigo: numero + '-' + dois(i), sequencia_id: s.id, numero: numero, palete: i, total: qtd, situacao: '' });
    }
    inserir('PalPaletes', paletes);
    return registroSequencia(s);
  });
}

/** Sequências criadas no período e todas as que ainda estão abertas. */
function acaoPalSequencias(d) {
  const p = periodoISO(d);
  return ler('PalSequencias').filter((s) => s.situacao === 'aberta' || (s.criado_em >= p.ini && s.criado_em < p.fim))
    .map(registroSequencia).sort((a, b) => (a.criado_em < b.criado_em ? 1 : -1));
}

function acaoPalSequencia(d) {
  return comSequencia(sequenciaPorId(d.id));
}

function motivoPal(d) {
  const m = texto(d.motivo).trim().slice(0, 300);
  if (!m) throw new ErroApp('DADOS_INVALIDOS', 'Informe o motivo.');
  return m;
}

/** Cancela uma sequência sem nenhum palete capturado: as etiquetas deixam de valer. */
function acaoPalCancelar(d, u) {
  const motivo = motivoPal(d);
  return comTrava(() => {
    const s = sequenciaPorId(d.id);
    if (s.situacao !== 'aberta') throw new ErroApp('DADOS_INVALIDOS', 'Só uma sequência aberta pode ser cancelada.');
    const capt = paletesDaSequencia(s.id).filter((p) => p.situacao === 'capturado').length;
    if (capt) throw new ErroApp('DADOS_INVALIDOS', 'Esta sequência já tem ' + capt + ' palete(s) capturado(s). Use "Encerrar" para dar baixa nos que faltam.');
    Object.assign(s, { situacao: 'cancelada', concluido_em: agoraISO(), obs: 'Cancelada por ' + u.nome + ': ' + motivo });
    atualizar('PalSequencias', s);
    return registroSequencia(s);
  });
}

/** Encerra uma sequência aberta dando baixa nos paletes não capturados (libera o operador). */
function acaoPalEncerrar(d, u) {
  const motivo = motivoPal(d);
  return comTrava(() => {
    const s = sequenciaPorId(d.id);
    if (s.situacao !== 'aberta') throw new ErroApp('DADOS_INVALIDOS', 'Esta sequência não está aberta.');
    const todos = paletesDaSequencia(s.id);
    const faltam = todos.filter((p) => p.situacao !== 'capturado');
    faltam.forEach((p) => { p.situacao = 'baixado'; p.obs = motivo; });
    regravarPaletes(todos);
    Object.assign(s, {
      situacao: 'concluida', concluido_em: agoraISO(), capturados: todos.length - faltam.length,
      obs: 'Encerrada por ' + u.nome + ' com ' + faltam.length + ' palete(s) sem captura: ' + motivo,
    });
    atualizar('PalSequencias', s);
    return comSequencia(s);
  });
}

/**
 * Captura de um palete pelo operador (QR Code da etiqueta).
 * Recusa: etiqueta já capturada, sequência cancelada, palete com baixa e
 * operador com outra sequência começada e não terminada.
 */
function acaoPalCapturar(d, u) {
  const m = String(d.codigo || '').toUpperCase().match(RE_ETIQUETA);
  if (!m) throw new ErroApp('ETIQUETA_INVALIDA', 'Esta não é uma etiqueta de palete do sistema.');
  const codigo = m[0];
  return comTrava(() => {
    const p = buscar('PalPaletes', 'codigo', codigo)[0];
    if (!p) throw new ErroApp('NAO_ENCONTRADO', 'Etiqueta ' + codigo + ' não encontrada.');
    const s = sequenciaPorId(p.sequencia_id);
    const nome = 'O palete ' + dois(p.palete) + '/' + dois(p.total) + ' da ' + s.numero;
    if (s.situacao === 'cancelada') throw new ErroApp('CANCELADA', 'A sequência ' + s.numero + ' foi cancelada. Esta etiqueta não vale mais.');
    if (p.situacao === 'capturado') {
      throw new ErroApp('JA_CAPTURADO', nome + ' já foi capturado' + (p.usuario_id === u.id ? ' por você.' : ' por ' + p.usuario_nome + '.'),
        { capturado_em: p.capturado_em });
    }
    if (p.situacao === 'baixado') throw new ErroApp('BAIXADO', nome + ' recebeu baixa: ' + p.obs);
    const pend = sequenciaPendente(u, s.id);
    if (pend) {
      throw new ErroApp('SEQUENCIA_PENDENTE', 'Termine primeiro a sequência ' + pend.numero + ' (' + pend.destino + '): faltam '
        + (Number(pend.paletes) - Number(pend.capturados)) + ' palete(s).', { numero: pend.numero });
    }
    const pontos = regraPaletes().pal_pontos_palete;
    Object.assign(p, { situacao: 'capturado', capturado_em: agoraISO(), usuario_id: u.id, usuario_nome: u.nome, pontos: pontos });
    atualizar('PalPaletes', p);
    inserir('PalCapturas', [{
      codigo: codigo, sequencia_id: s.id, numero: s.numero, destino: s.destino, usuario_id: u.id, usuario_nome: u.nome,
      capturado_em: p.capturado_em, pontos: pontos,
    }]);
    const todos = paletesDaSequencia(s.id);
    s.capturados = todos.filter((x) => x.situacao === 'capturado').length;
    const ops = s.operadores ? s.operadores.split(',') : [];
    if (ops.indexOf(u.id) < 0) ops.push(u.id);
    s.operadores = ops.join(',');
    const concluiu = todos.every((x) => x.situacao === 'capturado' || x.situacao === 'baixado');
    if (concluiu) { s.situacao = 'concluida'; s.concluido_em = agoraISO(); }
    atualizar('PalSequencias', s);
    return Object.assign(estadoOperador(u, d.ini), {
      capturado: registroPalete(p), sequencia: registroSequencia(s), concluiu: concluiu,
    });
  });
}

function acaoPalMinha(d, u) {
  return estadoOperador(u, d.ini);
}

/** Pontos por operador no período (pontos gravados na hora de cada captura). */
function acaoPalPontuacao(d) {
  const p = periodoISO(d);
  const regra = regraPaletes();
  const caps = capturasEntre(p.ini, p.fim);
  const por = {};
  caps.forEach((c) => {
    let o = por[c.usuario_id];
    if (!o) o = por[c.usuario_id] = { usuario_id: c.usuario_id, nome: c.usuario_nome, paletes: 0, seqs: {}, pontos: 0, primeiro: c.capturado_em, ultimo: '' };
    o.paletes++;
    o.seqs[c.sequencia_id] = true;
    o.pontos += Number(c.pontos) || 0;
    o.ultimo = c.capturado_em;
  });
  const operadores = Object.keys(por).map((k) => {
    const o = por[k];
    const pontos = Math.round(o.pontos * 100) / 100;
    return {
      usuario_id: o.usuario_id, nome: o.nome, paletes: o.paletes, sequencias: Object.keys(o.seqs).length,
      pontos: pontos, valor: Math.round(pontos * regra.pal_valor_ponto * 100) / 100, primeiro: o.primeiro, ultimo: o.ultimo,
    };
  }).sort((a, b) => b.pontos - a.pontos || (a.nome < b.nome ? -1 : 1));
  return {
    regra: regra, operadores: operadores,
    capturas: caps.slice(-5000).map((c) => ({
      codigo: c.codigo, numero: c.numero, destino: c.destino, usuario_nome: c.usuario_nome, capturado_em: c.capturado_em, pontos: Number(c.pontos) || 0,
    })),
  };
}

function acaoPalSalvarConfig(d) {
  const pts = Number(String(d.pal_pontos_palete).replace(',', '.'));
  const valor = Number(String(d.pal_valor_ponto).replace(',', '.'));
  if (!isFinite(pts) || pts <= 0 || pts > 1000) throw new ErroApp('DADOS_INVALIDOS', 'Pontos por palete: use um número maior que zero.');
  if (!isFinite(valor) || valor < 0 || valor > 1e6) throw new ErroApp('DADOS_INVALIDOS', 'Valor do ponto inválido.');
  return comTrava(() => {
    gravarConfig('pal_pontos_palete', String(pts));
    gravarConfig('pal_valor_ponto', String(valor));
    return regraPaletes();
  });
}

// =====================================================================
// PAINEL DE CONFERÊNCIA
// =====================================================================

const CONF_PARTES = ['conferentes', 'config', 'qualidade', 'historico', 'tempos'];
const CONF_PEDACO = 40000;

/** Devolve cada parte do painel como texto JSON (o site interpreta). */
function acaoConferenciaDados() {
  const pedacos = {};
  ler('ConfDados').forEach((r) => {
    if (CONF_PARTES.indexOf(r.parte) >= 0) (pedacos[r.parte] = pedacos[r.parte] || []).push(r);
  });
  const partes = {};
  Object.keys(pedacos).forEach((p) => {
    partes[p] = pedacos[p].sort((a, b) => Number(a.ordem) - Number(b.ordem)).map((r) => r.json).join('');
  });
  return { partes: partes, equipe: confEquipe() };
}

/** Equipe de conferência = colaboradores do setor CONFERENCIA (cadastro único de pessoas). */
function confEquipe() {
  const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().trim();
  return ler('ExpColaboradores').filter((c) => semAcento(c.setor) === 'CONFERENCIA')
    .map((c) => ({ chapa: c.chapa, nome: c.nome, funcao: c.funcao }));
}

/** Grava só as partes enviadas; as demais ficam como estão. */
function acaoConferenciaSalvar(d, u) {
  const novas = d.partes || {};
  const nomes = Object.keys(novas).filter((p) => CONF_PARTES.indexOf(p) >= 0);
  if (!nomes.length) throw new ErroApp('DADOS_INVALIDOS', 'Nada para salvar.');
  nomes.forEach((p) => {
    if (typeof novas[p] !== 'string') throw new ErroApp('DADOS_INVALIDOS', 'Dados do painel inválidos.');
    try { JSON.parse(novas[p]); } catch (e) { throw new ErroApp('DADOS_INVALIDOS', 'Dados do painel inválidos.'); }
  });
  return comTrava(() => {
    const agora = agoraISO();
    const linhas = ler('ConfDados').filter((r) => nomes.indexOf(r.parte) < 0);
    nomes.forEach((p) => {
      const t = novas[p];
      for (let i = 0, n = 0; i < t.length || n === 0; i += CONF_PEDACO, n++) {
        linhas.push({ parte: p, ordem: String(n), json: t.slice(i, i + CONF_PEDACO), alterado_em: agora, alterado_por: u.nome });
      }
    });
    substituirTabela('ConfDados', linhas);
    return { salvo_em: agora };
  });
}

// =====================================================================
// INSTALAÇÃO (rode uma vez pelo editor do Apps Script)
// =====================================================================

function instalar() {
  prepararPlanilha();
  if (ler('Usuarios').some((u) => u.perfil === 'admin')) {
    console.log('Planilha conferida. Já existe administrador; nenhum usuário foi criado.');
    return true;
  }
  if (/^TROQUE-/.test(LOGIN_INICIAL_ADMIN) || /^TROQUE-/.test(SENHA_INICIAL_ADMIN)) {
    throw new Error('Preencha LOGIN_INICIAL_ADMIN e SENHA_INICIAL_ADMIN no topo do código e rode de novo.');
  }
  criarAdminInicial(LOGIN_INICIAL_ADMIN, SENHA_INICIAL_ADMIN);
  console.log('Pronto! Entre no app com o login e a senha que você colocou no topo do código. '
    + 'Agora volte os dois valores para TROQUE-... e salve.');
  return true;
}

/** Cria o primeiro administrador, se ainda não houver nenhum. */
function criarAdminInicial(login, senha) {
  _tabelas = {};
  if (ler('Usuarios').some((u) => u.perfil === 'admin')) return false;
  inserir('Usuarios', [novoUsuario({ login: login, nome: 'Administrador', perfil: 'admin', senha: senha })]);
  return true;
}

/** Cria as abas e o cabeçalho (não mexe nos dados que já existem). */
function prepararPlanilha() {
  _tabelas = {};
  const planilha = SpreadsheetApp.getActive();
  Object.keys(TABELAS).forEach((nome) => {
    let sh = planilha.getSheetByName(nome);
    if (!sh) sh = planilha.insertSheet(nome);
    const cab = TABELAS[nome];
    sh.getRange(1, 1, sh.getMaxRows(), cab.length).setNumberFormat('@');
    sh.getRange(1, 1, 1, cab.length).setValues([cab]).setFontWeight('bold');
    sh.setFrozenRows(1);
  });
  if (!ler('Config').some((c) => c.chave === 'permitir_multiplas_equipes')) {
    inserir('Config', [{ chave: 'permitir_multiplas_equipes', valor: 'false' }]);
  }
  const padrao = planilha.getSheetByName('Página1') || planilha.getSheetByName('Sheet1');
  if (padrao && planilha.getSheets().length > 1 && padrao.getLastRow() === 0) planilha.deleteSheet(padrao);
}
