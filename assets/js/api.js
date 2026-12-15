// Comunicação com o servidor (Google Apps Script). Toda ação passa por aqui:
// o servidor confere o login e o perfil antes de ler ou gravar na planilha.
import { API_URL, modoTeste } from './config.js';

const CH_SESSAO = 'cd-sessao';

export class ErroApi extends Error {
  constructor(codigo, msg, detalhe) {
    super(msg);
    this.codigo = codigo;
    this.detalhe = detalhe;
  }
}

export function tokenSalvo() {
  try { return JSON.parse(localStorage.getItem(CH_SESSAO))?.token || null; } catch { return null; }
}
export function salvarToken(token) {
  localStorage.setItem(CH_SESSAO, JSON.stringify({ token }));
  esquecerMemoria();
}
export function apagarToken() {
  localStorage.removeItem(CH_SESSAO);
  esquecerMemoria();
}

// ---------- Memória das consultas ----------
// Trocar de tela não precisa buscar tudo de novo: a resposta fica na memória da
// página principal (nunca no aparelho) e vale para todas as telas. Qualquer
// gravação, entrar ou sair apaga a memória. { novo: true } busca sempre.
const MINUTO = 60000;
const VALE_POR = {
  versao: 60 * MINUTO, eu: 5 * MINUTO, minhaEquipe: 5 * MINUTO, minhasLeituras: 2 * MINUTO,
  painelOpcoes: 5 * MINUTO, painelDados: 2 * MINUTO, lerConfig: 5 * MINUTO, adminListar: 5 * MINUTO,
  acessosDados: 5 * MINUTO, patrimonioDados: 5 * MINUTO, patrimonioTermo: 5 * MINUTO, patrimonioInventario: 5 * MINUTO, expedicaoDados: 5 * MINUTO, conferenciaDados: 5 * MINUTO, palEtiqueta: 5 * MINUTO,
};
// Ações que não guardam resposta nem mudam o que as outras telas mostram
const SO_CONSULTA = ['conferirLeitura', 'leiturasEquipe', 'existentes967',
  'avisosDados', 'avisosSalvar', 'avisosInscrever', 'avisosTestar', 'avisosRemover',
  'palCarregamentos', 'palSequencias', 'palSequencia', 'palMinha', 'palPontuacao'];
// Gravações frequentes que só mudam uma consulta (as outras apagam tudo)
const MUDA_SO = {
  conferenciaSalvar: ['conferenciaDados'],
  expedicaoSalvar: ['expedicaoDados'],
  expedicaoSalvarDia: ['expedicaoDados'],
  patrimonioInventarioContar: ['patrimonioInventario'],
  patrimonioInventarioDesfazer: ['patrimonioInventario'],
  patrimonioInventarioJustificar: ['patrimonioInventario'],
  palCapturar: [],
};

function memoria() {
  try { return (window.top.memoriaCD ??= { itens: new Map(), vez: 0 }); } catch { return { itens: new Map(), vez: 0 }; }
}
/** Apaga as respostas guardadas; com `acoes`, só as dessas consultas. */
export function esquecerMemoria(acoes) {
  const m = memoria();
  m.vez++; // consulta em andamento não grava resposta antiga
  for (const k of [...m.itens.keys()]) {
    const nome = k.split('|')[0];
    if (acoes ? acoes.includes(nome) : nome !== 'versao') m.itens.delete(k);
  }
}
const chaveMemoria = (acao, dados) => `${acao}|${tokenSalvo() || ''}|${JSON.stringify(dados)}`;
/** Troca a resposta guardada depois de gravar, sem buscar tudo de novo. */
export function lembrar(acao, dados, resposta) {
  memoria().itens.set(chaveMemoria(acao, dados), { em: Date.now(), texto: JSON.stringify(resposta) });
}

/**
 * Chama uma ação do servidor. Erros de rede viram ErroApi('REDE');
 * recusas do servidor trazem o código (ex.: 'SEM_EQUIPE', 'OUTRA_EQUIPE').
 * O Apps Script pode levar alguns segundos para "acordar", por isso o limite é folgado.
 */
export async function api(acao, dados = {}, { tempo = 25000, novo = false } = {}) {
  const validade = VALE_POR[acao];
  if (!validade) {
    if (SO_CONSULTA.includes(acao)) return chamarServidor(acao, dados, tempo);
    esquecerMemoria(MUDA_SO[acao]); // antes também: a tela pode ser fechada no meio da gravação
    try {
      return await chamarServidor(acao, dados, tempo);
    } finally {
      esquecerMemoria(MUDA_SO[acao]);
    }
  }
  const m = memoria();
  const chave = chaveMemoria(acao, dados);
  const guardado = m.itens.get(chave);
  if (!novo && guardado && Date.now() - guardado.em < validade) return JSON.parse(guardado.texto);
  const vez = m.vez;
  const r = await chamarServidor(acao, dados, tempo);
  if (vez === m.vez) m.itens.set(chave, { em: Date.now(), texto: JSON.stringify(r) });
  return r;
}

async function chamarServidor(acao, dados, tempo) {
  const corpo = { acao, dados, token: tokenSalvo() };
  let resp;
  if (modoTeste()) {
    const { chamar } = await import('./simulador.js');
    try { resp = await chamar(corpo); } catch (e) {
      if (e instanceof TypeError) throw new ErroApi('REDE', 'Sem conexão com o servidor.');
      throw e;
    }
  } else {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), tempo);
    let r;
    try {
      // text/plain evita a checagem extra de CORS que o Apps Script não responde
      r = await fetch(API_URL, {
        method: 'POST',
        body: JSON.stringify(corpo),
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        signal: ctrl.signal,
      });
    } catch {
      throw new ErroApi('REDE', 'Sem conexão com o servidor.');
    } finally {
      clearTimeout(t);
    }
    try {
      resp = await r.json();
    } catch {
      throw new ErroApi('SERVIDOR', 'O servidor respondeu algo inesperado. Confira a implantação do Apps Script (veja o README).');
    }
  }
  if (!resp.ok) throw new ErroApi(resp.erro, resp.msg, resp.detalhe);
  return resp.dados;
}

// Faixa de aviso no modo de teste, em todas as páginas
if (modoTeste()) {
  const faixa = () => {
    if (document.getElementById('faixa-teste')) return;
    const el = document.createElement('div');
    el.id = 'faixa-teste';
    el.innerHTML = 'MODO DE TESTE · os dados ficam só neste navegador <button type="button">Apagar dados de teste</button>';
    el.querySelector('button').onclick = async () => {
      if (!confirm('Apagar todos os usuários, equipes e leituras do modo de teste?')) return;
      const { zerar } = await import('./simulador.js');
      zerar();
      apagarToken();
      localStorage.removeItem('cd-perfil');
      location.href = new URL('../../index.html', import.meta.url).href;
    };
    document.body.appendChild(el);
  };
  if (document.body) faixa(); else document.addEventListener('DOMContentLoaded', faixa);
}
