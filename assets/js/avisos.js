// Notificações neste aparelho (avisos da chamada). Quem manda o aviso é o
// servidor; o service worker mostra, mesmo com o aplicativo fechado.
import { api } from './api.js';

const CH_ATIVO = 'cd-avisos';        // '1' = a pessoa ativou neste aparelho
const CH_CONFIRMADO = 'cd-avisos-em'; // último dia e conta em que o servidor confirmou
const topo = window.top; // a permissão é pedida pela página principal

export const avisosPossiveis = () => 'Notification' in topo && 'serviceWorker' in navigator && 'PushManager' in topo;
export const avisosBloqueados = () => avisosPossiveis() && topo.Notification.permission === 'denied';
export const avisosAtivos = () => {
  try { return avisosPossiveis() && topo.Notification.permission === 'granted' && localStorage.getItem(CH_ATIVO) === '1'; } catch { return false; }
};

async function inscricao() {
  const reg = await navigator.serviceWorker.getRegistration(new URL('../../', import.meta.url).href);
  return { reg, sub: await reg?.pushManager.getSubscription() };
}

const textoDaChave = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const bytesDaChave = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

async function registrar(chave) {
  let { reg, sub } = await inscricao();
  if (!reg) throw new Error('O aplicativo ainda está sendo preparado. Feche, abra de novo e tente outra vez.');
  // Chave do servidor trocada: a inscrição antiga não serve mais
  if (sub?.options?.applicationServerKey && textoDaChave(sub.options.applicationServerKey) !== chave) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytesDaChave(chave) });
  await api('avisosInscrever', { endereco: sub.endpoint });
}

/** Precisa ser chamada logo após um toque na tela (o navegador exige). */
export async function ativarAvisos(chave) {
  const permissao = await topo.Notification.requestPermission();
  if (permissao !== 'granted') throw new Error('A permissão de notificação não foi dada neste aparelho.');
  try {
    await registrar(chave);
  } catch (e) {
    if (e.name === 'AbortError' || e.name === 'NotSupportedError') throw new Error('Este aparelho não tem o serviço de notificações do navegador.');
    throw e;
  }
  localStorage.setItem(CH_ATIVO, '1');
}

export async function desativarAvisos() {
  const { sub } = await inscricao();
  localStorage.removeItem(CH_ATIVO);
  localStorage.removeItem(CH_CONFIRMADO);
  if (!sub) return;
  await api('avisosRemover', { endereco: sub.endpoint });
  await sub.unsubscribe();
}

export async function testarAviso() {
  const { sub } = await inscricao();
  return api('avisosTestar', { endereco: sub?.endpoint || '' });
}

/** Uma vez por dia, confirma a inscrição no servidor (o navegador pode trocar o endereço). */
export async function manterAvisos(usuario) {
  if (!avisosAtivos()) return;
  const marca = `${new Date().toDateString()}|${usuario.id}`;
  if (localStorage.getItem(CH_CONFIRMADO) === marca) return;
  try {
    await registrar((await api('avisosDados')).chave);
    localStorage.setItem(CH_CONFIRMADO, marca);
  } catch { /* tenta de novo na próxima abertura */ }
}

/** Ao sair da conta, este aparelho para de receber. Volta no próximo login. */
export async function pausarAvisos() {
  if (!avisosAtivos()) return;
  localStorage.removeItem(CH_CONFIRMADO);
  const { sub } = await inscricao();
  if (sub) await api('avisosRemover', { endereco: sub.endpoint });
}
