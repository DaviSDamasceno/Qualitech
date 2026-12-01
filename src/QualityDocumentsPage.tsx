import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import * as pdfjsLib from 'pdfjs-dist'
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Check,
  Download,
  Eye,
  FileCheck2,
  FilePlus,
  FileText,
  History,
  Layers,
  Lock,
  Maximize,
  Minimize,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Search,
  Settings2,
  Shield,
  Tag,
  Trash2,
  UploadCloud,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { apiRequest } from './api/client'
import { useLiveSync } from './api/liveSync'
import './QualityDocumentsPage.css'

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker

export interface QualityDocument {
  id: number
  code: string
  title: string
  document_type: string
  current_revision: string
  revision_date: string
  next_review_date: string
  status: string
  created_at: string
  updated_at: string
  current_version_id: number | null
  file_name: string | null
  file_size_bytes: number | null
  cost_centers: { id: number; name: string; code: string }[]
  total_revisions: number
}

export interface QualityDocumentVersion {
  id: number
  revision: string
  revision_date: string
  file_name: string
  file_size_bytes: number
  file_hash_sha256: string
  change_summary: string
  is_current: boolean
  created_at: string
  created_by_name: string
}

export interface CostCenter {
  id: number
  code: string
  name: string
  description: string
  active?: boolean
  document_count?: number
  user_count?: number
}

export interface QualityDocumentType {
  id?: number
  code: string
  name: string
  description: string
  active?: boolean
  document_count?: number
}

interface UserSessionInfo {
  id: number
  displayName: string
  email: string
  role: 'admin' | 'member'
  isQualityTeam?: boolean
}

export default function QualityDocumentsPage({ user }: { user: UserSessionInfo }) {
  const [documents, setDocuments] = useState<QualityDocument[]>([])
  const [types, setTypes] = useState<QualityDocumentType[]>([])
  const [costCenters, setCostCenters] = useState<CostCenter[]>([])
  const [canManage, setCanManage] = useState(user.role === 'admin' || Boolean(user.isQualityTeam))
  const [userCostCenterIds, setUserCostCenterIds] = useState<number[]>([])

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [successNotice, setSuccessNotice] = useState('')

  // Filtros
  const [search, setSearch] = useState('')
  const [selectedType, setSelectedType] = useState('ALL')
  const [selectedCostCenter, setSelectedCostCenter] = useState('ALL')
  const [selectedStatus, setSelectedStatus] = useState<'ALL' | 'active' | 'inactive'>('ALL')

  // Modais
  const [isManageOpen, setIsManageOpen] = useState(false)
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [editingDoc, setEditingDoc] = useState<QualityDocument | null>(null)
  const [newRevisionDoc, setNewRevisionDoc] = useState<QualityDocument | null>(null)
  const [historyDoc, setHistoryDoc] = useState<QualityDocument | null>(null)
  const [historyVersions, setHistoryVersions] = useState<QualityDocumentVersion[]>([])
  const [historyLoading, setHistoryLoading] = useState(false)

  // Visualizador Seguro
  const [viewingDoc, setViewingDoc] = useState<QualityDocument | null>(null)
  const [viewingVersionId, setViewingVersionId] = useState<number | null>(null)

  // Carrega metadados (tipos, centros de custo, permissões)
  const loadMeta = useCallback(async () => {
    try {
      const meta = await apiRequest<{
        types: QualityDocumentType[]
        costCenters: CostCenter[]
        canManage: boolean
        userCostCenterIds: number[]
      }>('/api/quality-documents/meta')

      setTypes(meta.types)
      setCostCenters(meta.costCenters)
      setCanManage(meta.canManage)
      setUserCostCenterIds(meta.userCostCenterIds)
    } catch {
      // Ignora erro de meta se rota temporariamente inacessível
    }
  }, [])

  // Carrega lista de documentos
  const loadDocuments = useCallback(async () => {
    try {
      const data = await apiRequest<{ documents: QualityDocument[] }>('/api/quality-documents')
      setDocuments(data.documents)
      setError('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao carregar repositório de documentos.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadMeta()
    void loadDocuments()
  }, [loadMeta, loadDocuments])

  // Sincronização em tempo real via SSE
  useLiveSync(['quality-documents'], () => {
    void loadDocuments()
  })

  // Documentos filtrados
  const filteredDocuments = useMemo(() => {
    return documents.filter((doc) => {
      const matchesSearch =
        search.trim() === '' ||
        doc.title.toLowerCase().includes(search.toLowerCase()) ||
        doc.code.toLowerCase().includes(search.toLowerCase()) ||
        doc.document_type.toLowerCase().includes(search.toLowerCase()) ||
        doc.cost_centers.some((cc) => cc.name.toLowerCase().includes(search.toLowerCase()))

      const matchesType = selectedType === 'ALL' || doc.document_type === selectedType

      const matchesCostCenter =
        selectedCostCenter === 'ALL' ||
        doc.cost_centers.some((cc) => String(cc.id) === selectedCostCenter)

      const matchesStatus =
        selectedStatus === 'ALL' || doc.status === selectedStatus

      return matchesSearch && matchesType && matchesCostCenter && matchesStatus
    })
  }, [documents, search, selectedType, selectedCostCenter, selectedStatus])

  // Alternar status ativo / inativo do documento
  const handleToggleStatus = async (doc: QualityDocument) => {
    const nextStatus = doc.status === 'active' ? 'inactive' : 'active'
    const actionLabel = nextStatus === 'active' ? 'reativar' : 'inativar'
    if (!window.confirm(`Deseja realmente ${actionLabel} o documento "${doc.title}"?`)) {
      return
    }

    try {
      await apiRequest(`/api/quality-documents/${doc.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      })
      showNotice(`Documento ${nextStatus === 'active' ? 'reativado' : 'inativado'} com sucesso!`)
      void loadDocuments()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao alterar status do documento.')
    }
  }

  // Excluir documento permanentemente (administrador)
  const handleDeleteDocument = async (doc: QualityDocument) => {
    if (!window.confirm(`ATENÇÃO: Deseja realmente EXCLUIR permanentemente o documento "${doc.title}" e todo o histórico de versões?\n\nEsta operação removerá os arquivos e não poderá ser desfeita.`)) {
      return
    }

    try {
      await apiRequest(`/api/quality-documents/${doc.id}`, {
        method: 'DELETE',
      })
      showNotice(`Documento "${doc.title}" excluído permanentemente!`)
      void loadDocuments()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao excluir documento.')
    }
  }

  // Abrir histórico de versões
  const handleOpenHistory = async (doc: QualityDocument) => {
    setHistoryDoc(doc)
    setHistoryLoading(true)
    try {
      const details = await apiRequest<{ versions: QualityDocumentVersion[] }>(`/api/quality-documents/${doc.id}`)
      setHistoryVersions(details.versions)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao buscar histórico de versões.')
    } finally {
      setHistoryLoading(false)
    }
  }

  // Visualizar documento no leitor seguro
  const handleViewDocument = (doc: QualityDocument, versionId?: number) => {
    setViewingDoc(doc)
    setViewingVersionId(versionId ?? doc.current_version_id)
  }

  // Notificação temporária
  const showNotice = (text: string) => {
    setSuccessNotice(text)
    setTimeout(() => setSuccessNotice(''), 4500)
  }

  return (
    <div className="quality-docs-page">
      {/* 1. HERO HEADER */}
      <section className="qd-hero">
        <div className="qd-hero-info">
          <div className="qd-hero-badge">
            <Shield size={13} />
            <span>SGQ · PBQP-H / ISO 9001</span>
          </div>
          <h1 className="qd-hero-title">Repositório de Documentos da Qualidade</h1>
          <p className="qd-hero-desc">
            {canManage
              ? 'Gestão corporativa de padrões, procedimentos operacionais, instruções de trabalho e formulários técnicos.'
              : 'Consulte os procedimentos operacionais e documentos técnicos homologados dos seus centros de custo.'}
          </p>
        </div>

        <div className="qd-hero-actions">
          {canManage && (
            <>
              <button
                type="button"
                className="qd-btn-secondary"
                onClick={() => setIsManageOpen(true)}
                title="Cadastrar e editar tipos de documentos e setores / obras"
              >
                <Settings2 size={16} />
                <span>Tipos & Obras</span>
              </button>
              <button
                type="button"
                className="qd-btn-primary"
                onClick={() => setIsCreateOpen(true)}
              >
                <Plus size={16} />
                <span>Novo Documento PDF</span>
              </button>
            </>
          )}
        </div>
      </section>

      {/* AVISOS E ERROS */}
      {successNotice && (
        <div className="despojado-alert" style={{ background: '#f0fdf4', borderColor: '#bbf7d0', color: '#15803d' }}>
          <Check size={16} />
          <span>{successNotice}</span>
        </div>
      )}

      {error && (
        <div className="despojado-alert api-alert">
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {/* 2. STATS BAR */}
      <section className="qd-stats-grid">
        <div className="qd-stat-card">
          <div className="qd-stat-icon blue">
            <FileText size={20} />
          </div>
          <div className="qd-stat-details">
            <span className="qd-stat-val">{documents.length}</span>
            <span className="qd-stat-lbl">Documentos Disponíveis</span>
          </div>
        </div>

        <div className="qd-stat-card">
          <div className="qd-stat-icon green">
            <Layers size={20} />
          </div>
          <div className="qd-stat-details">
            <span className="qd-stat-val">
              {canManage ? costCenters.length : userCostCenterIds.length}
            </span>
            <span className="qd-stat-lbl">
              {canManage ? 'Centros de Custo Ativos' : 'Centros de Custo Autorizados'}
            </span>
          </div>
        </div>

        <div className="qd-stat-card">
          <div className="qd-stat-icon purple">
            <History size={20} />
          </div>
          <div className="qd-stat-details">
            <span className="qd-stat-val">
              {documents.reduce((acc, curr) => acc + (curr.total_revisions || 1), 0)}
            </span>
            <span className="qd-stat-lbl">Versões Controladas</span>
          </div>
        </div>
      </section>

      {/* 3. TOOLBAR COM BUSCA E FILTROS */}
      <section className="qd-toolbar">
        <div className="qd-search-box">
          <Search size={16} />
          <input
            type="text"
            className="qd-search-input"
            placeholder="Buscar por nome, código, tipo ou centro de custo..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div className="qd-filters-group">
          <select
            className="qd-select"
            value={selectedType}
            onChange={(e) => setSelectedType(e.target.value)}
          >
            <option value="ALL">Todos os Tipos</option>
            {types.map((t) => (
              <option key={t.code} value={t.code}>
                {t.name}
              </option>
            ))}
          </select>

          <select
            className="qd-select"
            value={selectedCostCenter}
            onChange={(e) => setSelectedCostCenter(e.target.value)}
          >
            <option value="ALL">Todos os Centros de Custo</option>
            {costCenters
              .filter((cc) => canManage || userCostCenterIds.includes(cc.id))
              .map((cc) => (
                <option key={cc.id} value={String(cc.id)}>
                  {cc.name}
                </option>
              ))}
          </select>

          {canManage && (
            <select
              className="qd-select"
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value as 'ALL' | 'active' | 'inactive')}
              title="Filtrar por status do documento"
            >
              <option value="ALL">Todos os Status</option>
              <option value="active">Apenas Ativos</option>
              <option value="inactive">Apenas Inativos</option>
            </select>
          )}
        </div>
      </section>

      {/* 4. TABELA DE DOCUMENTOS */}
      <section className="qd-table-wrapper">
        {loading ? (
          <div className="qd-empty-state">
            <RefreshCw size={24} className="spin" />
            <p>Carregando repositório de documentos...</p>
          </div>
        ) : filteredDocuments.length === 0 ? (
          <div className="qd-empty-state">
            <div className="qd-empty-icon">
              <FileCheck2 size={28} />
            </div>
            <h3 className="qd-empty-title">Nenhum documento encontrado</h3>
            <p className="qd-empty-desc">
              {canManage
                ? 'Nenhum documento cadastrado atende aos filtros atuais. Clique em "Novo Documento PDF" para começar.'
                : 'Não há documentos homologados para os centros de custo vinculados ao seu perfil.'}
            </p>
          </div>
        ) : (
          <table className="qd-table">
            <thead>
              <tr>
                <th>Documento</th>
                <th>Tipo</th>
                <th>Revisão</th>
                <th>Centros de Custo</th>
                <th>Datas de Controle</th>
                {canManage && <th style={{ textAlign: 'center' }}>Status</th>}
                <th style={{ textAlign: 'right' }}>Ações</th>
              </tr>
            </thead>
            <tbody>
              {filteredDocuments.map((doc) => (
                <tr key={doc.id}>
                  <td>
                    <div className="qd-doc-main">
                      <div className="qd-doc-type-icon">
                        <FileText size={18} />
                      </div>
                      <div className="qd-doc-titles">
                        <span className="qd-doc-name">{doc.title}</span>
                        {doc.code && <span className="qd-doc-code">{doc.code}</span>}
                      </div>
                    </div>
                  </td>
                  <td>
                    <span className="qd-badge-type">{doc.document_type}</span>
                  </td>
                  <td>
                    <span className="qd-badge-rev">Rev. {doc.current_revision}</span>
                  </td>
                  <td>
                    <div className="qd-cc-pills">
                      {doc.cost_centers && doc.cost_centers.length > 0 ? (
                        doc.cost_centers.map((cc) => (
                          <span key={cc.id} className="qd-cc-pill" title={cc.name}>
                            {cc.name}
                          </span>
                        ))
                      ) : (
                        <span className="qd-cc-pill" style={{ opacity: 0.6 }}>
                          Geral
                        </span>
                      )}
                    </div>
                  </td>
                  <td>
                    <div className="qd-dates-col">
                      <span>
                        <strong className="qd-date-lbl">Rev: </strong>
                        {new Date(doc.revision_date).toLocaleDateString('pt-BR')}
                      </span>
                      <span>
                        <strong className="qd-date-lbl">Próx. Análise: </strong>
                        {new Date(doc.next_review_date).toLocaleDateString('pt-BR')}
                      </span>
                    </div>
                  </td>
                  {canManage && (
                    <td style={{ textAlign: 'center' }}>
                      <span className={`qd-status-badge ${doc.status === 'active' ? 'active' : 'inactive'}`}>
                        {doc.status === 'active' ? 'Ativo' : 'Inativo'}
                      </span>
                    </td>
                  )}
                  <td>
                    <div className="qd-row-actions">
                      {/* Botão de Visualização em Tela (Sem download para usuários normais) */}
                      <button
                        type="button"
                        className="qd-action-btn view-btn"
                        onClick={() => handleViewDocument(doc)}
                        title="Visualizar documento em tela"
                      >
                        <Eye size={14} />
                        <span>Visualizar</span>
                      </button>

                      {/* Botão de Histórico de Versões */}
                      <button
                        type="button"
                        className="qd-action-btn icon-only"
                        onClick={() => handleOpenHistory(doc)}
                        title="Controle de versão e histórico"
                      >
                        <History size={14} />
                      </button>

                      {/* Ações Administrativas / Setor de Qualidade */}
                      {canManage && (
                        <>
                          <button
                            type="button"
                            className="qd-action-btn icon-only"
                            onClick={() => setNewRevisionDoc(doc)}
                            title="Publicar nova revisão (Novo PDF)"
                          >
                            <FilePlus size={14} />
                          </button>
                          <button
                            type="button"
                            className="qd-action-btn icon-only"
                            onClick={() => setEditingDoc(doc)}
                            title="Editar dados e centros de custo"
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            type="button"
                            className="qd-action-btn icon-only"
                            onClick={() => void handleToggleStatus(doc)}
                            title={doc.status === 'active' ? 'Inativar documento' : 'Reativar documento'}
                            style={{ color: doc.status === 'active' ? '#eab308' : '#22c55e' }}
                          >
                            <Power size={14} />
                          </button>
                        </>
                      )}

                      {/* Excluir documento (apenas administradores) */}
                      {user.role === 'admin' && (
                        <button
                          type="button"
                          className="qd-action-btn icon-only"
                          onClick={() => void handleDeleteDocument(doc)}
                          title="Excluir documento permanentemente"
                          style={{ color: '#ef4444' }}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {/* 4.1. MODAL DE GESTÃO DE TIPOS E SETORES / OBRAS */}
      {isManageOpen && (
        <ManageTypesAndCostCentersModal
          onClose={() => setIsManageOpen(false)}
          onRefresh={() => {
            void loadMeta()
            void loadDocuments()
          }}
          showNotice={showNotice}
        />
      )}

      {/* 5. MODAL DE CADASTRO DE NOVO DOCUMENTO */}
      {isCreateOpen && (
        <CreateDocumentModal
          types={types}
          costCenters={costCenters}
          onClose={() => setIsCreateOpen(false)}
          onSuccess={() => {
            setIsCreateOpen(false)
            showNotice('Documento cadastrado com sucesso!')
            void loadDocuments()
          }}
        />
      )}

      {/* 6. MODAL DE EDIÇÃO DE METADADOS */}
      {editingDoc && (
        <EditDocumentModal
          document={editingDoc}
          types={types}
          costCenters={costCenters}
          onClose={() => setEditingDoc(null)}
          onSuccess={() => {
            setEditingDoc(null)
            showNotice('Documento atualizado com sucesso!')
            void loadDocuments()
          }}
        />
      )}

      {/* 7. MODAL DE NOVA REVISÃO */}
      {newRevisionDoc && (
        <NewRevisionModal
          document={newRevisionDoc}
          onClose={() => setNewRevisionDoc(null)}
          onSuccess={() => {
            setNewRevisionDoc(null)
            showNotice('Nova revisão publicada com sucesso!')
            void loadDocuments()
          }}
        />
      )}

      {/* 8. MODAL DE HISTÓRICO DE VERSÕES */}
      {historyDoc && (
        <VersionHistoryModal
          document={historyDoc}
          versions={historyVersions}
          loading={historyLoading}
          onClose={() => setHistoryDoc(null)}
          onViewVersion={(versionId) => handleViewDocument(historyDoc, versionId)}
        />
      )}

      {/* 9. VISUALIZADOR SEGURO DE PDF EM TELA (TELA INTEIRA VIA PORTAL) */}
      {viewingDoc &&
        createPortal(
          <SecurePdfViewer
            document={viewingDoc}
            versionId={viewingVersionId}
            user={user}
            canDownload={canManage}
            onClose={() => {
              setViewingDoc(null)
              setViewingVersionId(null)
            }}
          />,
          document.body,
        )}
    </div>
  )
}

type PdfDoc = Awaited<ReturnType<typeof pdfjsLib.getDocument>['promise']>

/* =========================================================================
   SUBCOMPONENTE: PÁGINA RENDERIZADA EM CANVAS (SEM PLUG-IN NATIVO DO NAVEGADOR)
   ========================================================================= */
function PdfPage({
  pdfDoc,
  pageNumber,
  scale,
  user,
  timestamp,
}: {
  pdfDoc: PdfDoc
  pageNumber: number
  scale: number
  user: UserSessionInfo
  timestamp: string
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const renderTaskRef = useRef<any>(null)
  const [pageSize, setPageSize] = useState<{ width: number; height: number } | null>(null)

  useEffect(() => {
    let isCancelled = false

    async function renderPage() {
      if (!canvasRef.current) return
      try {
        const page = await pdfDoc.getPage(pageNumber)
        if (isCancelled) return

        const viewport = page.getViewport({ scale })
        const canvas = canvasRef.current
        if (!canvas) return
        const context = canvas.getContext('2d')
        if (!context) return

        const outputScale = window.devicePixelRatio || 1
        canvas.width = Math.floor(viewport.width * outputScale)
        canvas.height = Math.floor(viewport.height * outputScale)
        canvas.style.width = `${Math.floor(viewport.width)}px`
        canvas.style.height = `${Math.floor(viewport.height)}px`
        setPageSize({ width: Math.floor(viewport.width), height: Math.floor(viewport.height) })

        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel()
          } catch {
            // ignora cancelamento prévio
          }
        }

        const renderContext = {
          canvas,
          canvasContext: context,
          viewport,
          transform: outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined,
        }

        const renderTask = page.render(renderContext)
        renderTaskRef.current = renderTask
        await renderTask.promise
      } catch (err: any) {
        if (err?.name !== 'RenderingCancelledException') {
          console.error(`Erro ao renderizar página ${pageNumber}:`, err)
        }
      }
    }

    void renderPage()

    return () => {
      isCancelled = true
      if (renderTaskRef.current) {
        try {
          renderTaskRef.current.cancel()
        } catch {
          // ignora
        }
      }
    }
  }, [pdfDoc, pageNumber, scale])

  return (
    <div
      className="qd-page-card"
      style={{
        width: pageSize ? `${pageSize.width}px` : 'auto',
        minHeight: pageSize ? `${pageSize.height}px` : '200px',
      }}
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
    >
      <div className="qd-page-number-tag">
        <FileText size={12} />
        <span>Página {pageNumber} de {pdfDoc.numPages}</span>
      </div>
      <div className="qd-canvas-container">
        <canvas ref={canvasRef} className="qd-pdf-canvas" />
        <div className="qd-watermark-overlay" aria-hidden="true">
          <span className="qd-watermark-line">
            AC ENGENHARIA · QUALIDADE · USO EXCLUSIVO EM TELA POR {user.displayName.toUpperCase()} ({user.email}) · {timestamp}
          </span>
          <span className="qd-watermark-line">
            DOCUMENTO CONTROLADO · CÓPIA NÃO AUTORIZADA PARA DOWNLOAD OU IMPRESSÃO
          </span>
          <span className="qd-watermark-line">
            AC ENGENHARIA · QUALIDADE · USO EXCLUSIVO EM TELA POR {user.displayName.toUpperCase()} ({user.email}) · {timestamp}
          </span>
        </div>
      </div>
    </div>
  )
}

/* =========================================================================
   SUBCOMPONENTE: VISUALIZADOR SEGURO DE PDF EM TELA (SEM PERMISSÃO DE BAIXAR)
   ========================================================================= */
function SecurePdfViewer({
  document,
  versionId,
  user,
  canDownload,
  onClose,
}: {
  document: QualityDocument
  versionId: number | null
  user: UserSessionInfo
  canDownload: boolean
  onClose: () => void
}) {
  const [timestamp] = useState(() => new Date().toLocaleString('pt-BR'))
  const viewerUrl = `/api/quality-documents/${document.id}/view${versionId ? `?versionId=${versionId}` : ''}`

  const [pdfDoc, setPdfDoc] = useState<PdfDoc | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [scale, setScale] = useState(1.1)
  const [securityNotice, setSecurityNotice] = useState('')
  const [isFullscreen, setIsFullscreen] = useState(false)

  // Bloqueia rolagem do body de fundo enquanto o leitor em tela cheia estiver aberto
  useEffect(() => {
    const originalOverflow = window.getComputedStyle(window.document.body).overflow
    window.document.body.style.overflow = 'hidden'
    return () => {
      window.document.body.style.overflow = originalOverflow
    }
  }, [])

  // Define a escala inicial confortável: ~100% no desktop, ajustada ao viewport no mobile
  const calculateFitScale = useCallback((doc: PdfDoc, mode: 'default' | 'fit-width' = 'default') => {
    doc
      .getPage(1)
      .then((firstPage) => {
        const unscaledViewport = firstPage.getViewport({ scale: 1.0 })
        const screenW = window.innerWidth
        if (mode === 'fit-width') {
          // Preenche a largura disponível mantendo margem para enquadramento
          const available = screenW <= 640 ? screenW - 24 : Math.min(screenW - 96, 1200)
          const fit = +(available / unscaledViewport.width).toFixed(2)
          setScale(Math.max(0.4, Math.min(fit, 2.2)))
        } else {
          // Escala padrão: no desktop abre com enquadramento equilibrado (~100% a 110%)
          if (screenW <= 480) {
            const fit = +((screenW - 28) / unscaledViewport.width).toFixed(2)
            setScale(Math.max(0.4, Math.min(fit, 0.95)))
          } else if (screenW <= 768) {
            const fit = +((screenW - 48) / unscaledViewport.width).toFixed(2)
            setScale(Math.max(0.5, Math.min(fit, 1.05)))
          } else if (screenW <= 1280) {
            setScale(1.0)
          } else {
            setScale(1.1)
          }
        }
      })
      .catch(() => {
        setScale(1.0)
      })
  }, [])

  const showSecurityNotice = useCallback((text: string) => {
    setSecurityNotice(text)
    setTimeout(() => setSecurityNotice(''), 3500)
  }, [])

  // Alterna tela cheia nativa do navegador
  const toggleNativeFullscreen = async () => {
    try {
      if (!window.document.fullscreenElement) {
        await window.document.documentElement.requestFullscreen()
        setIsFullscreen(true)
      } else {
        await window.document.exitFullscreen()
        setIsFullscreen(false)
      }
    } catch {
      // Ignora erro de permissão da Fullscreen API
    }
  }

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(Boolean(window.document.fullscreenElement))
    }
    window.document.addEventListener('fullscreenchange', handleFsChange)
    return () => window.document.removeEventListener('fullscreenchange', handleFsChange)
  }, [])

  const handleClose = useCallback(async () => {
    if (window.document.fullscreenElement) {
      try {
        await window.document.exitFullscreen()
      } catch {
        // ignora
      }
    }
    onClose()
  }, [onClose])

  // Carrega o arquivo PDF via fetch seguro
  useEffect(() => {
    let isCancelled = false
    setLoading(true)
    setLoadError('')

    async function loadPdf() {
      try {
        const response = await fetch(viewerUrl, {
          credentials: 'include',
          headers: {
            'X-Requested-With': 'QualiTechClient',
          },
        })

        if (!response.ok) {
          const errData = await response.json().catch(() => null)
          throw new Error(errData?.error || 'Não foi possível carregar o arquivo do documento.')
        }

        const buffer = await response.arrayBuffer()
        if (isCancelled) return

        const loadingTask = pdfjsLib.getDocument({
          data: buffer,
        })

        const doc = await loadingTask.promise
        if (!isCancelled) {
          setPdfDoc(doc)
          setLoading(false)
          calculateFitScale(doc)
        }
      } catch (err) {
        if (!isCancelled) {
          setLoadError(err instanceof Error ? err.message : 'Falha ao processar arquivo PDF.')
          setLoading(false)
        }
      }
    }

    void loadPdf()

    return () => {
      isCancelled = true
    }
  }, [viewerUrl, calculateFitScale])

  const handleZoomIn = () => setScale((s) => Math.min(2.8, +(s + 0.15).toFixed(2)))
  const handleZoomOut = () => setScale((s) => Math.max(0.35, +(s - 0.15).toFixed(2)))
  const handleResetZoom = useCallback(() => {
    setScale(1.0)
  }, [])
  const handleFitWidth = useCallback(() => {
    if (pdfDoc) {
      calculateFitScale(pdfDoc, 'fit-width')
    }
  }, [pdfDoc, calculateFitScale])

  // Bloqueio rigoroso de atalhos e suporte a navegação por teclado
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'p' || e.key === 'c' || e.key === 'S' || e.key === 'P' || e.key === 'C')) {
        e.preventDefault()
        showSecurityNotice('Ação bloqueada. O documento está protegido contra cópia, download e impressão.')
      }
      if (e.key === 'Escape') {
        void handleClose()
      }
      if (e.key === '+' || e.key === '=') {
        handleZoomIn()
      }
      if (e.key === '-') {
        handleZoomOut()
      }
      if (e.key === '0') {
        handleResetZoom()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [showSecurityNotice, handleClose, handleResetZoom])

  const handleDownload = () => {
    if (!canDownload) return
    window.open(`${viewerUrl}&download=true`, '_blank')
  }

  return (
    <div
      className="qd-fullscreen-viewer"
      role="region"
      aria-label={`Visualizador do documento ${document.title}`}
      onContextMenu={(e) => {
        e.preventDefault()
        showSecurityNotice('🔒 Download e cópia desabilitados. Este documento é de consulta exclusiva em tela.')
      }}
    >
      {/* 1. TOPO: BARRA DE FERRAMENTAS FIXA */}
      <header className="qd-fullscreen-header">
        <div className="qd-fs-left-section">
          <button
            type="button"
            className="qd-fs-back-btn"
            onClick={() => void handleClose()}
            title="Voltar ao repositório de documentos (Esc)"
          >
            <ArrowLeft size={18} />
            <span className="qd-fs-btn-label">Voltar</span>
          </button>

          <div className="qd-fs-divider" />

          <div className="qd-fs-doc-meta">
            <span className="qd-fs-badge-type">{document.document_type}</span>
            <span className="qd-fs-badge-rev">Rev. {document.current_revision}</span>
            {document.code && <span className="qd-fs-doc-code">{document.code}</span>}
            <span className="qd-fs-doc-title" title={document.title}>
              {document.title}
            </span>
          </div>
        </div>

        <div className="qd-fs-right-section">
          {/* Controles de Zoom */}
          <div className="qd-fs-zoom-group">
            <button
              type="button"
              className="qd-fs-tool-btn"
              onClick={handleZoomOut}
              disabled={scale <= 0.35}
              title="Reduzir zoom (-)"
              aria-label="Reduzir zoom"
            >
              <ZoomOut size={15} />
            </button>
            <button
              type="button"
              className="qd-fs-zoom-display"
              onClick={handleResetZoom}
              title="Clique para redefinir para 100% (0)"
            >
              <span>{Math.round(scale * 100)}%</span>
            </button>
            <button
              type="button"
              className="qd-fs-tool-btn"
              onClick={handleZoomIn}
              disabled={scale >= 2.8}
              title="Aumentar zoom (+)"
              aria-label="Aumentar zoom"
            >
              <ZoomIn size={15} />
            </button>
          </div>

          <button
            type="button"
            className="qd-fs-fit-btn"
            onClick={handleFitWidth}
            title="Ajustar documento à largura da tela"
          >
            Ajustar
          </button>

          {/* Alternar tela cheia nativa do navegador */}
          <button
            type="button"
            className="qd-fs-tool-btn"
            style={{
              background: 'rgba(255, 255, 255, 0.08)',
              border: '1px solid rgba(255, 255, 255, 0.12)',
              borderRadius: '6px',
            }}
            onClick={() => void toggleNativeFullscreen()}
            title={isFullscreen ? 'Sair da tela cheia do navegador' : 'Modo tela cheia total'}
            aria-label="Alternar tela cheia"
          >
            {isFullscreen ? <Minimize size={15} /> : <Maximize size={15} />}
          </button>

          {/* Permissão de Download ou Badge de Leitura Segura */}
          {canDownload ? (
            <button
              type="button"
              className="qd-fs-download-btn"
              onClick={handleDownload}
              title="Baixar arquivo PDF original (Acesso de Gestor)"
            >
              <Download size={13} />
              <span className="qd-fs-btn-label">Baixar Original</span>
            </button>
          ) : (
            <div
              className="qd-fs-secure-pill"
              title="Documento protegido pelo SGQ. Download, cópia e impressão desabilitados."
            >
              <Lock size={12} />
              <span>Leitura Segura</span>
            </div>
          )}

          {/* Botão de Fechar proeminente */}
          <button
            type="button"
            className="qd-fs-close-btn"
            onClick={() => void handleClose()}
            title="Fechar visualizador (Esc)"
            aria-label="Fechar visualizador"
          >
            <X size={17} />
            <span className="qd-fs-btn-label">Fechar</span>
          </button>
        </div>
      </header>

      {/* 2. CORPO DO VISUALIZADOR EM TELA INTEIRA */}
      <div
        className="qd-fullscreen-body"
        onContextMenu={(e) => {
          e.preventDefault()
          showSecurityNotice('🔒 Download e cópia desabilitados. Este documento é de consulta exclusiva em tela.')
        }}
        onCopy={(e) => e.preventDefault()}
        onDragStart={(e) => e.preventDefault()}
      >
        {loading ? (
          <div className="qd-empty-state" style={{ color: '#f8fafc', padding: '80px 20px' }}>
            <RefreshCw size={32} className="spin" color="#38bdf8" />
            <p style={{ marginTop: 14, fontSize: 15, fontWeight: 500 }}>Carregando visualização em tela inteira...</p>
          </div>
        ) : loadError ? (
          <div className="qd-empty-state" style={{ color: '#f8fafc', padding: '80px 20px' }}>
            <AlertCircle size={32} color="#f87171" />
            <p style={{ marginTop: 14, fontSize: 15, color: '#fca5a5' }}>{loadError}</p>
            <button
              type="button"
              className="qd-btn-secondary"
              style={{ marginTop: 18 }}
              onClick={() => void handleClose()}
            >
              Voltar aos Documentos
            </button>
          </div>
        ) : pdfDoc ? (
          <div className="qd-pages-container">
            {Array.from({ length: pdfDoc.numPages }, (_, i) => i + 1).map((pageNum) => (
              <PdfPage
                key={pageNum}
                pdfDoc={pdfDoc}
                pageNumber={pageNum}
                scale={scale}
                user={user}
                timestamp={timestamp}
              />
            ))}
          </div>
        ) : null}

        {/* Notificação flutuante de segurança */}
        {securityNotice && (
          <div className="qd-viewer-security-toast">
            <Lock size={14} color="#f87171" />
            <span>{securityNotice}</span>
          </div>
        )}
      </div>
    </div>
  )
}

/* =========================================================================
   SUBCOMPONENTE: MODAL DE CADASTRO DE NOVO DOCUMENTO (COM PDF ATÉ 15MB)
   ========================================================================= */
function CreateDocumentModal({
  types,
  costCenters,
  onClose,
  onSuccess,
}: {
  types: QualityDocumentType[]
  costCenters: CostCenter[]
  onClose: () => void
  onSuccess: () => void
}) {
  const [title, setTitle] = useState('')
  const [code, setCode] = useState('')
  const [documentType, setDocumentType] = useState(types[0]?.code || 'POP')
  const [revision, setRevision] = useState('00')
  const [revisionDate, setRevisionDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [nextReviewDate, setNextReviewDate] = useState(() => {
    const d = new Date()
    d.setFullYear(d.getFullYear() + 1)
    return d.toISOString().slice(0, 10)
  })
  const [selectedCostCenterIds, setSelectedCostCenterIds] = useState<number[]>([])
  const [file, setFile] = useState<File | null>(null)
  const [changeSummary, setChangeSummary] = useState('Cadastro inicial do documento.')

  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)

  const handleToggleCostCenter = (id: number) => {
    setSelectedCostCenterIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    )
  }

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0]
    if (!selected) return

    if (!selected.name.toLowerCase().endsWith('.pdf')) {
      setError('Apenas arquivos no formato PDF são permitidos.')
      return
    }

    if (selected.size > 15 * 1024 * 1024) {
      setError('O arquivo excede o limite máximo permitido de 15MB.')
      return
    }

    setError('')
    setFile(selected)
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!file) {
      setError('Selecione um arquivo PDF de até 15MB.')
      return
    }

    if (selectedCostCenterIds.length === 0) {
      setError('Selecione ao menos um centro de custo com acesso ao documento.')
      return
    }

    setSubmitting(true)
    setError('')

    try {
      const formData = new FormData()
      formData.append('title', title)
      formData.append('code', code)
      formData.append('documentType', documentType)
      formData.append('revision', revision)
      formData.append('revisionDate', revisionDate)
      formData.append('nextReviewDate', nextReviewDate)
      formData.append('changeSummary', changeSummary)
      formData.append('costCenterIds', JSON.stringify(selectedCostCenterIds))
      formData.append('pdf', file)

      await apiRequest('/api/quality-documents', {
        method: 'POST',
        body: formData,
      })

      onSuccess()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao cadastrar documento.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="qd-modal-overlay" role="dialog" aria-modal="true">
      <div className="qd-modal">
        <div className="qd-modal-header">
          <h2 className="qd-modal-title">Cadastrar Documento da Qualidade</h2>
          <button type="button" className="qd-viewer-close-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="qd-modal-body">
          {error && (
            <div className="despojado-alert api-alert">
              <AlertCircle size={15} />
              <span>{error}</span>
            </div>
          )}

          <div className="qd-form-row">
            <div className="qd-form-group">
              <label>Tipo do Documento *</label>
              <select
                value={documentType}
                onChange={(e) => setDocumentType(e.target.value)}
                required
              >
                {types.map((t) => (
                  <option key={t.code} value={t.code}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="qd-form-group">
              <label>Código Identificador (opcional)</label>
              <input
                type="text"
                placeholder="Ex: POP-SUP-001"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </div>
          </div>

          <div className="qd-form-group">
            <label>Nome do Documento *</label>
            <input
              type="text"
              placeholder="Ex: Procedimento de Qualificação de Fornecedores de Concreto"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </div>

          <div className="qd-form-row">
            <div className="qd-form-group">
              <label>Revisão Inicial *</label>
              <input
                type="text"
                placeholder="00"
                value={revision}
                onChange={(e) => setRevision(e.target.value)}
                required
              />
            </div>

            <div className="qd-form-group">
              <label>Data da Revisão *</label>
              <input
                type="date"
                value={revisionDate}
                onChange={(e) => setRevisionDate(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="qd-form-group">
            <label>Data da Próxima Análise Crítica *</label>
            <input
              type="date"
              value={nextReviewDate}
              onChange={(e) => setNextReviewDate(e.target.value)}
              required
            />
          </div>

          <div className="qd-form-group">
            <label>Observações / Resumo da Versão Inicial</label>
            <input
              type="text"
              placeholder="Ex: Homologação inicial do procedimento"
              value={changeSummary}
              onChange={(e) => setChangeSummary(e.target.value)}
            />
          </div>

          {/* Centros de Custo com Acesso */}
          <div className="qd-form-group">
            <label>Perfis / Centros de Custo com Acesso *</label>
            <div className="qd-cc-selector">
              {costCenters.map((cc) => (
                <label key={cc.id} className="qd-cc-item">
                  <input
                    type="checkbox"
                    checked={selectedCostCenterIds.includes(cc.id)}
                    onChange={() => handleToggleCostCenter(cc.id)}
                  />
                  <span>{cc.name}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Upload de Arquivo PDF (até 15MB) */}
          <div className="qd-form-group">
            <label>Arquivo PDF Controlado (até 15MB) *</label>
            <div
              className={`qd-dropzone ${file ? 'has-file' : ''}`}
              onClick={() => fileInputRef.current?.click()}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf"
                onChange={handleFileChange}
              />
              <UploadCloud size={30} color={file ? '#16a34a' : '#0284c7'} />
              {file ? (
                <>
                  <span className="qd-dropzone-text">{file.name}</span>
                  <span className="qd-dropzone-hint">
                    {(file.size / (1024 * 1024)).toFixed(2)} MB · Clique para substituir
                  </span>
                </>
              ) : (
                <>
                  <span className="qd-dropzone-text">Clique para selecionar o PDF ou arraste aqui</span>
                  <span className="qd-dropzone-hint">Formato .PDF exclusivo · Limite máximo: 15MB</span>
                </>
              )}
            </div>
          </div>

          <div className="qd-modal-footer">
            <button type="button" className="qd-btn-cancel" onClick={onClose} disabled={submitting}>
              Cancelar
            </button>
            <button type="submit" className="qd-btn-primary" disabled={submitting}>
              {submitting ? 'Cadastrando...' : 'Salvar Documento'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

/* =========================================================================
   SUBCOMPONENTE: MODAL DE EDIÇÃO DE METADADOS
   ========================================================================= */
function EditDocumentModal({
  document,
  types,
  costCenters,
  onClose,
  onSuccess,
}: {
  document: QualityDocument
  types: QualityDocumentType[]
  costCenters: CostCenter[]
  onClose: () => void
  onSuccess: () => void
}) {
  const [title, setTitle] = useState(document.title)
  const [code, setCode] = useState(document.code || '')
  const [documentType, setDocumentType] = useState(document.document_type)
  const [status, setStatus] = useState<'active' | 'inactive'>(
    document.status === 'inactive' ? 'inactive' : 'active'
  )
  const [nextReviewDate, setNextReviewDate] = useState(() =>
    document.next_review_date ? document.next_review_date.slice(0, 10) : '',
  )
  const [selectedCostCenterIds, setSelectedCostCenterIds] = useState<number[]>(
    document.cost_centers?.map((cc) => cc.id) || [],
  )

  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const handleToggleCostCenter = (id: number) => {
    setSelectedCostCenterIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    )
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (selectedCostCenterIds.length === 0) {
      setError('Selecione ao menos um centro de custo com acesso.')
      return
    }

    setSubmitting(true)
    setError('')

    try {
      await apiRequest(`/api/quality-documents/${document.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          title,
          code,
          documentType,
          status,
          nextReviewDate,
          costCenterIds: selectedCostCenterIds,
        }),
      })

      onSuccess()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao editar documento.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="qd-modal-overlay" role="dialog" aria-modal="true">
      <div className="qd-modal">
        <div className="qd-modal-header">
          <h2 className="qd-modal-title">Editar Documento da Qualidade</h2>
          <button type="button" className="qd-viewer-close-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="qd-modal-body">
          {error && (
            <div className="despojado-alert api-alert">
              <AlertCircle size={15} />
              <span>{error}</span>
            </div>
          )}

          <div className="qd-form-row">
            <div className="qd-form-group">
              <label>Tipo do Documento *</label>
              <select
                value={documentType}
                onChange={(e) => setDocumentType(e.target.value)}
                required
              >
                {types.map((t) => (
                  <option key={t.code} value={t.code}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="qd-form-group">
              <label>Código Identificador</label>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </div>
          </div>

          <div className="qd-form-group">
            <label>Nome do Documento *</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
          </div>

          <div className="qd-form-group">
            <label>Data da Próxima Análise Crítica *</label>
            <input
              type="date"
              value={nextReviewDate}
              onChange={(e) => setNextReviewDate(e.target.value)}
              required
            />
          </div>

          <div className="qd-form-group">
            <label>Status do Documento *</label>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as 'active' | 'inactive')}
              required
            >
              <option value="active">Ativo (Visível para colaboradores autorizados)</option>
              <option value="inactive">Inativo (Oculto para colaboradores)</option>
            </select>
          </div>

          <div className="qd-form-group">
            <label>Perfis / Centros de Custo com Acesso *</label>
            <div className="qd-cc-selector">
              {costCenters.map((cc) => (
                <label key={cc.id} className="qd-cc-item">
                  <input
                    type="checkbox"
                    checked={selectedCostCenterIds.includes(cc.id)}
                    onChange={() => handleToggleCostCenter(cc.id)}
                  />
                  <span>{cc.name}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="qd-modal-footer">
            <button type="button" className="qd-btn-cancel" onClick={onClose} disabled={submitting}>
              Cancelar
            </button>
            <button type="submit" className="qd-btn-primary" disabled={submitting}>
              {submitting ? 'Salvando...' : 'Salvar Alterações'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

/* =========================================================================
   SUBCOMPONENTE: MODAL DE NOVA REVISÃO (CONTROLE DE VERSÃO)
   ========================================================================= */
function NewRevisionModal({
  document,
  onClose,
  onSuccess,
}: {
  document: QualityDocument
  onClose: () => void
  onSuccess: () => void
}) {
  const [revision, setRevision] = useState(() => {
    const currentNum = parseInt(document.current_revision, 10)
    return isNaN(currentNum) ? `${document.current_revision}.1` : String(currentNum + 1).padStart(2, '0')
  })
  const [revisionDate, setRevisionDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [nextReviewDate, setNextReviewDate] = useState(() => {
    const d = new Date()
    d.setFullYear(d.getFullYear() + 1)
    return d.toISOString().slice(0, 10)
  })
  const [changeSummary, setChangeSummary] = useState('')
  const [file, setFile] = useState<File | null>(null)

  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0]
    if (!selected) return

    if (!selected.name.toLowerCase().endsWith('.pdf')) {
      setError('Apenas arquivos no formato PDF são permitidos.')
      return
    }

    if (selected.size > 15 * 1024 * 1024) {
      setError('O arquivo excede o limite máximo permitido de 15MB.')
      return
    }

    setError('')
    setFile(selected)
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (!file) {
      setError('Faça o upload do novo arquivo PDF para esta revisão.')
      return
    }

    if (!changeSummary.trim()) {
      setError('Descreva o motivo ou as alterações desta nova revisão.')
      return
    }

    setSubmitting(true)
    setError('')

    try {
      const formData = new FormData()
      formData.append('revision', revision)
      formData.append('revisionDate', revisionDate)
      formData.append('nextReviewDate', nextReviewDate)
      formData.append('changeSummary', changeSummary)
      formData.append('pdf', file)

      await apiRequest(`/api/quality-documents/${document.id}/revisions`, {
        method: 'POST',
        body: formData,
      })

      onSuccess()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao publicar nova revisão.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="qd-modal-overlay" role="dialog" aria-modal="true">
      <div className="qd-modal">
        <div className="qd-modal-header">
          <h2 className="qd-modal-title">Publicar Nova Revisão · {document.title}</h2>
          <button type="button" className="qd-viewer-close-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="qd-modal-body">
          {error && (
            <div className="despojado-alert api-alert">
              <AlertCircle size={15} />
              <span>{error}</span>
            </div>
          )}

          <div className="qd-form-row">
            <div className="qd-form-group">
              <label>Revisão Anterior</label>
              <input type="text" value={`Rev. ${document.current_revision}`} disabled style={{ background: '#f1f5f9' }} />
            </div>

            <div className="qd-form-group">
              <label>Nova Revisão *</label>
              <input
                type="text"
                placeholder="Ex: 01"
                value={revision}
                onChange={(e) => setRevision(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="qd-form-row">
            <div className="qd-form-group">
              <label>Data desta Revisão *</label>
              <input
                type="date"
                value={revisionDate}
                onChange={(e) => setRevisionDate(e.target.value)}
                required
              />
            </div>

            <div className="qd-form-group">
              <label>Nova Data de Próxima Análise *</label>
              <input
                type="date"
                value={nextReviewDate}
                onChange={(e) => setNextReviewDate(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="qd-form-group">
            <label>Histórico / Motivo da Alteração *</label>
            <textarea
              rows={3}
              placeholder="Descreva detalhadamente o que foi alterado nesta nova versão do documento..."
              value={changeSummary}
              onChange={(e) => setChangeSummary(e.target.value)}
              required
            />
          </div>

          {/* Upload do Novo PDF */}
          <div className="qd-form-group">
            <label>Novo Arquivo PDF Controlado (até 15MB) *</label>
            <div
              className={`qd-dropzone ${file ? 'has-file' : ''}`}
              onClick={() => fileInputRef.current?.click()}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf"
                onChange={handleFileChange}
              />
              <UploadCloud size={30} color={file ? '#16a34a' : '#0284c7'} />
              {file ? (
                <>
                  <span className="qd-dropzone-text">{file.name}</span>
                  <span className="qd-dropzone-hint">
                    {(file.size / (1024 * 1024)).toFixed(2)} MB · Clique para substituir
                  </span>
                </>
              ) : (
                <>
                  <span className="qd-dropzone-text">Clique para selecionar o novo PDF</span>
                  <span className="qd-dropzone-hint">O arquivo anterior será mantido no histórico de versões</span>
                </>
              )}
            </div>
          </div>

          <div className="qd-modal-footer">
            <button type="button" className="qd-btn-cancel" onClick={onClose} disabled={submitting}>
              Cancelar
            </button>
            <button type="submit" className="qd-btn-primary" disabled={submitting}>
              {submitting ? 'Publicando...' : 'Publicar Revisão'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

/* =========================================================================
   SUBCOMPONENTE: MODAL DE HISTÓRICO DE VERSÕES (CONTROLE DE VERSÃO)
   ========================================================================= */
function VersionHistoryModal({
  document,
  versions,
  loading,
  onClose,
  onViewVersion,
}: {
  document: QualityDocument
  versions: QualityDocumentVersion[]
  loading: boolean
  onClose: () => void
  onViewVersion: (versionId: number) => void
}) {
  return (
    <div className="qd-modal-overlay" role="dialog" aria-modal="true">
      <div className="qd-modal">
        <div className="qd-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <History size={18} color="#0284c7" />
            <h2 className="qd-modal-title">Histórico de Revisões · {document.title}</h2>
          </div>
          <button type="button" className="qd-viewer-close-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        <div className="qd-modal-body">
          {loading ? (
            <div className="qd-empty-state">
              <RefreshCw size={20} className="spin" />
              <p>Buscando versões anteriores...</p>
            </div>
          ) : versions.length === 0 ? (
            <div className="qd-empty-state">
              <p>Nenhuma versão registrada.</p>
            </div>
          ) : (
            <div className="qd-timeline">
              {versions.map((ver) => (
                <div key={ver.id} className="qd-timeline-item">
                  <div className="qd-timeline-dot" />
                  <div className="qd-timeline-header">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span className="qd-timeline-rev">Rev. {ver.revision}</span>
                      {ver.is_current && <span className="qd-timeline-badge-curr">Versão Atual</span>}
                    </div>

                    <button
                      type="button"
                      className="qd-action-btn view-btn"
                      onClick={() => onViewVersion(ver.id)}
                      title="Ler esta versão do PDF em tela"
                    >
                      <Eye size={13} />
                      <span>Ler Versão</span>
                    </button>
                  </div>

                  <p className="qd-timeline-summary">{ver.change_summary || 'Sem descrição.'}</p>

                  <div className="qd-timeline-meta">
                    <span>
                      <strong>Data da Homologação:</strong> {new Date(ver.revision_date).toLocaleDateString('pt-BR')}
                    </span>
                    <span>
                      <strong>Autor:</strong> {ver.created_by_name || 'Sistema'}
                    </span>
                    <span>
                      <strong>Arquivo:</strong> {ver.file_name} ({(ver.file_size_bytes / (1024 * 1024)).toFixed(2)} MB)
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="qd-modal-footer">
          <button type="button" className="qd-btn-cancel" onClick={onClose}>
            Fechar
          </button>
        </div>
      </div>
    </div>
  )
}

function ManageTypesAndCostCentersModal({
  onClose,
  onRefresh,
  showNotice,
}: {
  onClose: () => void
  onRefresh: () => void
  showNotice: (text: string) => void
}) {
  const [activeTab, setActiveTab] = useState<'types' | 'costCenters'>('types')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // Tipos
  const [types, setTypes] = useState<QualityDocumentType[]>([])
  const [isTypeFormOpen, setIsTypeFormOpen] = useState(false)
  const [editingTypeId, setEditingTypeId] = useState<number | null>(null)
  const [typeCode, setTypeCode] = useState('')
  const [typeName, setTypeName] = useState('')
  const [typeDesc, setTypeDesc] = useState('')
  const [typeActive, setTypeActive] = useState(true)
  const [savingType, setSavingType] = useState(false)

  // Centros de custo / Setores / Obras
  const [costCenters, setCostCenters] = useState<CostCenter[]>([])
  const [isCostCenterFormOpen, setIsCostCenterFormOpen] = useState(false)
  const [editingCostCenterId, setEditingCostCenterId] = useState<number | null>(null)
  const [costCenterCode, setCostCenterCode] = useState('')
  const [costCenterName, setCostCenterName] = useState('')
  const [costCenterDesc, setCostCenterDesc] = useState('')
  const [costCenterActive, setCostCenterActive] = useState(true)
  const [savingCostCenter, setSavingCostCenter] = useState(false)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [tData, cData] = await Promise.all([
        apiRequest<{ types: QualityDocumentType[] }>('/api/quality-documents/types'),
        apiRequest<{ costCenters: CostCenter[] }>('/api/quality-documents/cost-centers'),
      ])
      setTypes(tData.types)
      setCostCenters(cData.costCenters)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Falha ao carregar tipos e setores.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadData()
  }, [loadData])

  // Reset form de Tipos
  const resetTypeForm = () => {
    setEditingTypeId(null)
    setTypeCode('')
    setTypeName('')
    setTypeDesc('')
    setTypeActive(true)
    setIsTypeFormOpen(false)
  }

  const handleStartEditType = (t: QualityDocumentType) => {
    setEditingTypeId(t.id ?? null)
    setTypeCode(t.code)
    setTypeName(t.name)
    setTypeDesc(t.description || '')
    setTypeActive(t.active ?? true)
    setIsTypeFormOpen(true)
  }

  const handleSaveType = async (e: FormEvent) => {
    e.preventDefault()
    if (!typeCode.trim() || !typeName.trim()) {
      setError('Código e nome do tipo de documento são obrigatórios.')
      return
    }

    setSavingType(true)
    setError('')
    try {
      if (editingTypeId) {
        await apiRequest(`/api/quality-documents/types/${editingTypeId}`, {
          method: 'PUT',
          body: JSON.stringify({
            code: typeCode.trim().toUpperCase(),
            name: typeName.trim(),
            description: typeDesc.trim(),
            active: typeActive,
          }),
        })
        showNotice(`Tipo "${typeName.trim()}" atualizado com sucesso!`)
      } else {
        await apiRequest('/api/quality-documents/types', {
          method: 'POST',
          body: JSON.stringify({
            code: typeCode.trim().toUpperCase(),
            name: typeName.trim(),
            description: typeDesc.trim(),
            active: typeActive,
          }),
        })
        showNotice(`Tipo "${typeName.trim()}" cadastrado com sucesso!`)
      }
      resetTypeForm()
      await loadData()
      onRefresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar tipo de documento.')
    } finally {
      setSavingType(false)
    }
  }

  // Reset form de Obras / Setores
  const resetCostCenterForm = () => {
    setEditingCostCenterId(null)
    setCostCenterCode('')
    setCostCenterName('')
    setCostCenterDesc('')
    setCostCenterActive(true)
    setIsCostCenterFormOpen(false)
  }

  const handleStartEditCostCenter = (cc: CostCenter) => {
    setEditingCostCenterId(cc.id)
    setCostCenterCode(cc.code)
    setCostCenterName(cc.name)
    setCostCenterDesc(cc.description || '')
    setCostCenterActive(cc.active ?? true)
    setIsCostCenterFormOpen(true)
  }

  const handleSaveCostCenter = async (e: FormEvent) => {
    e.preventDefault()
    if (!costCenterCode.trim() || !costCenterName.trim()) {
      setError('Código e nome da obra / setor são obrigatórios.')
      return
    }

    setSavingCostCenter(true)
    setError('')
    try {
      if (editingCostCenterId) {
        await apiRequest(`/api/quality-documents/cost-centers/${editingCostCenterId}`, {
          method: 'PUT',
          body: JSON.stringify({
            code: costCenterCode.trim().toUpperCase(),
            name: costCenterName.trim(),
            description: costCenterDesc.trim(),
            active: costCenterActive,
          }),
        })
        showNotice(`Obra/Setor "${costCenterName.trim()}" atualizado com sucesso!`)
      } else {
        await apiRequest('/api/quality-documents/cost-centers', {
          method: 'POST',
          body: JSON.stringify({
            code: costCenterCode.trim().toUpperCase(),
            name: costCenterName.trim(),
            description: costCenterDesc.trim(),
            active: costCenterActive,
          }),
        })
        showNotice(`Obra/Setor "${costCenterName.trim()}" cadastrado com sucesso!`)
      }
      resetCostCenterForm()
      await loadData()
      onRefresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao salvar obra / setor.')
    } finally {
      setSavingCostCenter(false)
    }
  }

  return (
    <div className="qd-modal-overlay" role="dialog" aria-modal="true">
      <div className="qd-modal qd-modal-wide">
        <div className="qd-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Settings2 size={18} color="#0284c7" />
            <h2 className="qd-modal-title">Gestão de Tipos e Centros de Custo (Obras & Setores)</h2>
          </div>
          <button type="button" className="qd-viewer-close-btn" onClick={onClose}>
            <X size={18} />
          </button>
        </div>

        {/* Abas */}
        <div className="qd-manage-tabs">
          <button
            type="button"
            className={`qd-manage-tab ${activeTab === 'types' ? 'is-active' : ''}`}
            onClick={() => {
              setActiveTab('types')
              setError('')
            }}
          >
            <Tag size={15} />
            <span>Tipos de Documento</span>
            <span className="qd-tab-badge">{types.length}</span>
          </button>
          <button
            type="button"
            className={`qd-manage-tab ${activeTab === 'costCenters' ? 'is-active' : ''}`}
            onClick={() => {
              setActiveTab('costCenters')
              setError('')
            }}
          >
            <Building2 size={15} />
            <span>Obras & Setores (Centros de Custo)</span>
            <span className="qd-tab-badge">{costCenters.length}</span>
          </button>
        </div>

        <div className="qd-modal-body" style={{ maxHeight: '72vh', overflowY: 'auto' }}>
          {error && (
            <div className="despojado-alert api-alert" style={{ marginBottom: 14 }}>
              <AlertCircle size={16} />
              <span>{error}</span>
            </div>
          )}

          {/* TAB 1: TIPOS DE DOCUMENTO */}
          {activeTab === 'types' && (
            <div>
              <div className="qd-manage-topbar">
                <div>
                  <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: 'var(--ink)' }}>
                    Tipos de Documento do Repositório
                  </h3>
                  <p style={{ margin: '2px 0 0 0', fontSize: 12, color: 'var(--muted)' }}>
                    Exemplos: Procedimento Operacional (PO), Instrução de Trabalho (IT), Formulário (FORM).
                  </p>
                </div>
                {!isTypeFormOpen && (
                  <button
                    type="button"
                    className="qd-btn-primary"
                    style={{ fontSize: 13, padding: '7px 12px' }}
                    onClick={() => {
                      resetTypeForm()
                      setIsTypeFormOpen(true)
                    }}
                  >
                    <Plus size={14} />
                    <span>Novo Tipo</span>
                  </button>
                )}
              </div>

              {/* Formulário de Criação/Edição */}
              {isTypeFormOpen && (
                <form className="qd-manage-form-box" onSubmit={handleSaveType}>
                  <div className="qd-manage-form-header">
                    <h4 className="qd-manage-form-title">
                      {editingTypeId ? 'Editar Tipo de Documento' : 'Cadastrar Novo Tipo de Documento'}
                    </h4>
                    <button
                      type="button"
                      className="qd-viewer-close-btn"
                      style={{ color: '#0369a1' }}
                      onClick={resetTypeForm}
                    >
                      <X size={15} />
                    </button>
                  </div>

                  <div className="qd-form-row">
                    <div className="qd-form-group" style={{ flex: '0 0 160px' }}>
                      <label className="qd-form-label">
                        Código <span style={{ color: '#ef4444' }}>*</span>
                      </label>
                      <input
                        type="text"
                        className="qd-input"
                        placeholder="Ex: IT, PE, FORM"
                        value={typeCode}
                        onChange={(e) => setTypeCode(e.target.value.toUpperCase())}
                        required
                        maxLength={30}
                      />
                    </div>
                    <div className="qd-form-group" style={{ flex: 1 }}>
                      <label className="qd-form-label">
                        Nome do Tipo <span style={{ color: '#ef4444' }}>*</span>
                      </label>
                      <input
                        type="text"
                        className="qd-input"
                        placeholder="Ex: Instrução de Trabalho"
                        value={typeName}
                        onChange={(e) => setTypeName(e.target.value)}
                        required
                        maxLength={120}
                      />
                    </div>
                  </div>

                  <div className="qd-form-group">
                    <label className="qd-form-label">Descrição / Observações</label>
                    <textarea
                      className="qd-textarea"
                      placeholder="Descreva a finalidade deste tipo no SGQ..."
                      value={typeDesc}
                      onChange={(e) => setTypeDesc(e.target.value)}
                      rows={2}
                    />
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13, cursor: 'pointer', fontWeight: 600 }}>
                      <input
                        type="checkbox"
                        checked={typeActive}
                        onChange={(e) => setTypeActive(e.target.checked)}
                      />
                      <span>Tipo Ativo no SGQ</span>
                    </label>

                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        className="qd-btn-cancel"
                        onClick={resetTypeForm}
                        disabled={savingType}
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        className="qd-btn-primary"
                        disabled={savingType}
                      >
                        {savingType ? (
                          <>
                            <RefreshCw size={14} className="spin" />
                            <span>Salvando...</span>
                          </>
                        ) : (
                          <>
                            <Check size={14} />
                            <span>{editingTypeId ? 'Atualizar Tipo' : 'Salvar Tipo'}</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {/* Listagem */}
              {loading ? (
                <div className="qd-empty-state">
                  <RefreshCw size={20} className="spin" />
                  <p>Carregando tipos de documentos...</p>
                </div>
              ) : types.length === 0 ? (
                <div className="qd-empty-state">
                  <p>Nenhum tipo de documento cadastrado.</p>
                </div>
              ) : (
                <table className="qd-table">
                  <thead>
                    <tr>
                      <th style={{ width: 110 }}>Código</th>
                      <th>Nome</th>
                      <th>Descrição</th>
                      <th style={{ width: 110, textAlign: 'center' }}>Documentos</th>
                      <th style={{ width: 100, textAlign: 'center' }}>Status</th>
                      <th style={{ width: 90, textAlign: 'right' }}>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {types.map((t) => (
                      <tr key={t.id || t.code}>
                        <td>
                          <span className="qd-doc-code">{t.code}</span>
                        </td>
                        <td>
                          <strong>{t.name}</strong>
                        </td>
                        <td style={{ color: 'var(--muted)', fontSize: 12 }}>
                          {t.description || '-'}
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <span className="qd-tab-badge">{t.document_count ?? 0}</span>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <span className={`qd-status-badge ${t.active !== false ? 'active' : 'inactive'}`}>
                            {t.active !== false ? 'Ativo' : 'Inativo'}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <button
                            type="button"
                            className="qd-action-btn edit-btn"
                            onClick={() => handleStartEditType(t)}
                            title="Editar tipo"
                          >
                            <Pencil size={13} />
                            <span>Editar</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {/* TAB 2: CENTROS DE CUSTO / OBRAS & SETORES */}
          {activeTab === 'costCenters' && (
            <div>
              <div className="qd-manage-topbar">
                <div>
                  <h3 style={{ margin: 0, fontSize: 14, fontWeight: 700, color: 'var(--ink)' }}>
                    Obras e Setores (Centros de Custo)
                  </h3>
                  <p style={{ margin: '2px 0 0 0', fontSize: 12, color: 'var(--muted)' }}>
                    Documentos e acessos são segmentados por esses centros de custo corporativos.
                  </p>
                </div>
                {!isCostCenterFormOpen && (
                  <button
                    type="button"
                    className="qd-btn-primary"
                    style={{ fontSize: 13, padding: '7px 12px' }}
                    onClick={() => {
                      resetCostCenterForm()
                      setIsCostCenterFormOpen(true)
                    }}
                  >
                    <Plus size={14} />
                    <span>Nova Obra / Setor</span>
                  </button>
                )}
              </div>

              {/* Formulário de Criação/Edição */}
              {isCostCenterFormOpen && (
                <form className="qd-manage-form-box" onSubmit={handleSaveCostCenter}>
                  <div className="qd-manage-form-header">
                    <h4 className="qd-manage-form-title">
                      {editingCostCenterId ? 'Editar Obra / Setor' : 'Cadastrar Nova Obra / Setor'}
                    </h4>
                    <button
                      type="button"
                      className="qd-viewer-close-btn"
                      style={{ color: '#0369a1' }}
                      onClick={resetCostCenterForm}
                    >
                      <X size={15} />
                    </button>
                  </div>

                  <div className="qd-form-row">
                    <div className="qd-form-group" style={{ flex: 1 }}>
                      <label className="qd-form-label">
                        Nome da Obra ou Setor <span style={{ color: '#ef4444' }}>*</span>
                      </label>
                      <input
                        type="text"
                        className="qd-input"
                        placeholder="Ex: Obra Residencial Alpha, Suprimentos, Engenharia"
                        value={costCenterName}
                        onChange={(e) => setCostCenterName(e.target.value)}
                        required
                        maxLength={120}
                      />
                    </div>
                    <div className="qd-form-group" style={{ flex: '0 0 160px' }}>
                      <label className="qd-form-label">
                        Código / Sigla <span style={{ color: '#ef4444' }}>*</span>
                      </label>
                      <input
                        type="text"
                        className="qd-input"
                        placeholder="Ex: OBRA-01, SUP, SST"
                        value={costCenterCode}
                        onChange={(e) => setCostCenterCode(e.target.value.toUpperCase())}
                        required
                        maxLength={30}
                      />
                    </div>
                  </div>

                  <div className="qd-form-group">
                    <label className="qd-form-label">Descrição / Localização</label>
                    <textarea
                      className="qd-textarea"
                      placeholder="Informações adicionais do centro de custo..."
                      value={costCenterDesc}
                      onChange={(e) => setCostCenterDesc(e.target.value)}
                      rows={2}
                    />
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 }}>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13, cursor: 'pointer', fontWeight: 600 }}>
                      <input
                        type="checkbox"
                        checked={costCenterActive}
                        onChange={(e) => setCostCenterActive(e.target.checked)}
                      />
                      <span>Centro de Custo Ativo</span>
                    </label>

                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        className="qd-btn-cancel"
                        onClick={resetCostCenterForm}
                        disabled={savingCostCenter}
                      >
                        Cancelar
                      </button>
                      <button
                        type="submit"
                        className="qd-btn-primary"
                        disabled={savingCostCenter}
                      >
                        {savingCostCenter ? (
                          <>
                            <RefreshCw size={14} className="spin" />
                            <span>Salvando...</span>
                          </>
                        ) : (
                          <>
                            <Check size={14} />
                            <span>{editingCostCenterId ? 'Atualizar Obra / Setor' : 'Salvar Obra / Setor'}</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {/* Listagem */}
              {loading ? (
                <div className="qd-empty-state">
                  <RefreshCw size={20} className="spin" />
                  <p>Carregando obras e setores...</p>
                </div>
              ) : costCenters.length === 0 ? (
                <div className="qd-empty-state">
                  <p>Nenhuma obra ou setor cadastrado.</p>
                </div>
              ) : (
                <table className="qd-table">
                  <thead>
                    <tr>
                      <th style={{ width: 110 }}>Código</th>
                      <th>Nome da Obra / Setor</th>
                      <th>Descrição</th>
                      <th style={{ width: 110, textAlign: 'center' }}>Documentos</th>
                      <th style={{ width: 90, textAlign: 'center' }}>Usuários</th>
                      <th style={{ width: 100, textAlign: 'center' }}>Status</th>
                      <th style={{ width: 90, textAlign: 'right' }}>Ações</th>
                    </tr>
                  </thead>
                  <tbody>
                    {costCenters.map((cc) => (
                      <tr key={cc.id}>
                        <td>
                          <span className="qd-doc-code">{cc.code}</span>
                        </td>
                        <td>
                          <strong>{cc.name}</strong>
                        </td>
                        <td style={{ color: 'var(--muted)', fontSize: 12 }}>
                          {cc.description || '-'}
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <span className="qd-tab-badge">{cc.document_count ?? 0}</span>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <span className="qd-tab-badge">{cc.user_count ?? 0}</span>
                        </td>
                        <td style={{ textAlign: 'center' }}>
                          <span className={`qd-status-badge ${cc.active !== false ? 'active' : 'inactive'}`}>
                            {cc.active !== false ? 'Ativo' : 'Inativo'}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right' }}>
                          <button
                            type="button"
                            className="qd-action-btn edit-btn"
                            onClick={() => handleStartEditCostCenter(cc)}
                            title="Editar obra/setor"
                          >
                            <Pencil size={13} />
                            <span>Editar</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}
        </div>

        <div className="qd-modal-footer">
          <button type="button" className="qd-btn-cancel" onClick={onClose}>
            Concluir e Fechar
          </button>
        </div>
      </div>
    </div>
  )
}
