import { useEffect, useState } from 'react'
import { api } from '../api'
import type { EffortInfo, ModelInfo, PresetInfo, ProjectInfo, ProviderInfo } from '../types'

interface Props {
  pid: string | null
  project: ProjectInfo | null
  pluginReachable: boolean
  defaultOpen?: boolean
  onChanged: () => Promise<void>
  onError: (message: string) => void
}

export default function ModelSettingsPanel({
  pid,
  project,
  pluginReachable,
  defaultOpen = false,
  onChanged,
  onError,
}: Props) {
  const [open, setOpen] = useState(defaultOpen)
  const [providers, setProviders] = useState<ProviderInfo[]>([])
  const [models, setModels] = useState<ModelInfo[]>([])
  const [efforts, setEfforts] = useState<EffortInfo[]>([])
  const [presets, setPresets] = useState<PresetInfo[]>([])
  const [provider, setProvider] = useState('')
  const [model, setModel] = useState('')
  const [effort, setEffort] = useState('')
  const [preset, setPreset] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    if (!pluginReachable) return
    setLoading(true)
    void (async () => {
      try {
        const [settings, presetData] = await Promise.all([
          api.modelSettings(),
          api.listPresets(),
        ])
        setProviders(settings.providers)
        setModels(settings.models)
        setEfforts(settings.efforts)
        setProvider(settings.current.provider)
        setModel(settings.current.model)
        setEffort(settings.current.reasoningEffort ?? '')
        setPresets(presetData.presets)
      } catch (err) {
        onError(err instanceof Error ? err.message : String(err))
      } finally {
        setLoading(false)
      }
    })()
  }, [pluginReachable, onError])

  useEffect(() => {
    setPreset(project?.aiPreset ?? '')
  }, [project?.aiPreset])

  const changeProvider = async (next: string) => {
    setProvider(next)
    setEffort('')
    try {
      const data = await api.listModels(next)
      setModels(data.models)
      const first = data.models[0]?.id ?? ''
      setModel(first)
      if (first) {
        const effortData = await api.listEfforts(next, first)
        setEfforts(effortData.efforts)
      } else {
        setEfforts([])
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err))
    }
  }

  const changeModel = async (next: string) => {
    setModel(next)
    setEffort('')
    try {
      const data = await api.listEfforts(provider, next)
      setEfforts(data.efforts)
    } catch {
      setEfforts([])
    }
  }

  const saveModel = async () => {
    setSaving(true)
    setSaved(false)
    try {
      await api.saveModelSettings({
        provider,
        model,
        reasoningEffort: effort,
      })
      setSaved(true)
      window.setTimeout(() => setSaved(false), 2000)
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  const savePreset = async (next: string) => {
    if (!pid) return
    setPreset(next)
    try {
      await api.saveProjectSettings(pid, next || null)
      await onChanged()
    } catch (err) {
      onError(err instanceof Error ? err.message : String(err))
    }
  }

  if (!pluginReachable) {
    return (
      <div className="model-settings">
        <details>
          <summary>模型与编排设置</summary>
          <p className="model-offline">dsh 插件未连接，无法读取模型设置。</p>
        </details>
      </div>
    )
  }

  return (
    <div className="model-settings">
      <details open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
        <summary>
          模型与编排设置
          {model && !open && <span className="model-summary-current">{model}</span>}
        </summary>
        {loading ? (
          <p className="model-offline">读取 dsh 设置中…</p>
        ) : (
          <div className="model-settings-body">
            <label>
              模型提供方
              <select value={provider} onChange={(e) => void changeProvider(e.target.value)}>
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}（{p.id}）</option>
                ))}
              </select>
            </label>
            <label>
              模型
              {models.length > 0 ? (
                <select value={model} onChange={(e) => void changeModel(e.target.value)}>
                  {models.map((m) => (
                    <option key={m.id} value={m.id}>{m.name}（{m.id}）</option>
                  ))}
                </select>
              ) : (
                <input
                  value={model}
                  placeholder="填写模型 id"
                  onChange={(e) => setModel(e.target.value)}
                />
              )}
            </label>
            <label>
              思考强度
              <select value={effort} onChange={(e) => setEffort(e.target.value)}>
                <option value="">跟随模型默认</option>
                {efforts.map((ef) => (
                  <option key={ef.id} value={ef.id}>{ef.name}</option>
                ))}
              </select>
            </label>
            <button className="secondary-btn" disabled={saving} onClick={() => void saveModel()}>
              {saving ? '保存中…' : saved ? '✓ 已保存到 dsh' : '保存模型设置'}
            </button>

            <label>
              编排模式（agent preset，仅本项目）
              <select value={preset} onChange={(e) => void savePreset(e.target.value)}>
                <option value="">dsh 默认</option>
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>{p.name}（{p.id}）</option>
                ))}
              </select>
            </label>
            {presets.find((p) => p.id === preset)?.description && (
              <p className="model-preset-desc">
                {presets.find((p) => p.id === preset)?.description}
              </p>
            )}
            <p className="model-foot-note">
              模型与思考强度写入 dsh 设置（全局生效）；编排模式保存在本项目，下次 AI 修订使用。
            </p>
          </div>
        )}
      </details>
    </div>
  )
}
