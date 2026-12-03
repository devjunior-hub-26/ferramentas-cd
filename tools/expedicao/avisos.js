// Cartão "Avisos da chamada" da tela Chamada.
import { api, mensagemErro } from '../../assets/js/auth.js';
import { $, $$, toast } from '../../assets/js/ui.js';
import { avisosPossiveis, avisosBloqueados, avisosAtivos, ativarAvisos, desativarAvisos, testarAviso } from '../../assets/js/avisos.js';

let dados = null;

function mostrar() {
  const ativo = avisosAtivos();
  $('#av-situacao').textContent = ativo ? 'Ativos neste aparelho' : 'Desativados neste aparelho';
  $('#av-situacao').className = `selo ${ativo ? 'sucesso' : 'neutro'}`;
  $('#av-ativar').hidden = ativo;
  $('#av-ativar').disabled = !dados || !avisosPossiveis() || avisosBloqueados();
  $('#av-testar').hidden = !ativo;
  $('#av-desativar').hidden = !ativo;
  let recado = '';
  if (!avisosPossiveis()) recado = 'Este navegador não recebe notificações. No iPhone, instale o aplicativo na tela de início e abra por lá.';
  else if (avisosBloqueados()) recado = 'As notificações estão bloqueadas neste aparelho. Libere nas configurações do aplicativo ou do site.';
  else if (dados && !dados.servidor_ligado) recado = 'O envio automático ainda não está ligado no servidor: execute a função ligarAvisos no Apps Script.';
  $('#av-recado').textContent = recado;
  $('#av-recado').hidden = !recado;
}

function preencher(d) {
  dados = d;
  $('#av-ligado').checked = d.ligado;
  $('#av-hora').value = d.hora;
  $$('#av-dias input').forEach((x) => { x.checked = d.dias.includes(Number(x.value)); });
  $('#av-salvar').disabled = false;
  mostrar();
}

/** Desativa o botão enquanto trabalha e mostra o erro, se houver. */
async function fazer(botao, fn, ok) {
  botao.disabled = true;
  try {
    await fn();
    if (ok) toast(ok, 'sucesso');
  } catch (e) {
    toast(mensagemErro(e), 'erro', 6000);
  } finally {
    botao.disabled = false;
    mostrar();
  }
}

// Só fala com o servidor quando a pessoa abre o cartão
$('#avisos').addEventListener('toggle', async () => {
  if (!$('#avisos').open || dados) return;
  try {
    preencher(await api('avisosDados'));
  } catch (e) {
    $('#av-recado').textContent = e.codigo === 'ACAO_INVALIDA' ? 'O servidor precisa ser atualizado: publique a Nova versão do Apps Script.' : mensagemErro(e);
    $('#av-recado').hidden = false;
  }
});
$('#av-ativar').addEventListener('click', (ev) => fazer(ev.currentTarget, () => ativarAvisos(dados.chave), 'Avisos ativados neste aparelho.'));
$('#av-desativar').addEventListener('click', (ev) => fazer(ev.currentTarget, desativarAvisos, 'Avisos desativados neste aparelho.'));
$('#av-testar').addEventListener('click', (ev) => fazer(ev.currentTarget, testarAviso, 'Aviso de teste enviado.'));
$('#av-salvar').addEventListener('click', (ev) => fazer(ev.currentTarget, async () => {
  preencher(await api('avisosSalvar', {
    ligado: $('#av-ligado').checked, hora: $('#av-hora').value,
    dias: $$('#av-dias input').filter((x) => x.checked).map((x) => Number(x.value)),
    fuso: Intl.DateTimeFormat().resolvedOptions().timeZone,
  }));
}, 'Horário do aviso salvo.'));
mostrar();
