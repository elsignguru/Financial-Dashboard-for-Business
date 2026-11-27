// Modal for creating or editing a chart (PlotConfig).
// Manages a local SeriesForm list that is converted to PlotSeries[] on submit.
import { useState } from 'react'
import Modal from '../ui/Modal'
import MetricSelector from '../metrics/MetricSelector'
import MonthPicker from '../ui/MonthPicker'
import { useDataStore } from '../../store/useDataStore'
import { useMetricStore } from '../../store/useMetricStore'
import { useLayoutStore } from '../../store/useLayoutStore'
import type { ChartType, MetricRef, PlotSeries } from '../../types'

// ─── SeriesForm ─────────────────────────────────────────────────────────────────
// Local form state for one data series — richer than PlotSeries so the UI can
// hold intermediate values (e.g. partially selected companies in combined mode)
// before they're validated and converted to a MetricRef on submit.
interface SeriesForm {
  tempId: string
  label: string
  mode: 'raw' | 'combined' | 'derived'
  companyId: string
  metricName: string
  combinedCompanyIds: string[]
  combinedMetricName: string
  combinedCompanyMetricName: string
  derivedMetricId: string
}

function newSeries(defaultCompanyId: string): SeriesForm {
  return {
    // Random suffix matters: Date.now() alone has only millisecond
    // resolution, so clicking "+ Agregar serie" a few times quickly (e.g.
    // setting up one series per company for several companies) can produce
    // duplicate tempIds. Since series cards are keyed by tempId and
    // updateSeries()/delete match on it, a collision makes two different
    // series silently mirror or delete each other.
    tempId: `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    label: '',
    mode: 'raw',
    companyId: defaultCompanyId,
    metricName: '',
    combinedCompanyIds: [],
    combinedMetricName: '',
    combinedCompanyMetricName: '',
    derivedMetricId: '',
  }
}

interface Props {
  open: boolean
  onClose: () => void
  editingPlotId?: string  // When provided, the modal loads and updates an existing plot.
}

export default function AddPlotModal({ open, onClose, editingPlotId }: Props) {
  const companies = useDataStore(s => s.companies)
  // Disconnected companies (e.g. a Sandbox test one, or a real one you've
  // paused) are kept in `companies` so existing charts referencing them
  // keep resolving — but they shouldn't be offered as a choice when
  // building a NEW or additional series, so every picker below uses this
  // filtered list instead of the raw one.
  const activeCompanies = companies.filter(c => c.qboStatus !== 'disconnected')
  const allDates = useDataStore(s => s.allDates)
  const derivedMetrics = useMetricStore(s => s.derivedMetrics)
  const addPlot = useLayoutStore(s => s.addPlot)
  const updatePlot = useLayoutStore(s => s.updatePlot)
  const plots = useLayoutStore(s => s.plots)

  const editing = editingPlotId ? plots.find(p => p.id === editingPlotId) : undefined

  // ─── Form defaults ────────────────────────────────────────────────────────────
  const dates = allDates()
  const defaultStart = dates.length >= 13 ? dates[dates.length - 13] : dates[0] ?? ''
  const defaultEnd = dates[dates.length - 1] ?? ''

  const [title, setTitle] = useState(editing?.title ?? '')
  const [chartType, setChartType] = useState<ChartType>(editing?.chartType ?? 'line')
  const [periodStart, setPeriodStart] = useState(editing?.periodStart ?? defaultStart)
  const [periodEnd, setPeriodEnd] = useState(editing?.periodEnd ?? defaultEnd)
  // Y-axis range inputs — kept as strings so the field can be legitimately
  // empty (= Auto) while typing, converted to numbers only on submit.
  const [yAxisMin, setYAxisMin] = useState(editing?.yAxisMin != null ? String(editing.yAxisMin) : '')
  const [yAxisMax, setYAxisMax] = useState(editing?.yAxisMax != null ? String(editing.yAxisMax) : '')
  const [seriesList, setSeriesList] = useState<SeriesForm[]>(
    editing ? editing.series.map(s => seriesFromConfig(s, companies)) : [newSeries(activeCompanies[0]?.id ?? '')]
  )
  const [error, setError] = useState('')

  // ─── SeriesForm → MetricRef conversion ───────────────────────────────────────
  // Returns null if the form is incomplete (validation happens in handleSubmit).
  function seriesFormToRef(s: SeriesForm): MetricRef | null {
    if (s.mode === 'raw') {
      if (!s.companyId || !s.metricName) return null
      return { type: 'raw', companyId: s.companyId, metricName: s.metricName }
    }
    if (s.mode === 'combined') {
      if (!s.combinedCompanyIds.length || !s.combinedMetricName) return null
      return { type: 'combined', metricName: s.combinedMetricName, companyIds: s.combinedCompanyIds }
    }
    if (s.mode === 'derived') {
      if (!s.derivedMetricId) return null
      return { type: 'derived', derivedMetricId: s.derivedMetricId }
    }
    return null
  }

  // ─── Submit ───────────────────────────────────────────────────────────────────
  function handleSubmit() {
    if (!periodStart || !periodEnd) { setError('Selecciona el período'); return }
    if (periodStart > periodEnd) { setError('La fecha inicio debe ser anterior al fin'); return }
    if (!seriesList.length) { setError('Agrega al menos una serie'); return }

    const yMin = yAxisMin === '' ? null : Number(yAxisMin)
    const yMax = yAxisMax === '' ? null : Number(yAxisMax)
    if (yMin != null && yMax != null && yMin >= yMax) {
      setError('El mínimo del eje Y debe ser menor que el máximo')
      return
    }

    const series: PlotSeries[] = []
    for (const s of seriesList) {
      const ref = seriesFormToRef(s)
      if (!ref) { setError(`Serie "${s.label || '(sin nombre)'}" incompleta`); return }
      series.push({ id: `ser_${Date.now()}_${Math.random().toString(36).slice(2)}`, label: s.label || autoLabel(s), ref })
    }

    if (editing) {
      updatePlot(editing.id, { title: title || autoTitle(seriesList), chartType, periodStart, periodEnd, series, yAxisMin: yMin, yAxisMax: yMax })
    } else {
      addPlot({ title: title || autoTitle(seriesList), chartType, periodStart, periodEnd, series, yAxisMin: yMin, yAxisMax: yMax })
    }
    onClose()
  }

  // ─── Auto-label helpers ───────────────────────────────────────────────────────
  // Generate a label for a series or a title for the whole plot when the user leaves them blank.
  function autoLabel(s: SeriesForm): string {
    if (s.mode === 'raw') {
      const co = companies.find(c => c.id === s.companyId)
      return co ? `${s.metricName} — ${co.name}` : s.metricName
    }
    if (s.mode === 'combined') return `${s.combinedMetricName} (combinado)`
    if (s.mode === 'derived') return derivedMetrics.find(d => d.id === s.derivedMetricId)?.name ?? 'Métrica derivada'
    return 'Serie'
  }

  function autoTitle(list: SeriesForm[]): string {
    if (list.length === 1) return autoLabel(list[0])
    return 'Gráfico'
  }

  // ─── Series list mutations ────────────────────────────────────────────────────
  function updateSeries(tempId: string, patch: Partial<SeriesForm>) {
    setSeriesList(prev => prev.map(s => s.tempId === tempId ? { ...s, ...patch } : s))
  }

  function toggleCombinedCompany(seriesTempId: string, companyId: string) {
    setSeriesList(prev => prev.map(s => {
      if (s.tempId !== seriesTempId) return s
      const ids = s.combinedCompanyIds.includes(companyId)
        ? s.combinedCompanyIds.filter(id => id !== companyId)
        : [...s.combinedCompanyIds, companyId]
      return { ...s, combinedCompanyIds: ids }
    }))
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Editar gráfico' : 'Nuevo gráfico'}
      width="max-w-2xl"
    >
      <div className="space-y-5">
        {/* Title & chart type */}
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Título (opcional)</label>
            <input
              type="text"
              value={title}
              onChange={e => setTitle(e.target.value)}
              placeholder="Auto-generado"
              className="w-full border border-gray-300 rounded px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Tipo de gráfico</label>
            <div className="flex gap-2">
              {(['line', 'bar', 'pie', 'stat'] as ChartType[]).map(t => (
                <button
                  key={t}
                  onClick={() => setChartType(t)}
                  className={`flex-1 py-1.5 text-sm rounded border transition-colors ${
                    chartType === t
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'border-gray-300 text-gray-600 hover:border-gray-400'
                  }`}
                >
                  {t === 'line' ? 'Línea' : t === 'bar' ? 'Barras' : t === 'pie' ? 'Torta' : 'Total'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Date range selection */}
        <div>
          <label className="block text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Período</label>
          <div className="flex gap-2 items-center">
            <MonthPicker
              value={periodStart}
              onChange={setPeriodStart}
              availableDates={dates}
              className="flex-1 text-sm"
            />
            <span className="text-gray-400 text-sm">→</span>
            <MonthPicker
              value={periodEnd}
              onChange={setPeriodEnd}
              availableDates={dates}
              className="flex-1 text-sm"
            />
          </div>
        </div>

        {/* Y-axis range — Auto (default) or a manual min/max */}
        {chartType !== 'pie' && chartType !== 'stat' && (
          <div>
            <label className="block text-xs font-medium text-gray-500 uppercase tracking-wide mb-1">Rango del eje Y</label>
            <div className="flex gap-2 items-center">
              <input
                type="number"
                value={yAxisMin}
                onChange={e => setYAxisMin(e.target.value)}
                placeholder="Auto"
                className="flex-1 border border-gray-300 rounded px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              <span className="text-gray-400 text-sm">→</span>
              <input
                type="number"
                value={yAxisMax}
                onChange={e => setYAxisMax(e.target.value)}
                placeholder="Auto"
                className="flex-1 border border-gray-300 rounded px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
              {(yAxisMin !== '' || yAxisMax !== '') && (
                <button
                  type="button"
                  onClick={() => { setYAxisMin(''); setYAxisMax('') }}
                  className="text-xs text-gray-400 hover:text-gray-600 shrink-0"
                >
                  Restablecer
                </button>
              )}
            </div>
          </div>
        )}

        {/* Series list — each series is its own collapsible card */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <label className="text-xs font-medium text-gray-500 uppercase tracking-wide">Series de datos</label>
            <button
              onClick={() => {
                // Cycle through active companies so each new series defaults to a different one.
                const nextIdx = activeCompanies.length ? seriesList.length % activeCompanies.length : 0
                setSeriesList(prev => [...prev, newSeries(activeCompanies[nextIdx]?.id ?? '')])
              }}
              className="text-xs text-blue-600 hover:text-blue-800 font-medium"
            >
              + Agregar serie
            </button>
          </div>

          <div className="space-y-4">
            {seriesList.map((s, idx) => (
              <div key={s.tempId} className="border border-gray-200 rounded-lg p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-gray-500">
                    Serie {idx + 1}
                    {s.mode === 'raw' && (() => {
                      const co = companies.find(c => c.id === (s.companyId || companies[0]?.id))
                      return co ? (
                        <>
                          <span className="ml-1 text-blue-500">· {co.name}</span>
                          {s.metricName && <span className="ml-1 text-gray-400">· {s.metricName}</span>}
                        </>
                      ) : null
                    })()}
                  </span>
                  {seriesList.length > 1 && (
                    <button
                      onClick={() => setSeriesList(prev => prev.filter(x => x.tempId !== s.tempId))}
                      className="text-xs text-red-500 hover:text-red-700"
                    >
                      Eliminar
                    </button>
                  )}
                </div>

                {/* Mode selector: raw (one company), combined (sum across companies), derived (formula) */}
                <div className="flex gap-2">
                  {(['raw', 'combined', 'derived'] as const).map(mode => (
                    <button
                      key={mode}
                      onClick={() => updateSeries(s.tempId, { mode })}
                      className={`flex-1 py-1 text-xs rounded border transition-colors ${
                        s.mode === mode
                          ? 'bg-gray-800 text-white border-gray-800'
                          : 'border-gray-300 text-gray-600 hover:border-gray-400'
                      }`}
                    >
                      {mode === 'raw' ? 'Una empresa' : mode === 'combined' ? 'Suma empresas' : 'Métrica derivada'}
                    </button>
                  ))}
                </div>

                {/* Raw mode: pick a single company + metric. Only offers active
                    (connected/error, not disconnected) companies as choices, and
                    falls back to the first one whenever s.companyId is empty OR
                    stale (e.g. it pointed at a company that's since been
                    disconnected/reconnected and so no longer exists) — and,
                    critically, writes that resolved id back into form state on
                    the next change, not just display. */}
                {s.mode === 'raw' && activeCompanies.length > 0 && (() => {
                  const resolvedCompanyId = activeCompanies.some(c => c.id === s.companyId) ? s.companyId : activeCompanies[0].id
                  return (
                    <MetricSelector
                      companies={activeCompanies}
                      selectedCompanyId={resolvedCompanyId}
                      selectedMetricName={s.metricName}
                      onCompanyChange={id => updateSeries(s.tempId, { companyId: id, metricName: '', label: '' })}
                      onMetricChange={name => {
                        // Always regenerate the label from the current company+metric so the legend
                        // never drifts from the underlying ref. If the user wants a custom label,
                        // they can type it in the label input afterwards (that edit happens last).
                        const co = activeCompanies.find(c => c.id === resolvedCompanyId)
                        updateSeries(s.tempId, {
                          companyId: resolvedCompanyId,
                          metricName: name,
                          label: name && co ? `${name} — ${co.name}` : '',
                        })
                      }}
                    />
                  )
                })()}

                {/* Combined mode: checkboxes to select which companies to sum, then pick the metric */}
                {s.mode === 'combined' && (
                  <div className="space-y-2">
                    <label className="block text-xs text-gray-500">Empresas a sumar:</label>
                    <div className="flex flex-wrap gap-2">
                      {activeCompanies.map(c => (
                        <label key={c.id} className="flex items-center gap-1 text-sm cursor-pointer">
                          <input
                            type="checkbox"
                            checked={s.combinedCompanyIds.includes(c.id)}
                            onChange={() => toggleCombinedCompany(s.tempId, c.id)}
                            className="rounded"
                          />
                          {c.name}
                        </label>
                      ))}
                    </div>
                    {s.combinedCompanyIds.length > 0 && (
                      <MetricSelector
                        companies={companies.filter(c => s.combinedCompanyIds.includes(c.id))}
                        selectedCompanyId={s.combinedCompanyIds[0]}
                        selectedMetricName={s.combinedMetricName}
                        onCompanyChange={() => {}}
                        onMetricChange={name => updateSeries(s.tempId, {
                          combinedMetricName: name,
                          label: s.label || `${name} (combinado)`,
                        })}
                        label="Métrica a sumar"
                      />
                    )}
                  </div>
                )}

                {/* Derived mode: select from the list of saved derived metrics */}
                {s.mode === 'derived' && (
                  <div>
                    {derivedMetrics.length === 0 ? (
                      <p className="text-xs text-gray-400">No hay métricas derivadas. Créalas en el panel lateral.</p>
                    ) : (
                      <select
                        value={s.derivedMetricId}
                        onChange={e => {
                          const dm = derivedMetrics.find(d => d.id === e.target.value)
                          updateSeries(s.tempId, { derivedMetricId: e.target.value, label: s.label || dm?.name || '' })
                        }}
                        className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                      >
                        <option value="">— Seleccionar —</option>
                        {derivedMetrics.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                      </select>
                    )}
                  </div>
                )}

                {/* Chart legend label — auto-generated if left blank */}
                <div>
                  <label className="block text-xs text-gray-500 mb-1">Etiqueta en el gráfico</label>
                  <input
                    type="text"
                    value={s.label}
                    onChange={e => updateSeries(s.tempId, { label: e.target.value })}
                    placeholder="Auto-generada"
                    className="w-full border border-gray-300 rounded px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {error && <p className="text-red-500 text-sm">{error}</p>}

        <div className="flex gap-2 justify-end pt-2 border-t border-gray-100">
          <button onClick={onClose} className="px-4 py-2 text-sm text-gray-600 hover:text-gray-800">
            Cancelar
          </button>
          <button
            onClick={handleSubmit}
            className="px-5 py-2 text-sm bg-blue-600 text-white rounded hover:bg-blue-700 font-medium"
          >
            {editing ? 'Guardar cambios' : 'Crear gráfico'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

// ─── Edit-mode helper ───────────────────────────────────────────────────────────
// Convert saved PlotSeries back to SeriesForm for editing
function seriesFromConfig(s: import('../../types').PlotSeries, _companies: import('../../types').Company[]): SeriesForm {
  const base: SeriesForm = {
    tempId: s.id,
    label: s.label,
    mode: 'raw',
    companyId: '',
    metricName: '',
    combinedCompanyIds: [],
    combinedMetricName: '',
    combinedCompanyMetricName: '',
    derivedMetricId: '',
  }
  if (s.ref.type === 'raw') return { ...base, mode: 'raw', companyId: s.ref.companyId, metricName: s.ref.metricName }
  if (s.ref.type === 'combined') return { ...base, mode: 'combined', combinedCompanyIds: s.ref.companyIds, combinedMetricName: s.ref.metricName }
  if (s.ref.type === 'derived') return { ...base, mode: 'derived', derivedMetricId: s.ref.derivedMetricId }
  return base
}
