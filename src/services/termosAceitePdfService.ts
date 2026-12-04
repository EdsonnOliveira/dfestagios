import jsPDF from 'jspdf';
import {
  TERMOS_CLAUSULAS,
  VERSAO_TERMOS,
} from '../constants/termosContratacao';

export type TermosAceitePdfAssets = {
  logoDataUrl: string;
  watermarkDataUrl: string;
  regularFontBase64: string;
  boldFontBase64: string;
  signatureFontBase64: string;
};

export type TermosAceitePdfInput = {
  razaoSocial: string;
  nomeFantasia: string;
  cnpj: string;
  nomeSignatario: string;
  cargoSignatario?: string;
  emailSignatario?: string;
  aceitoEm: Date;
  versaoTermos?: string;
  assets?: TermosAceitePdfAssets;
};

type RgbColor = [number, number, number];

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

const NAME_CONNECTORS = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);
const NAVY: RgbColor = [23, 54, 93];
const BLUE: RgbColor = [0, 112, 192];
const BLACK: RgbColor = [0, 0, 0];
const GRAY: RgbColor = [100, 100, 100];

const MARGIN_X = 65.2;
const BORDER_OFFSET = 24;
const LINE_HEIGHT = 15.05;
const PARAGRAPH_GAP = 5.05;
const HEADING_TO_BODY = 19;
const CLAUSE_GAP = 24.1;
const FIRST_PAGE_START = 164;
const NEXT_PAGE_START = 147.1;
const KEEP_TOGETHER_LIMIT = 740;
const PAGE_BOTTOM_LIMIT = 780;
const FOOTER_BASELINE = 803.1;
const BODY_FONT_SIZE = 11;
const WRAP_TOLERANCE = 7.9;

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

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter((part) => part && !NAME_CONNECTORS.has(part.toLowerCase()))
    .map((part) => part.charAt(0).toUpperCase())
    .join('')
    .slice(0, 3);
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function fetchAsDataUrl(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`asset load failed: ${url}`);
  return blobToDataUrl(await res.blob());
}

async function fetchAsBase64(url: string): Promise<string> {
  const dataUrl = await fetchAsDataUrl(url);
  return dataUrl.slice(dataUrl.indexOf(',') + 1);
}

export async function loadTermosAceitePdfAssets(): Promise<
  TermosAceitePdfAssets | undefined
> {
  if (typeof window === 'undefined') return undefined;
  try {
    const [
      logoDataUrl,
      watermarkDataUrl,
      regularFontBase64,
      boldFontBase64,
      signatureFontBase64,
    ] = await Promise.all([
      fetchAsDataUrl('/templates/termos-logo.png'),
      fetchAsDataUrl('/templates/termos-marca-dagua.png'),
      fetchAsBase64('/fonts/Carlito-Regular.ttf'),
      fetchAsBase64('/fonts/Carlito-Bold.ttf'),
      fetchAsBase64('/fonts/DancingScript-Regular.ttf'),
    ]);
    return {
      logoDataUrl,
      watermarkDataUrl,
      regularFontBase64,
      boldFontBase64,
      signatureFontBase64,
    };
  } catch {
    return undefined;
  }
}

export function generateTermosAceitePdfBlob(input: TermosAceitePdfInput): Blob {
  const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const contentWidth = pageWidth - MARGIN_X * 2;
  const rightEdge = pageWidth - MARGIN_X;
  const assets = input.assets;
  const bodyFont = assets ? 'Carlito' : 'helvetica';
  const signatureFont = assets ? 'DancingScript' : 'times';
  const signatureStyle = assets ? 'normal' : 'italic';
  const versaoTermos = input.versaoTermos ?? VERSAO_TERMOS;
  const aceiteDateTime = `${formatDateBr(input.aceitoEm)} ${formatTimeBr(
    input.aceitoEm,
  )}`;
  let y = FIRST_PAGE_START;

  if (assets) {
    doc.addFileToVFS('Carlito-Regular.ttf', assets.regularFontBase64);
    doc.addFont('Carlito-Regular.ttf', 'Carlito', 'normal');
    doc.addFileToVFS('Carlito-Bold.ttf', assets.boldFontBase64);
    doc.addFont('Carlito-Bold.ttf', 'Carlito', 'bold');
    doc.addFileToVFS('DancingScript-Regular.ttf', assets.signatureFontBase64);
    doc.addFont('DancingScript-Regular.ttf', 'DancingScript', 'normal');
  }

  doc.setLineHeightFactor(LINE_HEIGHT / BODY_FONT_SIZE);

  const setText = (
    size: number,
    style: 'normal' | 'bold',
    color: RgbColor = BLACK,
  ) => {
    doc.setFont(bodyFont, style);
    doc.setFontSize(size);
    doc.setTextColor(color[0], color[1], color[2]);
  };

  const drawPageDecoration = (pageNumber: number) => {
    if (assets) {
      doc.addImage(
        assets.watermarkDataUrl,
        'PNG',
        65.45,
        171.5,
        464.35,
        560.35,
        'termos-marca-dagua',
      );
      doc.addImage(
        assets.logoDataUrl,
        'PNG',
        209.15,
        36,
        176.4,
        76.05,
        'termos-logo',
      );
    }
    doc.setDrawColor(NAVY[0], NAVY[1], NAVY[2]);
    doc.setLineWidth(0.5);
    doc.rect(
      BORDER_OFFSET,
      BORDER_OFFSET,
      pageWidth - BORDER_OFFSET * 2,
      pageHeight - BORDER_OFFSET * 2,
    );

    setText(11, 'normal');
    const pageLabel = String(pageNumber);
    const pageLabelWidth = doc.getTextWidth(pageLabel);
    doc.text(pageLabel, rightEdge - pageLabelWidth, FOOTER_BASELINE);
    setText(9, 'normal');
    doc.text(
      'DF Estágios • Termos de contratação  |  ',
      rightEdge - pageLabelWidth,
      FOOTER_BASELINE,
      { align: 'right' },
    );

    const initials = getInitials(input.nomeSignatario);
    setText(8, 'normal', GRAY);
    const rubricaLabel = 'Rubrica eletrônica: ';
    doc.text(rubricaLabel, MARGIN_X, FOOTER_BASELINE);
    const rubricaLabelWidth = doc.getTextWidth(rubricaLabel);
    doc.setFont(signatureFont, signatureStyle);
    doc.setFontSize(14);
    doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
    doc.text(initials, MARGIN_X + rubricaLabelWidth, FOOTER_BASELINE);
    const initialsWidth = doc.getTextWidth(initials);
    setText(8, 'normal', GRAY);
    doc.text(
      `  ${aceiteDateTime}`,
      MARGIN_X + rubricaLabelWidth + initialsWidth,
      FOOTER_BASELINE,
    );
  };

  const addPage = () => {
    doc.addPage();
    drawPageDecoration(doc.getNumberOfPages());
    y = NEXT_PAGE_START;
  };

  const writeCentered = (
    text: string,
    size: number,
    style: 'normal' | 'bold',
    nextOffset: number,
  ) => {
    setText(size, style, NAVY);
    doc.text(text, pageWidth / 2, y, { align: 'center' });
    y += nextOffset;
  };

  const writeLabelValue = (label: string, value: string) => {
    setText(BODY_FONT_SIZE, 'bold');
    doc.text(label, MARGIN_X, y);
    const labelWidth = doc.getTextWidth(label);
    setText(BODY_FONT_SIZE, 'normal');
    doc.text(` ${value}`, MARGIN_X + labelWidth, y);
    y += 20;
  };

  const wrapParagraph = (text: string): string[] => {
    setText(BODY_FONT_SIZE, 'normal');
    return doc.splitTextToSize(text, contentWidth + WRAP_TOLERANCE) as string[];
  };

  const measureParagraph = (text: string): number => wrapParagraph(text).length;

  const writeParagraph = (text: string, isLastInBlock: boolean): number => {
    const lines = wrapParagraph(text);
    lines.forEach((line, index) => {
      const lineY = y + index * LINE_HEIGHT;
      const words = line.split(' ');
      if (index === lines.length - 1 || words.length < 2) {
        doc.text(line, MARGIN_X, lineY);
        return;
      }
      const wordsWidth = words.reduce(
        (sum, word) => sum + doc.getTextWidth(word),
        0,
      );
      const gap = (contentWidth - wordsWidth) / (words.length - 1);
      let wordX = MARGIN_X;
      words.forEach((word) => {
        doc.text(word, wordX, lineY);
        wordX += doc.getTextWidth(word) + gap;
      });
    });
    const lastBaseline = y + (lines.length - 1) * LINE_HEIGHT;
    y =
      lastBaseline + (isLastInBlock ? CLAUSE_GAP : LINE_HEIGHT + PARAGRAPH_GAP);
    return lastBaseline;
  };

  const writeHeading = (text: string, color: RgbColor = NAVY) => {
    setText(BODY_FONT_SIZE, 'bold', color);
    doc.text(text, MARGIN_X, y);
    y += HEADING_TO_BODY;
  };

  drawPageDecoration(1);

  writeCentered('REGRAS GERAIS E TERMOS', 20, 'bold', 27.3);
  writeCentered('DE CONTRATAÇÃO', 20, 'bold', 26.6);
  writeCentered(
    'Termo de ciência e aceite da empresa contratante',
    14,
    'normal',
    45.5,
  );

  writeLabelValue('Razão social:', input.razaoSocial);
  writeLabelValue('Nome Fantasia:', input.nomeFantasia || '');
  writeLabelValue('CNPJ:', input.cnpj);
  y += CLAUSE_GAP - 20;

  for (const clausula of TERMOS_CLAUSULAS) {
    const totalLines = clausula.paragrafos.reduce(
      (sum, paragrafo) => sum + measureParagraph(paragrafo),
      0,
    );
    const lastBaselineOffset =
      HEADING_TO_BODY +
      (totalLines - 1) * LINE_HEIGHT +
      PARAGRAPH_GAP * (clausula.paragrafos.length - 1);
    if (y + lastBaselineOffset > KEEP_TOGETHER_LIMIT) addPage();

    const ordinal = CLAUSULA_ORDINALS[clausula.numero] ?? `${clausula.numero}`;
    writeHeading(`CLÁUSULA ${ordinal} – ${clausula.titulo.toUpperCase()}`);
    clausula.paragrafos.forEach((paragrafo, index) => {
      writeParagraph(paragrafo, index === clausula.paragrafos.length - 1);
    });
  }

  const declaracao =
    'Declaro, na qualidade de representante da empresa CONTRATANTE, que li, compreendi e concordo integralmente com as cláusulas deste instrumento, comprometendo-me a observar suas disposições e a legislação aplicável.';
  const registroHeight =
    HEADING_TO_BODY + measureParagraph(declaracao) * LINE_HEIGHT + 130;
  if (y + registroHeight > PAGE_BOTTOM_LIMIT) addPage();

  writeHeading('REGISTRO DE ACEITE', BLUE);
  const declaracaoLastBaseline = writeParagraph(declaracao, false);

  const infoColumnWidth = 230;
  const infoLines: { text: string; bold: boolean }[] = [
    { text: `Signatário: ${input.nomeSignatario}`, bold: true },
  ];
  if (input.cargoSignatario?.trim()) {
    infoLines.push({ text: `Cargo: ${input.cargoSignatario}`, bold: false });
  }
  if (input.emailSignatario?.trim()) {
    infoLines.push({ text: `E-mail: ${input.emailSignatario}`, bold: false });
  }
  infoLines.push(
    { text: `Data do aceite: ${formatDateBr(input.aceitoEm)}`, bold: false },
    { text: `Horário do aceite: ${formatTimeBr(input.aceitoEm)}`, bold: false },
    { text: `Versão dos termos: ${versaoTermos}`, bold: false },
  );

  let infoY = declaracaoLastBaseline + 34;
  for (const line of infoLines) {
    setText(BODY_FONT_SIZE, line.bold ? 'bold' : 'normal');
    const wrapped = doc.splitTextToSize(line.text, infoColumnWidth) as string[];
    for (const wrappedLine of wrapped) {
      doc.text(wrappedLine, MARGIN_X, infoY);
      infoY += LINE_HEIGHT;
    }
  }

  const signatureColumnX = 320;
  const signatureColumnWidth = rightEdge - signatureColumnX;
  const signatureCenterX = signatureColumnX + signatureColumnWidth / 2;
  const signatureBaseline = declaracaoLastBaseline + 64;
  let signatureSize = 24;
  doc.setFont(signatureFont, signatureStyle);
  doc.setFontSize(signatureSize);
  while (
    signatureSize > 12 &&
    doc.getTextWidth(input.nomeSignatario) > signatureColumnWidth - 10
  ) {
    signatureSize -= 1;
    doc.setFontSize(signatureSize);
  }
  doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
  doc.text(input.nomeSignatario, signatureCenterX, signatureBaseline, {
    align: 'center',
  });
  doc.setDrawColor(BLACK[0], BLACK[1], BLACK[2]);
  doc.setLineWidth(0.6);
  doc.line(
    signatureColumnX,
    signatureBaseline + 6,
    rightEdge,
    signatureBaseline + 6,
  );
  setText(9, 'normal');
  doc.text(
    'Assinatura eletrônica do representante',
    signatureCenterX,
    signatureBaseline + 19,
    { align: 'center' },
  );
  setText(8, 'normal', GRAY);
  doc.text(
    `Assinado eletronicamente em ${aceiteDateTime}`,
    signatureCenterX,
    signatureBaseline + 31,
    { align: 'center' },
  );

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
