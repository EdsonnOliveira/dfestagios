import { useState, useEffect, useCallback, useMemo } from 'react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import toast from 'react-hot-toast';
import PainelHeader from '../components/PainelHeader';
import { AnimatedModal } from '../components/AnimatedModal';
import ProtectedRoute from '../components/ProtectedRoute';
import { estagiariosService, clientesService, vinculacoesService } from '../services/firebase';
import { formatBolsaDisplay, formatDatePtBr } from '../services/rescisaoCalcService';
import { Estagiario, Cliente } from '../types/firebase';
import { getDownloadURL, ref } from 'firebase/storage';
import { storage } from '../lib/firebase';
import { toastFirestoreQuota } from '../lib/firestoreErrors';

function formatDateDisplay(dataString: string | undefined): string {
  if (!dataString?.trim()) return '-';
  const formatted = formatDatePtBr(dataString.trim());
  return formatted || '-';
}

function formatCpfDisplay(value: string | undefined): string {
  if (!value?.trim()) return '-';
  const n = value.replace(/\D/g, '').slice(0, 11);
  if (n.length <= 3) return n;
  if (n.length <= 6) return `${n.slice(0, 3)}.${n.slice(3)}`;
  if (n.length <= 9) return `${n.slice(0, 3)}.${n.slice(3, 6)}.${n.slice(6)}`;
  return `${n.slice(0, 3)}.${n.slice(3, 6)}.${n.slice(6, 9)}-${n.slice(9)}`;
}

export default function Painel() {
  const [filtroNome, setFiltroNome] = useState('');
  const [filtroCidade, setFiltroCidade] = useState('');
  const [filtroBairro, setFiltroBairro] = useState('');
  const [filtroCurso, setFiltroCurso] = useState('');
  const [filtroEscolaridade, setFiltroEscolaridade] = useState('');
  const [filtroIdade, setFiltroIdade] = useState('');
  const [filtroSexo, setFiltroSexo] = useState('');
  const [filtroAperfeicoamento, setFiltroAperfeicoamento] = useState('');
  const [filtroVinculados, setFiltroVinculados] = useState('');

  const [estagiarios, setEstagiarios] = useState<Estagiario[]>([]);
  const [clientes, setClientes] = useState<Cliente[]>([]);
  const [vinculacoesAtivas, setVinculacoesAtivas] = useState<
    Array<{ clienteId: string; estagiarioId: string }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [loadingStatus, setLoadingStatus] = useState<string | null>(null);
  const [resumeError, setResumeError] = useState('');
  const [showEditModal, setShowEditModal] = useState(false);
  const [editingEstagiario, setEditingEstagiario] = useState<Estagiario | null>(null);
  const [editForm, setEditForm] = useState({
    telefone1: '',
    telefone2: '',
    endereco: '',
    bairro: '',
    cidade: '',
    uf: '',
    complemento: '',
    grauInstrucao: '',
    curso: ''
  });
  const [loadingEdit, setLoadingEdit] = useState(false);
  const [showInativarModal, setShowInativarModal] = useState(false);
  const [inativandoEstagiario, setInativandoEstagiario] = useState<Estagiario | null>(null);
  const [motivoInativacao, setMotivoInativacao] = useState('');
  const [loadingInativacao, setLoadingInativacao] = useState(false);
  const [showMotivoModal, setShowMotivoModal] = useState(false);
  const [estagiarioMotivo, setEstagiarioMotivo] = useState<Estagiario | null>(null);

  useEffect(() => {
    loadEstagiarios();
    loadClientes();
    void loadVinculacoesAtivas();
  }, []);

  const loadVinculacoesAtivas = async () => {
    try {
      const data = await vinculacoesService.getVinculacoesAtivas();
      setVinculacoesAtivas(data);
    } catch (error) {
      console.error('Erro ao carregar vinculações:', error);
      if (!toastFirestoreQuota(error)) {
        toast.error('Erro ao carregar vinculações.');
      }
    }
  };

  const loadEstagiarios = async () => {
    try {
      setLoading(true);
      const data = await estagiariosService.getAll();
      setEstagiarios(data);
    } catch (error) {
      console.error('Erro ao carregar estagiários:', error);
      if (!toastFirestoreQuota(error)) {
        toast.error('Erro ao carregar estagiários.');
      }
    } finally {
      setLoading(false);
    }
  };

  const loadClientes = async () => {
    try {
      const data = await clientesService.getAll();
      setClientes(data);
    } catch (error) {
      console.error('Erro ao carregar clientes:', error);
      if (!toastFirestoreQuota(error)) {
        toast.error('Erro ao carregar clientes.');
      }
    }
  };

  const estagiarioEstaVinculado = useCallback(
    (estagiarioId: string) => {
      if (!estagiarioId) return false;
      if (vinculacoesAtivas.some((item) => item.estagiarioId === estagiarioId)) {
        return true;
      }
      return clientes.some((cliente) =>
        cliente.estagiariosVinculados?.includes(estagiarioId)
      );
    },
    [clientes, vinculacoesAtivas]
  );

  const getEmpresaVinculadaLabel = useCallback(
    (estagiario: Estagiario): string => {
      const estagiarioId = estagiario.id ?? '';
      if (!estagiarioId) return '-';
      const clienteIdsFromVinculacao = vinculacoesAtivas
        .filter((item) => item.estagiarioId === estagiarioId)
        .map((item) => item.clienteId);
      const linkedClientes =
        clienteIdsFromVinculacao.length > 0
          ? clientes.filter(
              (cliente) => cliente.id && clienteIdsFromVinculacao.includes(cliente.id)
            )
          : clientes.filter((cliente) =>
              cliente.estagiariosVinculados?.includes(estagiarioId)
            );
      if (linkedClientes.length === 0) return '-';
      return linkedClientes
        .map((cliente) => {
          const filialId = estagiario.empresaFilialId?.trim();
          if (filialId && cliente.filiais?.length) {
            const filial = cliente.filiais.find((item) => item.id === filialId);
            if (filial) {
              return filial.nomeFantasia?.trim() || filial.razaoSocial;
            }
          }
          return cliente.nomeFantasia?.trim() || cliente.razaoSocial;
        })
        .join(', ');
    },
    [clientes, vinculacoesAtivas]
  );

  const calcularIdade = (dataNascimento: string): number => {
    if (!dataNascimento) return 0;
    const hoje = new Date();
    const nascimento = new Date(dataNascimento);
    let idade = hoje.getFullYear() - nascimento.getFullYear();
    const mesAtual = hoje.getMonth();
    const mesNascimento = nascimento.getMonth();
    
    if (mesAtual < mesNascimento || (mesAtual === mesNascimento && hoje.getDate() < nascimento.getDate())) {
      idade--;
    }
    
    return idade;
  };

  const handleToggleStatus = async (id: string, currentStatus: 'ativo' | 'inativo') => {
    if (currentStatus === 'ativo') {
      const estagiario = estagiarios.find(e => e.id === id);
      if (estagiario) {
        setInativandoEstagiario(estagiario);
        setMotivoInativacao('');
        setShowInativarModal(true);
      }
    } else {
      try {
        setLoadingStatus(id);
        const newStatus = await estagiariosService.toggleStatus(id, currentStatus);
        
        setEstagiarios(prev => prev.map(estagiario => 
          estagiario.id === id 
            ? { ...estagiario, status: newStatus, motivoInativacao: '' }
            : estagiario
        ));
      } catch (error) {
        console.error('Erro ao alterar status:', error);
      } finally {
        setLoadingStatus(null);
      }
    }
  };

  const handleConfirmarInativacao = async () => {
    if (!inativandoEstagiario || !motivoInativacao.trim()) return;

    try {
      setLoadingInativacao(true);
      const newStatus = await estagiariosService.toggleStatus(
        inativandoEstagiario.id!, 
        'ativo', 
        motivoInativacao.trim()
      );
      
      setEstagiarios(prev => prev.map(estagiario => 
        estagiario.id === inativandoEstagiario.id 
          ? { ...estagiario, status: newStatus, motivoInativacao: motivoInativacao.trim() }
          : estagiario
      ));

      setShowInativarModal(false);
      setInativandoEstagiario(null);
      setMotivoInativacao('');
    } catch (error) {
      console.error('Erro ao inativar estagiário:', error);
    } finally {
      setLoadingInativacao(false);
    }
  };

  const handleCancelarInativacao = () => {
    setShowInativarModal(false);
    setInativandoEstagiario(null);
    setMotivoInativacao('');
  };

  const handleShowMotivo = (estagiario: Estagiario) => {
    setEstagiarioMotivo(estagiario);
    setShowMotivoModal(true);
  };

  const handleCloseMotivoModal = () => {
    setShowMotivoModal(false);
    setEstagiarioMotivo(null);
  };

  const exportarPDF = () => {
    try {
      const doc = new jsPDF('l', 'mm', 'a4'); // Orientação landscape para melhor visualização da tabela
      
      // Configurações do PDF
      const pageWidth = doc.internal.pageSize.getWidth();
      const pageHeight = doc.internal.pageSize.getHeight();
      const margin = 15;
      const contentWidth = pageWidth - (margin * 2);
      
      // Cores do tema
      const primaryColor = [0, 64, 133]; // Azul #004085
      const secondaryColor = [245, 245, 245]; // Cinza claro
      
      // Cabeçalho principal
      doc.setFillColor(primaryColor[0], primaryColor[1], primaryColor[2]);
      doc.rect(0, 0, pageWidth, 25, 'F');
      
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(18);
      doc.setFont('helvetica', 'bold');
      doc.text('RELATÓRIO DE ESTAGIÁRIOS', pageWidth / 2, 15, { align: 'center' });
      
      // Informações do relatório
      doc.setTextColor(0, 0, 0);
      doc.setFontSize(10);
      doc.setFont('helvetica', 'normal');
      
      const dataAtual = new Date();
      const dataFormatada = dataAtual.toLocaleDateString('pt-BR');
      const horaFormatada = dataAtual.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      
      doc.text(`Gerado em: ${dataFormatada} às ${horaFormatada}`, margin, 35);
      
      // Filtros aplicados
      let filtrosTexto = 'Filtros: Todos os estagiários';
      const filtrosAplicados = [];
      
      if (filtroNome) filtrosAplicados.push(`Nome: "${filtroNome}"`);
      if (filtroCidade) filtrosAplicados.push(`Cidade: "${filtroCidade}"`);
      if (filtroBairro) filtrosAplicados.push(`Bairro: "${filtroBairro}"`);
      if (filtroCurso) filtrosAplicados.push(`Curso: "${filtroCurso}"`);
      if (filtroEscolaridade) {
        const escolaridadeText = filtroEscolaridade === 'fundamental' ? 'Fundamental' :
                                filtroEscolaridade === 'medio' ? 'Médio' :
                                filtroEscolaridade === 'tecnico' ? 'Técnico' :
                                filtroEscolaridade === 'superior' ? 'Superior' : 'Pós-graduação';
        filtrosAplicados.push(`Escolaridade: "${escolaridadeText}"`);
      }
      if (filtroIdade) filtrosAplicados.push(`Idade: "${filtroIdade} anos"`);
      if (filtroSexo) {
        const sexoText =
          filtroSexo === 'masculino'
            ? 'Masculino'
            : filtroSexo === 'feminino'
              ? 'Feminino'
              : 'Outro';
        filtrosAplicados.push(`Sexo: "${sexoText}"`);
      }
      if (filtroAperfeicoamento) filtrosAplicados.push(`Aperfeiçoamento: "${filtroAperfeicoamento}"`);
      if (filtroVinculados) {
        const vinculadosText = filtroVinculados === 'vinculados' ? 'Vinculados a Empresas' : 'Não Vinculados';
        filtrosAplicados.push(`Status: "${vinculadosText}"`);
      }
      
      if (filtrosAplicados.length > 0) {
        filtrosTexto = `Filtros: ${filtrosAplicados.join(', ')}`;
      }
      
      doc.text(filtrosTexto, pageWidth - margin, 35, { align: 'right' });
      
      // Linha separadora
      doc.setDrawColor(200, 200, 200);
      doc.line(margin, 45, pageWidth - margin, 45);
      
      // Resumo estatístico
      let yPosition = 55;
      
      doc.setFontSize(12);
      doc.setFont('helvetica', 'bold');
      doc.text('RESUMO EXECUTIVO', margin, yPosition);
      
      yPosition += 10;
      
      // Cards de resumo
      const estagiariosVinculados = estagiariosFiltrados.filter(estagiario => 
        clientes.some(cliente => 
          cliente.estagiariosVinculados && 
          cliente.estagiariosVinculados.includes(estagiario.id || '')
        )
      );

      const resumoData = [
        { label: 'Total de Estagiários', value: estagiariosFiltrados.length, color: [59, 130, 246] },
        { label: 'Estagiários Ativos', value: estagiariosFiltrados.filter(e => e.status === 'ativo').length, color: [34, 197, 94] },
        { label: 'Estagiários Inativos', value: estagiariosFiltrados.filter(e => e.status === 'inativo').length, color: [239, 68, 68] },
        { label: 'Vinculados a Empresas', value: estagiariosVinculados.length, color: [16, 185, 129] },
        { label: 'Com Inglês', value: estagiariosFiltrados.filter(e => e.ingles && e.ingles !== 'nenhum').length, color: [251, 191, 36] }
      ];
      
      const cardWidth = (contentWidth - 20) / 5;
      resumoData.forEach((item, index) => {
        const x = margin + (index * (cardWidth + 5));
        
        // Fundo do card
        doc.setFillColor(item.color[0], item.color[1], item.color[2]);
        doc.roundedRect(x, yPosition, cardWidth, 20, 3, 3, 'F');
        
        // Texto do card
        doc.setTextColor(255, 255, 255);
        doc.setFontSize(10);
        doc.setFont('helvetica', 'bold');
        doc.text(item.value.toString(), x + cardWidth/2, yPosition + 8, { align: 'center' });
        
        doc.setFontSize(7);
        doc.setFont('helvetica', 'normal');
        doc.text(item.label, x + cardWidth/2, yPosition + 15, { align: 'center' });
      });
      
      yPosition += 35;
      
      // Linha separadora
      doc.setDrawColor(200, 200, 200);
      doc.line(margin, yPosition, pageWidth - margin, yPosition);
      yPosition += 10;
      
      // Tabela de detalhes
      doc.setFontSize(12);
      doc.setFont('helvetica', 'bold');
      doc.text('DETALHAMENTO DOS ESTAGIÁRIOS', margin, yPosition);
      
      yPosition += 10;
      
      const tableData = modoListaVinculadosEmpresa
        ? estagiariosFiltrados.map((estagiario) => [
            estagiario.nome,
            formatCpfDisplay(estagiario.cpf),
            estagiario.telefone1 || '-',
            formatDateDisplay(estagiario.dataNascimento),
            getEmpresaVinculadaLabel(estagiario),
            formatBolsaDisplay(estagiario.estagioValorBolsa),
            formatDateDisplay(estagiario.estagioDataInicio),
            estagiario.status === 'ativo' ? 'Ativo' : 'Inativo',
          ])
        : estagiariosFiltrados.map((estagiario) => [
            estagiario.nome,
            estagiario.cpf || '-',
            formatDateDisplay(estagiario.dataNascimento),
            estagiario.telefone1 || '-',
          ]);

      const tableStyles = {
        styles: {
          fontSize: 10,
          cellPadding: 4,
          overflow: 'linebreak' as const,
          halign: 'left' as const,
          valign: 'middle' as const,
        },
        headStyles: {
          fillColor: [primaryColor[0], primaryColor[1], primaryColor[2]] as [
            number,
            number,
            number,
          ],
          textColor: 255,
          fontStyle: 'bold' as const,
          fontSize: 12,
        },
        alternateRowStyles: {
          fillColor: [secondaryColor[0], secondaryColor[1], secondaryColor[2]] as [
            number,
            number,
            number,
          ],
        },
        margin: { left: margin, right: margin },
        showHead: 'everyPage' as const,
      };

      if (modoListaVinculadosEmpresa) {
        autoTable(doc, {
          startY: yPosition,
          head: [
            [
              'Nome',
              'CPF',
              'Telefone',
              'Data de Nascimento',
              'Empresa vinculada',
              'Valor da bolsa',
              'Data de início',
              'Status',
            ],
          ],
          body: tableData,
          columnStyles: {
            0: { cellWidth: 40, halign: 'left' as const },
            1: { cellWidth: 30, halign: 'center' as const },
            2: { cellWidth: 26, halign: 'left' as const },
            3: { cellWidth: 26, halign: 'center' as const },
            4: { cellWidth: 38, halign: 'left' as const },
            5: { cellWidth: 26, halign: 'center' as const },
            6: { cellWidth: 26, halign: 'center' as const },
            7: { cellWidth: 22, halign: 'center' as const },
          },
          ...tableStyles,
        });
      } else {
        autoTable(doc, {
          startY: yPosition,
          head: [['Nome Completo', 'CPF', 'Data de Nascimento', 'Telefone']],
          body: tableData,
          columnStyles: {
            0: { cellWidth: 60, halign: 'left' as const },
            1: { cellWidth: 40, halign: 'center' as const },
            2: { cellWidth: 40, halign: 'center' as const },
            3: { cellWidth: 40, halign: 'center' as const },
          },
          ...tableStyles,
        });
      }
      
      // Rodapé
      const finalY = (doc as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY || yPosition;
      
      // Linha separadora do rodapé
      doc.setDrawColor(200, 200, 200);
      doc.line(margin, finalY + 10, pageWidth - margin, finalY + 10);
      
      // Informações do rodapé
      doc.setFontSize(8);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(100, 100, 100);
      
      const totalPaginas = doc.getNumberOfPages();
      for (let i = 1; i <= totalPaginas; i++) {
        doc.setPage(i);
        doc.text(`Página ${i} de ${totalPaginas}`, pageWidth - margin, pageHeight - 10, { align: 'right' });
        doc.text('Relatório gerado pelo sistema DF Estágios', margin, pageHeight - 10);
        doc.text(`Total de estagiários: ${estagiariosFiltrados.length}`, pageWidth / 2, pageHeight - 10, { align: 'center' });
      }
      
      // Salvar PDF
      const nomeArquivo = `Relatorio_Estagiarios_${dataFormatada.replace(/\//g, '-')}_${horaFormatada.replace(/:/g, '-')}.pdf`;
      doc.save(nomeArquivo);
      
    } catch (error) {
      console.error('Erro ao gerar PDF:', error);
      alert('Erro ao gerar PDF: ' + (error instanceof Error ? error.message : String(error)));
    }
  };

  const handleEdit = (estagiario: Estagiario) => {
    setEditingEstagiario(estagiario);
    setEditForm({
      telefone1: estagiario.telefone1 || '',
      telefone2: estagiario.telefone2 || '',
      endereco: estagiario.endereco || '',
      bairro: estagiario.bairro || '',
      cidade: estagiario.cidade || '',
      uf: estagiario.uf || '',
      complemento: estagiario.complemento || '',
      grauInstrucao: estagiario.grauInstrucao || '',
      curso: estagiario.curso || ''
    });
    setShowEditModal(true);
  };

  const handleSaveEdit = async () => {
    if (!editingEstagiario) return;

    try {
      setLoadingEdit(true);
      await estagiariosService.update(editingEstagiario.id!, {
        telefone1: editForm.telefone1,
        telefone2: editForm.telefone2,
        endereco: editForm.endereco,
        bairro: editForm.bairro,
        cidade: editForm.cidade,
        uf: editForm.uf,
        complemento: editForm.complemento,
        grauInstrucao: editForm.grauInstrucao,
        curso: editForm.curso
      });

      setEstagiarios(prev => prev.map(estagiario => 
        estagiario.id === editingEstagiario.id 
          ? { ...estagiario, ...editForm }
          : estagiario
      ));

      setShowEditModal(false);
      setEditingEstagiario(null);
    } catch (error) {
      console.error('Erro ao atualizar estagiário:', error);
    } finally {
      setLoadingEdit(false);
    }
  };

  const handleCloseModal = () => {
    setShowEditModal(false);
    setEditingEstagiario(null);
    setEditForm({
      telefone1: '',
      telefone2: '',
      endereco: '',
      bairro: '',
      cidade: '',
      uf: '',
      complemento: '',
      grauInstrucao: '',
      curso: ''
    });
  };

  const filtrarEstagiarios = () => {
    return estagiarios.filter(estagiario => {
      const matchNome = estagiario.nome.toLowerCase().includes(filtroNome.toLowerCase());
      const matchCidade = filtroCidade === '' || estagiario.cidade === filtroCidade;
      const matchBairro = filtroBairro === '' || estagiario.bairro === filtroBairro;
      const matchCurso = filtroCurso === '' || 
        (estagiario.curso && estagiario.curso.toLowerCase().includes(filtroCurso.toLowerCase()));
      const matchEscolaridade = filtroEscolaridade === '' || estagiario.grauInstrucao === filtroEscolaridade;
      
      const idade = calcularIdade(estagiario.dataNascimento || '');
      const matchIdade = filtroIdade === '' || idade.toString() === filtroIdade;
      
      const matchSexo = filtroSexo === '' || estagiario.sexo === filtroSexo;

      const matchAperfeicoamento = filtroAperfeicoamento === '' || 
        (estagiario.aperfeicoamento && estagiario.aperfeicoamento.some(skill => 
          skill.toLowerCase().includes(filtroAperfeicoamento.toLowerCase())
        ));

      // Filtro de vinculação com empresas
      const matchVinculados = filtroVinculados === '' || (() => {
        const estagiarioId = estagiario.id || '';
        const vinculado = estagiarioEstaVinculado(estagiarioId);
        if (filtroVinculados === 'vinculados') {
          return vinculado;
        }
        if (filtroVinculados === 'nao-vinculados') {
          return !vinculado;
        }
        return true;
      })();
      
      return matchNome && matchCidade && matchBairro && matchCurso && matchEscolaridade && matchIdade &&
             matchSexo && matchAperfeicoamento && matchVinculados;
    });
  };

  const estagiariosFiltrados = filtrarEstagiarios();
  const modoListaVinculadosEmpresa = filtroVinculados === 'vinculados';

  const renderStatusBadge = (estagiario: Estagiario) => (
    <span
      onClick={() => estagiario.status === 'inativo' && handleShowMotivo(estagiario)}
      className={`inline-flex px-2 py-1 text-xs font-semibold rounded-full ${
        estagiario.status === 'ativo'
          ? 'bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-200'
          : 'bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200 hover:bg-red-200 dark:hover:bg-red-800 cursor-pointer'
      }`}
    >
      {estagiario.status === 'ativo' ? 'Ativo' : 'Inativo'}
    </span>
  );

  const renderTelefoneCell = (estagiario: Estagiario) => (
    <button
      type="button"
      onClick={() => {
        const numero = estagiario.telefone1?.replace(/\D/g, '');
        if (numero) {
          window.open(`https://wa.me/55${numero}`, '_blank');
        }
      }}
      className="text-sm text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-300 hover:underline cursor-pointer"
    >
      {estagiario.telefone1}
    </button>
  );

  const idadesUnicas = useMemo(
    () =>
      Array.from(
        new Set(
          estagiarios
            .map((e) => calcularIdade(e.dataNascimento || ''))
            .filter((idade) => idade > 0)
        )
      ).sort((a, b) => a - b),
    [estagiarios]
  );
  const cidadesUnicas = Array.from(new Set(estagiarios.map(e => e.cidade).filter(cidade => cidade))).sort();
  const bairrosUnicos = Array.from(new Set(estagiarios.map(e => e.bairro).filter(bairro => bairro))).sort();
  // const escolaridadesUnicas = Array.from(new Set(estagiarios.map(e => e.grauInstrucao).filter(escolaridade => escolaridade))).sort();

  return (
    <ProtectedRoute>
      <div className="min-h-screen bg-gray-50 dark:bg-slate-900 transition-colors">
        <PainelHeader />

        <main className="max-w-7xl mx-auto px-4 py-8 sm:py-12 pt-20 sm:pt-24">
        <div className="mb-6 sm:mb-8">
          <h1 className="text-2xl sm:text-3xl font-bold text-[#004085] dark:text-blue-400 mb-2 px-4 sm:px-0">Painel de Controle</h1>
          <p className="text-gray-600 dark:text-gray-300 text-sm sm:text-base px-4 sm:px-0">Gerencie todos os estagiários cadastrados</p>
        </div>
        {resumeError && <p role="alert" className="mb-5 rounded-lg bg-red-50 p-3 text-red-700">{resumeError}</p>}

        <div className="bg-white dark:bg-slate-800 rounded-lg shadow-lg p-4 sm:p-6 mb-6 transition-colors">
          <h2 className="text-lg sm:text-xl font-bold text-[#004085] dark:text-blue-400 mb-4">Filtros</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Nome
              </label>
              <input
                type="text"
                placeholder="Buscar por nome..."
                value={filtroNome}
                onChange={(e) => setFiltroNome(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#004085] dark:focus:ring-blue-400 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Bairro
              </label>
              <select
                value={filtroBairro}
                onChange={(e) => setFiltroBairro(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#004085] dark:focus:ring-blue-400 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
              >
                <option value="">Todos</option>
                {bairrosUnicos.map(bairro => (
                  <option key={bairro} value={bairro}>{bairro}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Cidade
              </label>
              <select
                value={filtroCidade}
                onChange={(e) => setFiltroCidade(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#004085] dark:focus:ring-blue-400 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
              >
                <option value="">Todas</option>
                {cidadesUnicas.map(cidade => (
                  <option key={cidade} value={cidade}>{cidade}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Idade
              </label>
              <select
                value={filtroIdade}
                onChange={(e) => setFiltroIdade(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#004085] dark:focus:ring-blue-400 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
              >
                <option value="">Todas</option>
                {idadesUnicas.map(idade => (
                  <option key={idade} value={idade.toString()}>{idade} anos</option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Curso
              </label>
              <input
                type="text"
                placeholder="Buscar por curso..."
                value={filtroCurso}
                onChange={(e) => setFiltroCurso(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#004085] dark:focus:ring-blue-400 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Escolaridade
              </label>
              <select
                value={filtroEscolaridade}
                onChange={(e) => setFiltroEscolaridade(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#004085] dark:focus:ring-blue-400 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
              >
                <option value="">Todas</option>
                <option value="fundamental">Fundamental</option>
                <option value="medio">Médio</option>
                <option value="tecnico">Técnico</option>
                <option value="superior">Superior</option>
                <option value="pos-graduacao">Pós-graduação</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 mt-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Sexo
              </label>
              <select
                value={filtroSexo}
                onChange={(e) => setFiltroSexo(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#004085] dark:focus:ring-blue-400 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
              >
                <option value="">Todos</option>
                <option value="masculino">Masculino</option>
                <option value="feminino">Feminino</option>
                <option value="outro">Outro</option>
              </select>
            </div>
          </div>

          {/* Terceira linha de filtros */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 mt-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Aperfeiçoamento/Experiência
              </label>
              <input
                type="text"
                placeholder="Ex: Marketing, Logística, Enfermagem..."
                value={filtroAperfeicoamento}
                onChange={(e) => setFiltroAperfeicoamento(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#004085] dark:focus:ring-blue-400 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-2">
                Status de Vinculação
              </label>
              <select
                value={filtroVinculados}
                onChange={(e) => setFiltroVinculados(e.target.value)}
                className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#004085] dark:focus:ring-blue-400 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
              >
                <option value="">Todos</option>
                <option value="vinculados">Vinculados a Empresas</option>
                <option value="nao-vinculados">Não Vinculados</option>
              </select>
            </div>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-800 rounded-lg shadow-lg overflow-hidden transition-colors">
          <div className="px-4 py-4 border-b border-gray-200 dark:border-gray-700">
            <div className="flex justify-between items-center">
              <h2 className="text-xl font-bold text-[#004085] dark:text-blue-400">
                Estagiários ({estagiariosFiltrados.length})
              </h2>
              <button
                onClick={exportarPDF}
                className="flex items-center px-4 py-2 bg-green-600 hover:bg-green-700 text-white rounded-lg transition-colors"
              >
                <svg className="w-4 h-4 mr-2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                </svg>
                Exportar PDF
              </button>
            </div>
          </div>

          {loading ? (
            <div className="p-8 text-center">
              <div className="inline-block animate-spin rounded-full h-8 w-8 border-b-2 border-[#004085] dark:border-blue-400"></div>
              <p className="mt-2 text-gray-600 dark:text-gray-300">Carregando estagiários...</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table
                className={`w-full table-fixed ${
                  modoListaVinculadosEmpresa ? 'min-w-[1140px]' : 'min-w-[1300px]'
                }`}
              >
              {modoListaVinculadosEmpresa ? (
                <colgroup>
                  <col style={{ width: 230 }} />
                  <col style={{ width: 135 }} />
                  <col style={{ width: 125 }} />
                  <col style={{ width: 125 }} />
                  <col style={{ width: 200 }} />
                  <col style={{ width: 115 }} />
                  <col style={{ width: 115 }} />
                  <col style={{ width: 95 }} />
                </colgroup>
              ) : (
                <colgroup>
                  <col style={{ width: 240 }} />
                  <col style={{ width: 125 }} />
                  <col style={{ width: 70 }} />
                  <col style={{ width: 135 }} />
                  <col style={{ width: 160 }} />
                  <col style={{ width: 175 }} />
                  <col style={{ width: 135 }} />
                  <col style={{ width: 100 }} />
                  <col style={{ width: 150 }} />
                </colgroup>
              )}
              <thead className="bg-gray-50 dark:bg-slate-700">
                {modoListaVinculadosEmpresa ? (
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      Nome
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      CPF
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      Telefone
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      Data de Nascimento
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      Empresa vinculada
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      Valor da bolsa
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      Data de início
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      Status
                    </th>
                  </tr>
                ) : (
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      Nome
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      Telefone
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      Idade
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      Cidade
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      Bairro
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      Curso
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      Grau de Instrução
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      Status
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-300 uppercase tracking-wider">
                      Ações
                    </th>
                  </tr>
                )}
              </thead>
              <tbody className="bg-white dark:bg-slate-800 divide-y divide-gray-200 dark:divide-gray-700">
                {estagiariosFiltrados.map((estagiario) =>
                  modoListaVinculadosEmpresa ? (
                    <tr key={estagiario.id} className="hover:bg-gray-50 dark:hover:bg-slate-700">
                      <td className="px-4 py-4 truncate" title={estagiario.nome}>
                        <div className="text-sm font-medium text-gray-900 dark:text-gray-100 truncate">
                          {estagiario.nome}
                        </div>
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap">
                        <div className="text-sm text-gray-900 dark:text-gray-100">
                          {formatCpfDisplay(estagiario.cpf)}
                        </div>
                      </td>
                      <td className="px-4 py-4 truncate">
                        <div className="truncate">{renderTelefoneCell(estagiario)}</div>
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap">
                        <div className="text-sm text-gray-900 dark:text-gray-100">
                          {formatDateDisplay(estagiario.dataNascimento)}
                        </div>
                      </td>
                      <td className="px-4 py-4 truncate" title={getEmpresaVinculadaLabel(estagiario)}>
                        <div className="text-sm text-gray-900 dark:text-gray-100 truncate">
                          {getEmpresaVinculadaLabel(estagiario)}
                        </div>
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap">
                        <div className="text-sm text-gray-900 dark:text-gray-100">
                          {formatBolsaDisplay(estagiario.estagioValorBolsa)}
                        </div>
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap">
                        <div className="text-sm text-gray-900 dark:text-gray-100">
                          {formatDateDisplay(estagiario.estagioDataInicio)}
                        </div>
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap">
                        {renderStatusBadge(estagiario)}
                      </td>
                    </tr>
                  ) : (
                    <tr key={estagiario.id} className="hover:bg-gray-50 dark:hover:bg-slate-700">
                      <td className="px-4 py-4 truncate" title={estagiario.nome}>
                        <div className="text-sm font-medium text-gray-900 dark:text-gray-100 truncate">{estagiario.nome}</div>
                      </td>
                      <td className="px-4 py-4 truncate">
                        <div className="truncate">{renderTelefoneCell(estagiario)}</div>
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap">
                        <div className="text-sm text-gray-900 dark:text-gray-100">
                          {estagiario.dataNascimento ? `${calcularIdade(estagiario.dataNascimento)} anos` : '-'}
                        </div>
                      </td>
                      <td className="px-4 py-4 truncate" title={estagiario.cidade}>
                        <div className="text-sm text-gray-900 dark:text-gray-100 truncate">{estagiario.cidade}</div>
                      </td>
                      <td className="px-4 py-4 truncate" title={estagiario.bairro || '-'}>
                        <div className="text-sm text-gray-900 dark:text-gray-100 truncate">{estagiario.bairro || '-'}</div>
                      </td>
                      <td className="px-4 py-4 truncate" title={estagiario.curso || '-'}>
                        <div className="text-sm text-gray-900 dark:text-gray-100 truncate">{estagiario.curso || '-'}</div>
                      </td>
                      <td className="px-4 py-4 truncate" title={estagiario.grauInstrucao}>
                        <div className="text-sm text-gray-900 dark:text-gray-100 truncate">{estagiario.grauInstrucao}</div>
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap">
                        {renderStatusBadge(estagiario)}
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap text-sm font-medium">
                        {estagiario.curriculoStoragePath && (
                          <button
                            type="button"
                            onClick={async () => {
                              setResumeError('');
                              const target = window.open('', '_blank');
                              try {
                                const url = await getDownloadURL(ref(storage, estagiario.curriculoStoragePath));
                                if (target) target.location.href = url;
                                else window.location.href = url;
                              } catch {
                                target?.close();
                                setResumeError('Não foi possível abrir o currículo. Confira as permissões do Storage.');
                              }
                            }}
                            className="text-[#004085] dark:text-blue-400 hover:underline mr-3"
                          >
                            Currículo
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleEdit(estagiario)}
                          className="text-[#004085] dark:text-blue-400 hover:text-[#0056B3] dark:hover:text-blue-300 mr-3"
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleStatus(estagiario.id!, estagiario.status)}
                          disabled={loadingStatus === estagiario.id}
                          className={`${
                            estagiario.status === 'ativo'
                              ? 'text-orange-600 hover:text-orange-900 dark:text-orange-400 dark:hover:text-orange-300'
                              : 'text-green-600 hover:text-green-900 dark:text-green-400 dark:hover:text-green-300'
                          } ${loadingStatus === estagiario.id ? 'opacity-50 cursor-not-allowed' : ''}`}
                        >
                          {loadingStatus === estagiario.id ? (
                            <div className="inline-block animate-spin rounded-full h-4 w-4 border-b-2 border-current"></div>
                          ) : (
                            estagiario.status === 'ativo' ? 'Inativar' : 'Ativar'
                          )}
                        </button>
                      </td>
                    </tr>
                  )
                )}
              </tbody>
            </table>
            
            {estagiariosFiltrados.length === 0 && (
              <div className="text-center py-8">
                <p className="text-gray-500 dark:text-gray-400">Nenhum estagiário encontrado com os filtros aplicados.</p>
              </div>
            )}
          </div>
        )}
      </div>

      <AnimatedModal open={showEditModal} onClose={handleCloseModal}>
          <div className="bg-white dark:bg-slate-800 rounded-lg p-6 w-full max-w-md mx-4 transition-colors">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-lg font-bold text-[#004085] dark:text-blue-400">
                Editar {editingEstagiario?.nome}
              </h3>
              <button
                onClick={handleCloseModal}
                className="text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300"
              >
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Telefone Principal
                </label>
                <input
                  type="text"
                  value={editForm.telefone1}
                  onChange={(e) => setEditForm({...editForm, telefone1: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#004085] dark:focus:ring-blue-400 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Telefone Secundário
                </label>
                <input
                  type="text"
                  value={editForm.telefone2}
                  onChange={(e) => setEditForm({...editForm, telefone2: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#004085] dark:focus:ring-blue-400 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Endereço
                </label>
                <input
                  type="text"
                  value={editForm.endereco}
                  onChange={(e) => setEditForm({...editForm, endereco: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#004085] dark:focus:ring-blue-400 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Bairro
                </label>
                <input
                  type="text"
                  value={editForm.bairro}
                  onChange={(e) => setEditForm({...editForm, bairro: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#004085] dark:focus:ring-blue-400 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Cidade
                </label>
                <input
                  type="text"
                  value={editForm.cidade}
                  onChange={(e) => setEditForm({...editForm, cidade: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#004085] dark:focus:ring-blue-400 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  UF
                </label>
                <input
                  type="text"
                  value={editForm.uf}
                  onChange={(e) => setEditForm({...editForm, uf: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#004085] dark:focus:ring-blue-400 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Complemento
                </label>
                <input
                  type="text"
                  value={editForm.complemento}
                  onChange={(e) => setEditForm({...editForm, complemento: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#004085] dark:focus:ring-blue-400 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Escolaridade
                </label>
                <select
                  value={editForm.grauInstrucao}
                  onChange={(e) => setEditForm({...editForm, grauInstrucao: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#004085] dark:focus:ring-blue-400 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
                >
                  <option value="">Selecione</option>
                  <option value="fundamental">Fundamental</option>
                  <option value="medio">Médio</option>
                  <option value="tecnico">Técnico</option>
                  <option value="superior">Superior</option>
                  <option value="pos-graduacao">Pós-graduação</option>
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                  Curso
                </label>
                <input
                  type="text"
                  value={editForm.curso}
                  onChange={(e) => setEditForm({...editForm, curso: e.target.value})}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#004085] dark:focus:ring-blue-400 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
                  placeholder="Digite o nome do curso"
                />
              </div>
            </div>

            <div className="flex justify-end space-x-3 mt-6">
              <button
                onClick={handleCloseModal}
                className="px-4 py-2 text-gray-600 dark:text-gray-300 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-700"
              >
                Cancelar
              </button>
              <button
                onClick={handleSaveEdit}
                disabled={loadingEdit}
                className="px-4 py-2 bg-[#004085] dark:bg-blue-600 text-white rounded-lg hover:bg-[#0056B3] dark:hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {loadingEdit ? (
                  <div className="inline-block animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                ) : (
                  'Salvar'
                )}
              </button>
            </div>
          </div>
      </AnimatedModal>

      <AnimatedModal open={showInativarModal} onClose={handleCancelarInativacao}>
           <div className="bg-white dark:bg-slate-800 rounded-lg p-6 w-full max-w-md mx-4 transition-colors">
             <div className="flex justify-between items-center mb-4">
               <h3 className="text-lg font-bold text-[#004085] dark:text-blue-400">
                 Inativar {inativandoEstagiario?.nome}
               </h3>
               <button
                 onClick={handleCancelarInativacao}
                 className="text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300"
               >
                 <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                   <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                 </svg>
               </button>
             </div>

             <div className="space-y-4">
               <p className="text-sm text-gray-700 dark:text-gray-300">
                 Você tem certeza que deseja inativar o estagiário <b>{inativandoEstagiario?.nome}</b>?
               </p>
               <div>
                 <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                   Motivo da Inativação
                 </label>
                 <textarea
                   value={motivoInativacao}
                   onChange={(e) => setMotivoInativacao(e.target.value)}
                   rows={4}
                   className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-[#004085] dark:focus:ring-blue-400 focus:border-transparent bg-white dark:bg-slate-700 text-gray-900 dark:text-gray-100"
                 />
               </div>
             </div>

             <div className="flex justify-end space-x-3 mt-6">
               <button
                 onClick={handleCancelarInativacao}
                 className="px-4 py-2 text-gray-600 dark:text-gray-300 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-700"
               >
                 Cancelar
               </button>
               <button
                 onClick={handleConfirmarInativacao}
                 disabled={loadingInativacao || !motivoInativacao.trim()}
                 className="px-4 py-2 bg-red-600 text-white rounded-lg hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed"
               >
                 {loadingInativacao ? (
                   <div className="inline-block animate-spin rounded-full h-4 w-4 border-b-2 border-white"></div>
                 ) : (
                   'Confirmar Inativação'
                 )}
               </button>
             </div>
           </div>
      </AnimatedModal>

      <AnimatedModal open={showMotivoModal} onClose={handleCloseMotivoModal}>
           <div className="bg-white dark:bg-slate-800 rounded-lg p-6 w-full max-w-md mx-4 transition-colors">
             <div className="flex justify-between items-center mb-4">
               <h3 className="text-lg font-bold text-[#004085] dark:text-blue-400">
                 {estagiarioMotivo?.nome} inativado
               </h3>
               <button
                 onClick={handleCloseMotivoModal}
                 className="text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300"
               >
                 <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                   <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                 </svg>
               </button>
             </div>

             <div className="space-y-4">
               <div>
                 <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">
                   Motivo da Inativação
                 </label>
                 <textarea
                   value={estagiarioMotivo?.motivoInativacao || ''}
                   readOnly
                   rows={4}
                   className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-gray-50 dark:bg-slate-700 text-gray-900 dark:text-gray-100"
                 />
               </div>
             </div>

             <div className="flex justify-end mt-6">
               <button
                 onClick={handleCloseMotivoModal}
                 className="px-4 py-2 text-gray-600 dark:text-gray-300 border border-gray-300 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-slate-700"
               >
                 Sair
               </button>
             </div>
           </div>
      </AnimatedModal>
        </main>
      </div>
    </ProtectedRoute>
  );
}
