export const VERSAO_TERMOS_ESTAGIARIO = '2026-12-09';

export const TERMOS_ESTAGIARIO_TITULO =
  'TERMOS DE DIREITOS E OBRIGAÇÕES DO ESTAGIÁRIO';

export const TERMOS_ESTAGIARIO_SUBTITULO =
  'Termo de ciência e aceite do(a) estagiário(a)  •  Lei nº 11.788/2008 (Lei do Estágio)';

export const TERMOS_ESTAGIARIO_INTRO =
  'Este documento reúne, em linguagem clara, os principais direitos e obrigações do(a) estagiário(a) durante a jornada de estágio, para tirar dúvidas, orientar a conduta na empresa concedente e respaldar todas as partes no cumprimento da Lei nº 11.788/2008 e do Termo de Compromisso de Estágio (TCE). Leia com atenção e realize o aceite ao final.';

export const TERMOS_ESTAGIARIO_DECLARACAO =
  'Declaro que li, compreendi e concordo integralmente com os Termos de Direitos e Obrigações acima, comprometendo-me a observar as suas disposições, a Lei nº 11.788/2008 e o Termo de Compromisso de Estágio durante toda a minha jornada de estágio.';

export type TermoEstagiarioClausula = {
  numero: number;
  titulo: string;
  paragrafos: string[];
  itens?: string[];
};

export const TERMOS_ESTAGIARIO_CLAUSULAS: TermoEstagiarioClausula[] = [
  {
    numero: 1,
    titulo: 'O QUE É O ESTÁGIO',
    paragrafos: [
      'O estágio não cria vínculo empregatício de qualquer natureza (art. 3º da Lei nº 11.788/2008). Por isso, não se aplicam ao estágio direitos próprios de empregados com carteira assinada, como FGTS, 13º salário, aviso prévio e multa rescisória.',
      'Tudo o que vale para o seu estágio — atividades, jornada, local, bolsa, benefícios e supervisor(a) — é o que está escrito no TCE e nos seus aditivos. Qualquer prática diferente do TCE deve ser comunicada à DF Estágios (ver Cláusula Sexta).',
    ],
  },
  {
    numero: 2,
    titulo: 'DIREITOS DO(A) ESTAGIÁRIO(A)',
    paragrafos: [
      'São direitos do(a) estagiário(a), conforme a Lei nº 11.788/2008 e o TCE:',
    ],
    itens: [
      'Jornada limitada: no máximo 6 horas diárias e 30 horas semanais para estudantes do ensino superior, da educação profissional de nível médio e do ensino médio regular modalidade profissional de educação de jovens e adultos (art. 10).',
      'Recesso remunerado: sempre que o estágio durar 1 ano ou mais, são assegurados 30 dias de recesso, preferencialmente durante as férias escolares. Se o estágio durar menos de 1 ano, o recesso é proporcional. Quando o(a) estagiário(a) recebe bolsa, o recesso é remunerado (art. 13).',
      'Bolsa e auxílio-transporte: no estágio não obrigatório, a concessão da bolsa (ou outra contraprestação combinada) e do auxílio-transporte é obrigatória, nos valores previstos no TCE (art. 12). No estágio obrigatório, a concessão é facultativa, conforme o TCE.',
      'Seguro contra acidentes pessoais: cobertura vigente durante todo o estágio, compatível com os valores de mercado, conforme previsto no TCE. (Nº da Apólice consta no TCE)',
    ],
  },
  {
    numero: 3,
    titulo: 'PAGAMENTOS: RESPONSABILIDADE DA EMPRESA CONTRATANTE',
    paragrafos: [
      'Todos os pagamentos devidos ao(à) estagiário(a) são de responsabilidade exclusiva da empresa contratante (parte concedente) onde ele(a) realiza o estágio, incluindo:',
      'A DF Estágios é o agente de integração: faz a gestão e a documentação do estágio, mas não realiza repasses financeiros, não efetua pagamentos em nome da empresa e não assume as obrigações financeiras da empresa contratante.',
    ],
    itens: [
      'bolsa-auxílio;',
      'auxílio-transporte (vale-transporte) e outros benefícios previstos no TCE;',
      'recesso remunerado, integral ou proporcional;',
      'valores devidos no desligamento/encerramento do estágio, proporcionais aos dias efetivamente estagiados.',
    ],
  },
  {
    numero: 4,
    titulo: 'FREQUÊNCIA, FALTAS E ATESTADOS',
    paragrafos: [
      'Faltas com atestado: a apresentação de atestado médico (ou de comparecimento) justifica a falta, ou seja, comprova o motivo da ausência. A lei, porém, permite que os dias não estagiados sejam descontados da bolsa-auxílio e do auxílio-transporte, porque esses valores correspondem aos dias efetivamente estagiados. O atestado, por si só, não impede o desconto.',
      'Abono da falta: algumas empresas, por liberalidade ou política interna, abonam faltas justificadas e não descontam os valores. Essa decisão é exclusiva da empresa contratante — vai depender da empresa onde você faz o estágio — e não pode ser garantida pela DF Estágios. Pergunte à empresa como ela trata faltas justificadas e, se houver um acordo diferente, peça que ele seja registrado por escrito.',
      'Faltas sem justificativa, atrasos frequentes e ausências sem comunicação podem levar à advertência e ao desligamento do estágio, além do desconto dos dias não estagiados. Em caso de afastamento médico prolongado, apresente os atestados à empresa e siga as orientações recebidas.',
    ],
  },
  {
    numero: 6,
    titulo: 'PAPEL DA DF ESTÁGIOS E SITUAÇÕES INTERNAS NA EMPRESA',
    paragrafos: [
      'A DF Estágios é responsável pela gestão e pela documentação do estágio: elaboração e acompanhamento do TCE e de seus aditivos, orientação sobre a Lei do Estágio, intermediação entre estagiário(a), empresa e instituição de ensino e os procedimentos de início, prorrogação e desligamento.',
      'Situações que acontecem dentro da empresa, sem o conhecimento e sem a supervisão da DF Estágios, não têm a aprovação da DF Estágios.',
    ],
  },
  {
    numero: 7,
    titulo: 'ASSINATURA DA INSTITUIÇÃO DE ENSINO NO TCE',
    paragrafos: [
      'A coleta da assinatura da instituição de ensino no Termo de Compromisso de Estágio (TCE) e nos seus aditivos é de responsabilidade do(a) estagiário(a). Cabe ao(à) estagiário(a) levar o documento à instituição de ensino (ou enviá-lo pelo sistema/plataforma que a instituição indicar), acompanhar a tramitação e devolver o TCE assinado à DF Estágios dentro do prazo orientado.',
      'Se a instituição de ensino demorar, recusar a assinatura ou exigir algum ajuste, avise a DF Estágios imediatamente, sem esperar o prazo vencer. O mesmo vale para prorrogações, alterações e para o termo de desligamento, quando a assinatura da instituição for exigida.',
    ],
  },
  {
    numero: 8,
    titulo: 'GRAVIDEZ DURANTE O ESTÁGIO: COMO PROCEDER',
    paragrafos: [
      'A gravidez não é motivo para constrangimento, discriminação ou tratamento desrespeitoso. Ao mesmo tempo, é importante que o(a) estagiário(a) conheça exatamente o que a lei prevê hoje, para não criar uma expectativa que a legislação ainda não garante:',
    ],
    itens: [
      'Sem licença-maternidade nem estabilidade previstas na Lei do Estágio: a Lei nº 11.788/2008 não prevê licença-maternidade para estagiárias nem a estabilidade provisória da gestante (da confirmação da gravidez até 5 meses após o parto). Essa estabilidade, prevista no art. 10, II, alínea “b”, do Ato das Disposições Constitucionais Transitórias (ADCT), é destinada à empregada com vínculo de emprego, e o estágio regular não cria vínculo empregatício. Por isso, o entendimento predominante na Justiça do Trabalho é o de que a estagiária não tem essa estabilidade — salvo se o estágio for descaracterizado (por exemplo, sem TCE ou com atividades sem relação com o curso), caso em que a Justiça pode reconhecer vínculo de emprego.',
      'O TCE pode ser encerrado: como em qualquer estágio, o TCE pode ser encerrado a qualquer momento por qualquer das partes. Se houver encerramento, são devidos pela empresa concedente os valores proporcionais: bolsa e auxílio-transporte pelos dias efetivamente estagiados e o recesso remunerado proporcional, quando houver.',
    ],
  },
  {
    numero: 9,
    titulo: 'DESLIGAMENTO DO ESTÁGIO',
    paragrafos: [
      'O estágio termina automaticamente no fim do prazo do TCE e pode ser encerrado antes, a qualquer momento, por decisão do(a) estagiário(a), da empresa concedente ou da instituição de ensino, bem como quando o(a) estudante concluir, abandonar ou trancar o curso, ou descumprir as obrigações do TCE.',
    ],
  },
];
