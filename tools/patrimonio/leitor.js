// Leitura do número de série pela câmera (código de barras ou QR Code).
// Bipador de coletor não precisa disto: ele já escreve no campo como teclado.
import { $ } from '../../assets/js/ui.js';

let leitor = null;

async function parar() {
  if (!leitor) return;
  try { await leitor.stop(); leitor.clear(); } catch { /* já parado */ }
  leitor = null;
}

/** Abre a câmera e devolve o texto lido, ou null se a pessoa cancelar. */
export function lerCodigo(dica = 'Aponte a câmera para a etiqueta com o número de série.') {
  const dlg = $('#dlg-leitor');
  return new Promise((resolve) => {
    let feito = false;
    const fim = async (texto) => {
      if (feito) return;
      feito = true;
      await parar();
      if (dlg.open) dlg.close();
      resolve(texto);
    };
    $('#leitor-cancelar').onclick = () => fim(null);
    dlg.oncancel = (ev) => { ev.preventDefault(); fim(null); };
    $('#leitor-msg').textContent = dica;
    dlg.showModal();
    if (typeof Html5Qrcode === 'undefined') {
      $('#leitor-msg').textContent = 'O leitor da câmera não carregou (sem internet). Digite o número.';
      return;
    }
    const F = Html5QrcodeSupportedFormats;
    leitor = new Html5Qrcode('leitor-camera', {
      verbose: false,
      formatsToSupport: [F.CODE_128, F.CODE_39, F.CODE_93, F.EAN_13, F.EAN_8, F.UPC_A, F.ITF, F.CODABAR, F.QR_CODE, F.DATA_MATRIX, F.PDF_417],
      // No Android, o leitor do próprio sistema é mais rápido com código de barras
      experimentalFeatures: { useBarCodeDetectorIfSupported: true },
    });
    leitor.start(
      { facingMode: 'environment' },
      { fps: 12, qrbox: (w, h) => ({ width: Math.floor(w * 0.86), height: Math.floor(Math.min(h * 0.5, w * 0.5)) }) },
      (texto) => { navigator.vibrate?.(80); fim(texto.trim()); },
      () => {},
    ).catch(() => {
      $('#leitor-msg').textContent = 'Não foi possível abrir a câmera. Permita o uso da câmera ou digite o número.';
    });
  });
}
