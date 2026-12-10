import jsPDF from 'jspdf';
import {
  TERMOS_ESTAGIARIO_CLAUSULAS,
  TERMOS_ESTAGIARIO_DECLARACAO,
  TERMOS_ESTAGIARIO_INTRO,
  TERMOS_ESTAGIARIO_SUBTITULO,
  VERSAO_TERMOS_ESTAGIARIO,
} from '../constants/termosEstagiario';
import {
  downloadBlobAsFile,
  loadTermosAceitePdfAssets,
  type TermosAceitePdfAssets,
} from './termosAceitePdfService';

export { downloadBlobAsFile, loadTermosAceitePdfAssets };

export type TermosEstagiarioPdfInput = {
  estagiarioNome: string;
  estagiarioCpf: string;
  estagiarioDataNascimento: string;
  instituicaoEnsino: string;
  empresaConcedente: string;
  empresaCnpj: string;
  supervisorEmpresa?: string;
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
};

const NAME_CONNECTORS = new Set(['de', 'da', 'do', 'das', 'dos', 'e']);
const NAVY: RgbColor = [23, 54, 93];
const BLUE: RgbColor = [0, 112, 192];
const BLACK: RgbColor = [0, 0, 0];
const GRAY: RgbColor = [100, 100, 100];

const MARGIN_X = 65.2;
const BORDER_OFFSET = 24;
const LINE_HEIGHT = 13.6;
const PARAGRAPH_GAP = 2.2;
const HEADING_TO_BODY = 14;
const CLAUSE_GAP = 11;
const FIRST_PAGE_START = 150;
const NEXT_PAGE_START = 140;
const PAGE_BOTTOM_LIMIT = 788;
const FOOTER_BASELINE = 803.1;
const BODY_FONT_SIZE = 10.5;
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

function formatBirthDate(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (/^\d{2}\/\d{2}\/\d{4}$/.test(trimmed)) return trimmed;
  const parts = trimmed.split('-');
  if (parts.length >= 3) {
    return `${parts[2].slice(0, 2).padStart(2, '0')}/${parts[1].padStart(2, '0')}/${parts[0]}`;
  }
  return trimmed;
}

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter((part) => part && !NAME_CONNECTORS.has(part.toLowerCase()))
    .map((part) => part.charAt(0).toUpperCase())
    .join('')
    .slice(0, 3);
}

export function generateTermosEstagiarioPdfBlob(
  input: TermosEstagiarioPdfInput
): Blob {
  const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const contentWidth = pageWidth - MARGIN_X * 2;
  const rightEdge = pageWidth - MARGIN_X;
  const assets = input.assets;
  const bodyFont = assets ? 'Carlito' : 'helvetica';
  const signatureFont = assets ? 'DancingScript' : 'times';
  const signatureStyle = assets ? 'normal' : 'italic';
  const versaoTermos = input.versaoTermos ?? VERSAO_TERMOS_ESTAGIARIO;
  const aceiteDateTime = `${formatDateBr(input.aceitoEm)} ${formatTimeBr(
    input.aceitoEm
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
    color: RgbColor = BLACK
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
        'termos-marca-dagua'
      );
      doc.addImage(
        assets.logoDataUrl,
        'PNG',
        209.15,
        36,
        176.4,
        76.05,
        'termos-logo'
      );
    }
    doc.setDrawColor(NAVY[0], NAVY[1], NAVY[2]);
    doc.setLineWidth(0.5);
    doc.rect(
      BORDER_OFFSET,
      BORDER_OFFSET,
      pageWidth - BORDER_OFFSET * 2,
      pageHeight - BORDER_OFFSET * 2
    );

    setText(11, 'normal');
    const pageLabel = String(pageNumber);
    const pageLabelWidth = doc.getTextWidth(pageLabel);
    doc.text(pageLabel, rightEdge - pageLabelWidth, FOOTER_BASELINE);
    setText(9, 'normal');
    doc.text(
      'DF Estágios • Termos do estagiário  |  ',
      rightEdge - pageLabelWidth,
      FOOTER_BASELINE,
      { align: 'right' }
    );

    const initials = getInitials(input.estagiarioNome);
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
      FOOTER_BASELINE
    );
  };

  const addPage = () => {
    doc.addPage();
    drawPageDecoration(doc.getNumberOfPages());
    y = NEXT_PAGE_START;
  };

  const ensureSpace = (needed: number) => {
    if (y + needed > PAGE_BOTTOM_LIMIT) addPage();
  };

  const writeCentered = (
    text: string,
    size: number,
    style: 'normal' | 'bold',
    nextOffset: number
  ) => {
    setText(size, style, NAVY);
    const lines = doc.splitTextToSize(text, contentWidth) as string[];
    lines.forEach((line, index) => {
      doc.text(line, pageWidth / 2, y + index * (size + 4), { align: 'center' });
    });
    y += nextOffset + Math.max(0, lines.length - 1) * (size + 4);
  };

  const writeLabelValue = (label: string, value: string) => {
    ensureSpace(18);
    setText(BODY_FONT_SIZE, 'bold');
    doc.text(label, MARGIN_X, y);
    const labelWidth = doc.getTextWidth(label);
    setText(BODY_FONT_SIZE, 'normal');
    const remaining = contentWidth - labelWidth - 4;
    const wrapped = doc.splitTextToSize(
      value || '—',
      remaining + WRAP_TOLERANCE
    ) as string[];
    wrapped.forEach((line, index) => {
      doc.text(
        index === 0 ? ` ${line}` : line,
        index === 0 ? MARGIN_X + labelWidth : MARGIN_X,
        y + index * LINE_HEIGHT
      );
    });
    y += Math.max(16, wrapped.length * LINE_HEIGHT + 2);
  };

  const wrapParagraph = (text: string): string[] => {
    setText(BODY_FONT_SIZE, 'normal');
    return doc.splitTextToSize(text, contentWidth + WRAP_TOLERANCE) as string[];
  };

  const measureParagraph = (text: string): number => wrapParagraph(text).length;

  const writeParagraph = (text: string, isLastInBlock: boolean): number => {
    const lines = wrapParagraph(text);
    ensureSpace(lines.length * LINE_HEIGHT + 6);
    lines.forEach((line, index) => {
      doc.text(line, MARGIN_X, y + index * LINE_HEIGHT);
    });
    const lastBaseline = y + (lines.length - 1) * LINE_HEIGHT;
    y =
      lastBaseline +
      (isLastInBlock ? CLAUSE_GAP : LINE_HEIGHT + PARAGRAPH_GAP);
    return lastBaseline;
  };

  const writeBullet = (text: string, isLast: boolean) => {
    const bullet = '• ';
    setText(BODY_FONT_SIZE, 'normal');
    const lines = doc.splitTextToSize(
      text,
      contentWidth - 14 + WRAP_TOLERANCE
    ) as string[];
    ensureSpace(lines.length * LINE_HEIGHT + 6);
    doc.text(bullet, MARGIN_X, y);
    lines.forEach((line, index) => {
      doc.text(line, MARGIN_X + 14, y + index * LINE_HEIGHT);
    });
    y +=
      (lines.length - 1) * LINE_HEIGHT +
      (isLast ? CLAUSE_GAP : LINE_HEIGHT + PARAGRAPH_GAP);
  };

  const writeHeading = (text: string, color: RgbColor = NAVY) => {
    ensureSpace(HEADING_TO_BODY + 14);
    setText(BODY_FONT_SIZE, 'bold', color);
    doc.text(text, MARGIN_X, y);
    y += HEADING_TO_BODY;
  };

  drawPageDecoration(1);

  writeCentered('TERMOS DE DIREITOS E', 16, 'bold', 18);
  writeCentered('OBRIGAÇÕES DO ESTAGIÁRIO', 16, 'bold', 18);
  writeCentered(TERMOS_ESTAGIARIO_SUBTITULO, 10, 'normal', 18);
  writeParagraph(TERMOS_ESTAGIARIO_INTRO, false);

  writeHeading('IDENTIFICAÇÃO', BLUE);
  writeLabelValue(
    'Agente de integração:',
    'AGENCIA DE INTEGRACAO DF ESTAGIOS LTDA'
  );
  writeLabelValue('Estagiário(a):', input.estagiarioNome);
  writeLabelValue('CPF:', input.estagiarioCpf);
  writeLabelValue(
    'Data de nascimento:',
    formatBirthDate(input.estagiarioDataNascimento)
  );
  writeLabelValue('Instituição de ensino:', input.instituicaoEnsino);
  writeLabelValue('Empresa concedente:', input.empresaConcedente);
  writeLabelValue('CNPJ da empresa concedente:', input.empresaCnpj);
  writeLabelValue(
    'Supervisor(a) na empresa:',
    input.supervisorEmpresa?.trim() || ''
  );
  y += 2;

  for (const clausula of TERMOS_ESTAGIARIO_CLAUSULAS) {
    const ordinal = CLAUSULA_ORDINALS[clausula.numero] ?? `${clausula.numero}`;
    writeHeading(`CLÁUSULA ${ordinal} — ${clausula.titulo}`);
    const itens = clausula.itens ?? [];
    if (itens.length > 0) {
      if (clausula.paragrafos[0]) {
        writeParagraph(clausula.paragrafos[0], false);
      }
      itens.forEach((item, index) => {
        writeBullet(
          item,
          index === itens.length - 1 && clausula.paragrafos.length <= 1
        );
      });
      clausula.paragrafos.slice(1).forEach((paragrafo, index, list) => {
        writeParagraph(paragrafo, index === list.length - 1);
      });
    } else {
      clausula.paragrafos.forEach((paragrafo, index) => {
        writeParagraph(paragrafo, index === clausula.paragrafos.length - 1);
      });
    }
  }

  const declaracaoLines = measureParagraph(TERMOS_ESTAGIARIO_DECLARACAO);
  const registroHeight =
    HEADING_TO_BODY + declaracaoLines * LINE_HEIGHT + 78;
  if (y + registroHeight > PAGE_BOTTOM_LIMIT) addPage();

  writeHeading('REGISTRO DE ACEITE', BLUE);
  const declaracaoLastBaseline = writeParagraph(
    TERMOS_ESTAGIARIO_DECLARACAO,
    false
  );

  const infoLines = [
    `Estagiário(a): ${input.estagiarioNome}`,
    `CPF: ${input.estagiarioCpf}`,
    `Data do aceite: ${formatDateBr(input.aceitoEm)}`,
    `Horário do aceite: ${formatTimeBr(input.aceitoEm)}`,
    `Versão dos termos: ${versaoTermos}`,
  ];
  let infoY = declaracaoLastBaseline + 18;
  for (const line of infoLines) {
    setText(BODY_FONT_SIZE, 'normal');
    doc.text(line, MARGIN_X, infoY);
    infoY += LINE_HEIGHT;
  }

  const signatureColumnX = 320;
  const signatureColumnWidth = rightEdge - signatureColumnX;
  const signatureCenterX = signatureColumnX + signatureColumnWidth / 2;
  const signatureBaseline = declaracaoLastBaseline + 42;
  let signatureSize = 20;
  doc.setFont(signatureFont, signatureStyle);
  doc.setFontSize(signatureSize);
  while (
    signatureSize > 12 &&
    doc.getTextWidth(input.estagiarioNome) > signatureColumnWidth - 10
  ) {
    signatureSize -= 1;
    doc.setFontSize(signatureSize);
  }
  doc.setTextColor(NAVY[0], NAVY[1], NAVY[2]);
  doc.text(input.estagiarioNome, signatureCenterX, signatureBaseline, {
    align: 'center',
  });
  doc.setDrawColor(BLACK[0], BLACK[1], BLACK[2]);
  doc.setLineWidth(0.6);
  doc.line(
    signatureColumnX,
    signatureBaseline + 6,
    rightEdge,
    signatureBaseline + 6
  );
  setText(8, 'normal');
  doc.text(
    'Assinatura eletrônica do(a) estagiário(a)',
    signatureCenterX,
    signatureBaseline + 17,
    { align: 'center' }
  );
  setText(7.5, 'normal', GRAY);
  doc.text(
    `Assinado eletronicamente em ${aceiteDateTime}`,
    signatureCenterX,
    signatureBaseline + 28,
    { align: 'center' }
  );

  return doc.output('blob');
}

export function safeTermosEstagiarioFileBaseName(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w.\-()+ ]/g, '_')
    .trim();
  return base || 'Estagiario';
}
