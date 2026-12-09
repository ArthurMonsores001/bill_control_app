import { TAMANHO_MAX_IMG_PX, QUALIDADE_JPEG, QUALIDADE_ANALISE, IDB_NOME } from '../constants.js';
import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

/* ===================== IndexedDB ===================== */

function abrirIdb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NOME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('imagens');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txImagem(modo, acao) {
  return abrirIdb().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction('imagens', modo);
    const pedido = acao(tx.objectStore('imagens'));
    tx.oncomplete = () => { db.close(); resolve(pedido ? pedido.result : undefined); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  }));
}

export const salvarImagem = (id, blob) => txImagem('readwrite', (st) => st.put(blob, id));
export const obterImagem = (id) => txImagem('readonly', (st) => st.get(id));
export const excluirImagem = (id) => txImagem('readwrite', (st) => st.delete(id));

/* ===================== compressão ===================== */

export async function comprimirImagem(arquivo, maxPx = TAMANHO_MAX_IMG_PX, qualidade = QUALIDADE_JPEG) {
  const url = URL.createObjectURL(arquivo);
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('imagem inválida'));
      i.src = url;
    });
    const escala = Math.min(1, maxPx / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * escala));
    canvas.height = Math.max(1, Math.round(img.height * escala));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', qualidade));
    if (!blob) throw new Error('falha ao comprimir');
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/* ===================== pdf para base64 ===================== */

/** Primeira pagina do PDF como JPEG em base64 (PNG passaria fácil de 4 MB). */
export async function pdfParaBase64(file) {
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjsLib.getDocument({ data: buffer }).promise;
  const page = await pdf.getPage(1);
  const viewport = page.getViewport({ scale: 2.0 });
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  await page.render({ canvasContext: canvas.getContext('2d'), viewport }).promise;
  return canvas.toDataURL('image/jpeg', QUALIDADE_ANALISE).split(',')[1];
}