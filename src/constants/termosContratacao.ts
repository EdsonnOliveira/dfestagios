export const VERSAO_TERMOS = '2026-12-04';

export const TERMOS_TITULO =
  'REGRAS GERAIS E TERMOS DE CONTRATAÇÃO — DF ESTÁGIOS – AGÊNCIA DE INTEGRAÇÃO';

export type TermoClausula = {
  numero: number;
  titulo: string;
  paragrafos: string[];
};

export const TERMOS_CLAUSULAS: TermoClausula[] = [
  {
    numero: 1,
    titulo: 'Carga Horária do Estagiário',
    paragrafos: [
      'A carga horária do estágio deverá respeitar os limites estabelecidos pela Lei nº 11.788/2008 e pelo Termo de Compromisso de Estágio (TCE), limitada, no âmbito destes serviços, a 30 (trinta) horas semanais, observados os limites diários e os limites inferiores aplicáveis à modalidade de ensino, vedada sua extrapolação.',
    ],
  },
  {
    numero: 2,
    titulo: 'Reposição de Estagiários',
    paragrafos: [
      'Em caso de desligamento do estagiário, a DF Estágios terá o prazo de até 48 (quarenta e oito) horas úteis, contadas a partir da solicitação formal da CONTRATANTE, para encaminhar novos candidatos para processo seletivo.',
    ],
  },
  {
    numero: 3,
    titulo: 'Taxa Administrativa Mensal',
    paragrafos: [
      'A taxa administrativa, com caráter mensal, fixo e recorrente, permanecendo devida enquanto a vaga estiver ativa no sistema da DF Estágios e houver prestação dos serviços de recrutamento, seleção e reposição de candidatos.',
    ],
  },
  {
    numero: 4,
    titulo: 'Inadimplência',
    paragrafos: [
      'O atraso no pagamento das mensalidades sujeitará a CONTRATANTE à incidência de multa de 10% (dez por cento) sobre o valor em aberto, acrescida dos encargos legais cabíveis.',
      'Após 5 (cinco) dias de atraso, a cobertura do seguro poderá ser suspensa, observadas as condições da apólice e a legislação aplicável, mediante comunicação à CONTRATANTE. Na ausência de cobertura válida, as atividades do estagiário deverão ser imediatamente interrompidas até a regularização do pagamento e o restabelecimento ou a contratação de cobertura válida. A CONTRATANTE deverá assegurar a manutenção do seguro obrigatório contra acidentes pessoais durante o estágio.',
    ],
  },
  {
    numero: 5,
    titulo: 'Comunicação de Desligamento',
    paragrafos: [
      'Sempre que ocorrer o desligamento de um estagiário, a CONTRATANTE deverá comunicar imediatamente a DF Estágios para a realização dos procedimentos administrativos necessários, incluindo os cálculos de encerramento e o agendamento de novo processo seletivo para reposição da vaga, quando solicitado.',
    ],
  },
  {
    numero: 6,
    titulo: 'Cancelamento da Contratação dos Serviços',
    paragrafos: [
      'A DF Estágios não exige fidelidade, período mínimo de permanência ou multa rescisória. A CONTRATANTE poderá solicitar formalmente o encerramento da contratação dos serviços a qualquer momento.',
      'Caso a solicitação de cancelamento seja realizada após o vencimento de uma mensalidade já faturada, o respectivo valor permanecerá devido e deverá ser quitado para a efetivação do encerramento dos serviços, sem prejuízo da obrigação de regularizar a situação documental e securitária dos estágios.',
    ],
  },
  {
    numero: 7,
    titulo: 'Disposições Gerais',
    paragrafos: [
      'Ao manter o vínculo contratual ativo com a DF Estágios, a CONTRATANTE declara estar ciente e de acordo com as condições aqui estabelecidas, comprometendo-se a cumprir as normas previstas na legislação de estágio vigente.',
    ],
  },
  {
    numero: 8,
    titulo: 'Responsabilidades Financeiras e Documentais',
    paragrafos: [
      'A DF Estágios atua como agente de integração, sendo responsável pelo suporte administrativo e pela elaboração da documentação relacionada ao programa de estágio, quando devidamente solicitada pela CONTRATANTE, observadas suas atribuições legais.',
      'O pagamento da bolsa-auxílio, auxílio-transporte, recesso remunerado, valores devidos no encerramento do estágio e quaisquer outros valores devidos ao estagiário constitui obrigação da CONTRATANTE, não cabendo à DF Estágios realizar repasses financeiros, efetuar pagamentos em nome da CONTRATANTE ou assumir suas obrigações financeiras.',
    ],
  },
  {
    numero: 9,
    titulo: 'Orientação e Elaboração Documental',
    paragrafos: [
      'A DF Estágios prestará orientação administrativa à CONTRATANTE acerca das normas aplicáveis ao estágio e confeccionará a documentação pertinente aos serviços contratados, em conformidade com a Lei nº 11.788/2008, com base nas informações fornecidas pela CONTRATANTE.',
      'A CONTRATANTE deverá fornecer informações completas, verdadeiras e atualizadas, colaborar com a formalização e assinatura dos documentos pelas partes competentes e garantir que as condições efetivamente praticadas correspondam às previstas no TCE e em seus aditivos.',
    ],
  },
  {
    numero: 10,
    titulo: 'Consulta Prévia e Comunicação Obrigatória',
    paragrafos: [
      'A CONTRATANTE deverá consultar previamente a DF Estágios sempre que houver dúvidas quanto à regularidade de qualquer medida relacionada ao estágio, bem como antes de implementar alterações de jornada, horário, atividades, local de estágio, bolsa-auxílio, benefícios, supervisor ou demais condições pactuadas.',
      'A DF Estágios analisará a compatibilidade da medida com a legislação aplicável e orientará quanto aos procedimentos e documentos necessários. Quando exigível, a alteração dependerá da formalização do respectivo aditivo e da anuência das partes competentes. Medidas já adotadas sem consulta deverão ser comunicadas imediatamente para análise e eventual regularização.',
    ],
  },
  {
    numero: 11,
    titulo: 'Responsabilidade pelo Descumprimento da Legislação',
    paragrafos: [
      'Compete à CONTRATANTE, na qualidade de parte concedente, observar e cumprir as obrigações legais e contratuais relativas à execução do estágio, inclusive quanto à jornada, supervisão, atividades, saúde e segurança e pagamentos.',
      'A DF Estágios não responderá por irregularidades, prejuízos, autuações ou consequências decorrentes exclusivamente de atos ou omissões da CONTRATANTE, inclusive de decisões unilaterais, informações incorretas ou descumprimento das orientações prestadas, na medida em que não tenha contribuído para tais ocorrências.',
      'Esta disposição não exclui nem limita as responsabilidades legalmente atribuídas à DF Estágios por seus próprios atos ou omissões, especialmente aquelas previstas no art. 5º da Lei nº 11.788/2008.',
    ],
  },
  {
    numero: 12,
    titulo: 'Regularidade e Formalização do Estágio',
    paragrafos: [
      'A CONTRATANTE deverá assegurar que o estudante somente inicie ou mantenha suas atividades quando presentes os requisitos legais, inclusive TCE devidamente celebrado e seguro obrigatório vigente.',
      'Identificada irregularidade, deverá comunicá-la imediatamente à DF Estágios e adotar as medidas necessárias à regularização, inclusive a interrupção das atividades quando legalmente exigida.',
    ],
  },
];
