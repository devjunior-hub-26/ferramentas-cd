// =========================================================
//  MENU LATERAL DO SISTEMA
//  Para adicionar uma tela: inclua um item no grupo certo e crie a pasta
//  /tools/<id>/ com um index.html (veja docs/NOVA-FERRAMENTA.md).
//
//  id       identificador único (sem espaço)
//  nome     texto no menu e no título da tela
//  icone    nome de um ícone de assets/js/icones.js
//  link     caminho da página a partir da raiz do site
//  aba      seção da página que o item abre (data-aba)
//  perfis   perfis que veem o item: 'admin', 'lider', 'carregador'
//  soAdmin  true = só o administrador, nunca liberado na tela Acessos
//
//  Na tela Acessos o administrador pode escolher, conta por conta, quais
//  itens cada pessoa vê; sem escolha, vale "perfis". O servidor confere de
//  novo (campo "telas" das ações em apps-script/Codigo.gs).
// =========================================================
const OPERA = ['lider', 'carregador'];
const GESTAO = ['admin', 'lider'];
const ADMIN = ['admin'];
const QR = 'tools/carregamento/';
const PAINEL = 'tools/carregamento/painel.html';
const QUADRO = 'tools/expedicao/';
const EQUIPES = 'tools/admin/';
const CONF = 'tools/conferencia/';
const IMPORTACOES = 'tools/importacoes/';
const ACESSOS = 'tools/acessos/';
const PATRIMONIO = 'tools/patrimonio/';
const PALETES = 'tools/paletes/';

export const MENU = [
  { grupo: 'Operação', itens: [
    { id: 'ler', nome: 'Leitura de QR', icone: 'qr', link: QR, aba: 'ler', perfis: OPERA },
    { id: 'minhas', nome: 'Leituras da equipe', icone: 'prancheta', link: QR, aba: 'minhas', perfis: OPERA },
    { id: 'corrigir', nome: 'Corrigir leituras', icone: 'ferramenta', link: QR, aba: 'equipe', perfis: ['lider'] },
  ] },
  { grupo: 'Expedição', itens: [
    { id: 'prod', nome: 'Produtividade', icone: 'grafico', link: PAINEL, aba: 'prod', perfis: GESTAO },
    { id: 'lanc', nome: 'Lançamentos', icone: 'lista', link: PAINEL, aba: 'lanc', perfis: GESTAO },
    { id: 'carr', nome: 'Carregamentos', icone: 'caixa', link: PAINEL, aba: 'carr', perfis: GESTAO },
    { id: 'leit', nome: 'Leituras', icone: 'qr', link: PAINEL, aba: 'leit', perfis: GESTAO },
    { id: 'div', nome: 'Divergências', icone: 'alerta', link: PAINEL, aba: 'div', perfis: ADMIN },
    { id: 'config', nome: 'Configurações', icone: 'engrenagem', link: PAINEL, aba: 'config', perfis: ADMIN },
  ] },
  { grupo: 'Pessoas', itens: [
    { id: 'org', nome: 'Organograma', icone: 'organograma', link: QUADRO, aba: 'org', perfis: ADMIN },
    { id: 'att', nome: 'Chamada', icone: 'prancheta', link: QUADRO, aba: 'att', perfis: ADMIN },
    { id: 'hist', nome: 'Histórico de chamadas', icone: 'relogio', link: QUADRO, aba: 'hist', perfis: ADMIN },
    { id: 'ferias', nome: 'Férias', icone: 'calendario', link: QUADRO, aba: 'ferias', perfis: ADMIN },
    { id: 'cfg', nome: 'Colaboradores', icone: 'usuarios', link: QUADRO, aba: 'cfg', perfis: ADMIN },
    { id: 'acessos', nome: 'Acessos', icone: 'cadeado', link: ACESSOS, aba: 'acessos', perfis: ADMIN, soAdmin: true },
    { id: 'equipes', nome: 'Equipes', icone: 'equipe', link: EQUIPES, aba: 'equipes', perfis: ADMIN },
    { id: 'eq-hist', nome: 'Histórico de equipes', icone: 'relogio', link: EQUIPES, aba: 'historico', perfis: ADMIN },
  ] },
  { grupo: 'Conferência', itens: [
    { id: 'cf-painel', nome: 'Painel de pontuação', icone: 'grafico', link: CONF, aba: 'painel', perfis: ADMIN },
    { id: 'cf-conferentes', nome: 'Conferentes', icone: 'usuarios', link: CONF, aba: 'conferentes', perfis: ADMIN },
    { id: 'cf-metas', nome: 'Metas', icone: 'alvo', link: CONF, aba: 'metas', perfis: ADMIN },
    { id: 'cf-acomp', nome: 'Acompanhamento', icone: 'tendencia', link: CONF, aba: 'acomp', perfis: ADMIN },
    { id: 'cf-qualidade', nome: 'Qualidade', icone: 'escudo', link: CONF, aba: 'qualidade', perfis: ADMIN },
    { id: 'cf-lanc', nome: 'Erros e transportadora', icone: 'alerta', link: CONF, aba: 'lanc', perfis: ADMIN },
    { id: 'cf-tempos', nome: 'Tempos', icone: 'relogio', link: CONF, aba: 'tempos', perfis: ADMIN },
    { id: 'cf-historico', nome: 'Histórico de pontuação', icone: 'calendario', link: CONF, aba: 'historico', perfis: ADMIN },
    { id: 'cf-feedback', nome: 'Feedback', icone: 'mensagem', link: CONF, aba: 'feedback', perfis: ADMIN },
    { id: 'cf-config', nome: 'Configuração da conferência', icone: 'engrenagem', link: CONF, aba: 'config', perfis: ADMIN },
  ] },
  { grupo: 'Patrimônio', itens: [
    { id: 'coletores', nome: 'Coletores', icone: 'coletor', link: PATRIMONIO, aba: 'coletores', perfis: ADMIN },
    { id: 'termos', nome: 'Termos de responsabilidade', icone: 'caneta', link: PATRIMONIO, aba: 'termos', perfis: ADMIN },
    { id: 'inventario', nome: 'Inventário de coletores', icone: 'lista', link: PATRIMONIO, aba: 'inventario', perfis: ADMIN },
  ] },
  { grupo: 'Paletes', itens: [
    { id: 'pal-capturar', nome: 'Capturar paletes', icone: 'qr', link: PALETES, aba: 'capturar', perfis: ['admin', 'lider', 'carregador'] },
    { id: 'pal-etiquetas', nome: 'Gerar etiquetas', icone: 'etiqueta', link: PALETES, aba: 'etiquetas', perfis: GESTAO },
    { id: 'pal-sequencias', nome: 'Sequências de etiquetas', icone: 'lista', link: PALETES, aba: 'sequencias', perfis: GESTAO },
    { id: 'pal-pontos', nome: 'Pontuação dos operadores', icone: 'grafico', link: PALETES, aba: 'pontos', perfis: GESTAO },
    { id: 'pal-config', nome: 'Configuração dos pontos', icone: 'engrenagem', link: PALETES, aba: 'config', perfis: ADMIN },
  ] },
  { grupo: 'Dados', itens: [
    { id: 'importacoes', nome: 'Importações', icone: 'upload', link: IMPORTACOES, aba: 'importar', perfis: ADMIN },
  ] },
];

/** Grupos do menu só com os itens que o perfil pode usar. */
export function menuDoPerfil(perfil) {
  return MENU.map((g) => ({ grupo: g.grupo, itens: g.itens.filter((i) => i.perfis.includes(perfil)) }))
    .filter((g) => g.itens.length);
}

/** Itens que a conta pode abrir: a escolha da tela Acessos ou, sem ela, o perfil. */
export function itemLiberado(item, usuario) {
  if (usuario.perfil === 'admin' || !usuario.telas?.length) return item.perfis.includes(usuario.perfil);
  return !item.soAdmin && usuario.telas.includes(item.id);
}

/** Menu da conta logada. */
export function menuDoUsuario(usuario) {
  return MENU.map((g) => ({ grupo: g.grupo, itens: g.itens.filter((i) => itemLiberado(i, usuario)) }))
    .filter((g) => g.itens.length);
}
