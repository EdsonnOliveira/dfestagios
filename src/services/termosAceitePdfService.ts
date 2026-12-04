import jsPDF from 'jspdf';
import { TERMOS_CLAUSULAS, VERSAO_TERMOS } from '../constants/termosContratacao';

export type TermosAceitePdfInput = {
  razaoSocial: string;
  nomeFantasia: string;
  cnpj: string;
  nomeSignatario: string;
  cargoSignatario?: string;
  emailSignatario?: string;
  aceitoEm: Date;
  versaoTermos?: string;
  logoDataUrl?: string;
};

const CLAUSULA_ORDINALS: Record<number, string> = {
  1: 'PRIMEIRA',
  2: 'SEGUNDA',
  3: 'TERCEIRA',
  4: 'QUARTA',
  5: 'QUINTA',
  6: 'SEXTA',
  7: 'SÉTIMA',
  8: 'OITAVA',
  9: 'NONA',
  10: 'DÉCIMA',
  11: 'DÉCIMA PRIMEIRA',
  12: 'DÉCIMA SEGUNDA',
};

function formatDateBr(date: Date): string {
  return date.toLocaleDateString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function formatTimeBr(date: Date): string {
  return date.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export async function loadTermosLogoDataUrl(): Promise<string | undefined> {
  if (typeof window === 'undefined') return undefined;
  let objectUrl: string | undefined;
  try {
    const res = await fetch('/logo.png');
    if (!res.ok) return undefined;
    const blob = await res.blob();
    objectUrl = URL.createObjectURL(blob);
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('logo load failed'));
      img.src = objectUrl!;
    });
    const maxWidth = 800;
    const scale = Math.min(1, maxWidth / image.naturalWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);
    const context = canvas.getContext('2d');
    if (!context) {
      URL.revokeObjectURL(objectUrl);
      return undefined;
    }
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    URL.revokeObjectURL(objectUrl);
    return canvas.toDataURL('image/jpeg', 0.85);
  } catch {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    return undefined;
  }
}

export async function generateTermosAceitePdfBlob(
  input: TermosAceitePdfInput
): Promise<Blob> {
  const doc = new jsPDF('p', 'mm', 'a4');
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 20;
  const contentWidth = pageWidth - margin * 2;
  let y = 34;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 20) {
      doc.addPage();
      y = 26;
    }
  };

  const writeWrapped = (
    text: string,
    options?: { fontSize?: number; fontStyle?: 'normal' | 'bold' | 'italic' }
  ) => {
    const fontSize = options?.fontSize ?? 10;
    const fontStyle = options?.fontStyle ?? 'normal';
    doc.setFont('helvetica', fontStyle);
    doc.setFontSize(fontSize);
    const lines = doc.splitTextToSize(text, contentWidth) as string[];
    for (const line of lines) {
      ensureSpace(6);
      doc.text(line, margin, y);
      y += 5;
    }
  };

  const writeCentered = (
    text: string,
    options?: { fontSize?: number; fontStyle?: 'normal' | 'bold' | 'italic' }
  ) => {
    const fontSize = options?.fontSize ?? 10;
    const fontStyle = options?.fontStyle ?? 'normal';
    doc.setFont('helvetica', fontStyle);
    doc.setFontSize(fontSize);
    const lines = doc.splitTextToSize(text, contentWidth) as string[];
    for (const line of lines) {
      ensureSpace(6);
      doc.text(line, pageWidth / 2, y, { align: 'center' });
      y += 5;
    }
  };

  doc.setTextColor(0, 0, 0);
  writeCentered('REGRAS GERAIS E TERMOS', { fontSize: 15, fontStyle: 'bold' });
  writeCentered('DE CONTRATAÇÃO', { fontSize: 15, fontStyle: 'bold' });
  y += 2;
  writeCentered('Termo de ciência e aceite da empresa contratante', {
    fontSize: 11,
    fontStyle: 'italic',
  });
  y += 6;

  writeWrapped(`Razão social: ${input.razaoSocial}`, { fontStyle: 'bold' });
  writeWrapped(`Nome Fantasia: ${input.nomeFantasia || ''}`, {
    fontStyle: 'bold',
  });
  writeWrapped(`CNPJ: ${input.cnpj}`, { fontStyle: 'bold' });
  y += 6;

  for (const clausula of TERMOS_CLAUSULAS) {
    ensureSpace(14);
    const ordinal = CLAUSULA_ORDINALS[clausula.numero] ?? `${clausula.numero}`;
    writeWrapped(`CLÁUSULA ${ordinal} – ${clausula.titulo.toUpperCase()}`, {
      fontSize: 11,
      fontStyle: 'bold',
    });
    y += 1;
    for (const paragrafo of clausula.paragrafos) {
      writeWrapped(paragrafo, { fontSize: 10 });
      y += 3;
    }
    y += 2;
  }

  ensureSpace(110);
  y += 4;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  doc.line(margin, y, pageWidth - margin, y);
  y += 8;

  writeWrapped('REGISTRO DE ACEITE', { fontSize: 12, fontStyle: 'bold' });
  y += 2;
  writeWrapped(
    'Declaro, na qualidade de representante da empresa CONTRATANTE, que li, compreendi e concordo integralmente com as cláusulas deste instrumento, comprometendo-me a observar suas disposições e a legislação aplicável.',
    { fontSize: 10 }
  );
  y += 3;
  writeWrapped(`Signatário: ${input.nomeSignatario}`, { fontStyle: 'bold' });
  if (input.cargoSignatario?.trim()) {
    writeWrapped(`Cargo: ${input.cargoSignatario}`);
  }
  if (input.emailSignatario?.trim()) {
    writeWrapped(`E-mail: ${input.emailSignatario}`);
  }
  writeWrapped(`Data do aceite: ${formatDateBr(input.aceitoEm)}`);
  writeWrapped(`Horário do aceite: ${formatTimeBr(input.aceitoEm)}`);
  writeWrapped(`Versão dos termos: ${input.versaoTermos ?? VERSAO_TERMOS}`);
  y += 10;

  ensureSpace(42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(0, 0, 0);
  doc.text('Assinatura eletrônica do representante', margin, y);
  y += 16;
  doc.setFont('times', 'italic');
  doc.setFontSize(16);
  doc.text(input.nomeSignatario, pageWidth / 2, y, { align: 'center' });
  y += 4;
  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.3);
  const signatureLineWidth = 90;
  const lineStartX = pageWidth / 2 - signatureLineWidth / 2;
  const lineEndX = pageWidth / 2 + signatureLineWidth / 2;
  doc.line(lineStartX, y, lineEndX, y);
  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(input.nomeSignatario, pageWidth / 2, y, { align: 'center' });
  y += 4;
  const cargoLabel = input.cargoSignatario?.trim()
    ? `${input.cargoSignatario.trim()} — ${
        input.nomeFantasia?.trim() || input.razaoSocial
      } — CNPJ ${input.cnpj}`
    : `${input.nomeFantasia?.trim() || input.razaoSocial} — CNPJ ${input.cnpj}`;
  doc.text(cargoLabel, pageWidth / 2, y, { align: 'center' });

  const totalPages = doc.getNumberOfPages();
  for (let pageIndex = 1; pageIndex <= totalPages; pageIndex += 1) {
    doc.setPage(pageIndex);
    if (input.logoDataUrl) {
      const logoWidth = pageIndex === 1 ? 62 : 48;
      const logoHeight = logoWidth / 2.32;
      const logoX = pageWidth / 2 - logoWidth / 2;
      const logoY = pageIndex === 1 ? 8 : 6;
      const imageFormat = input.logoDataUrl.startsWith('data:image/jpeg')
        ? 'JPEG'
        : 'PNG';
      doc.addImage(
        input.logoDataUrl,
        imageFormat,
        logoX,
        logoY,
        logoWidth,
        logoHeight
      );
    } else {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(0, 64, 133);
      doc.text('DF ESTÁGIOS', pageWidth / 2, pageIndex === 1 ? 12 : 10, {
        align: 'center',
      });
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(160, 140, 40);
      doc.text('AGÊNCIA DE INTEGRAÇÃO', pageWidth / 2, pageIndex === 1 ? 16 : 14, {
        align: 'center',
      });
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(110, 110, 110);
    doc.text(
      `Rubrica eletrônica: ${input.nomeSignatario} — ${formatDateBr(
        input.aceitoEm
      )} ${formatTimeBr(input.aceitoEm)}`,
      margin,
      pageHeight - 10,
      { align: 'left' }
    );
    doc.text(
      `DF Estágios • Termos de contratação  |  ${pageIndex}`,
      pageWidth - margin,
      pageHeight - 10,
      { align: 'right' }
    );
  }

  return doc.output('blob');
}

export function downloadBlobAsFile(blob: Blob, fileName: string): void {
  if (typeof window === 'undefined') return;
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objUrl);
}
