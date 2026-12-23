import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { getModelAdminData } from '../services/model-admin'

export function useModelAdmin() {
  const client = useQueryClient(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const submitting = useRef(false)
  const query = useQuery({
    queryKey: ['model-admin'],
    retry: false,
    staleTime: 0,
    queryFn: getModelAdminData,
  })
  async function mutate<T>(
    work: () => Promise<T>,
    options?: { editorHandlesError: boolean },
  ): Promise<T> {
    if (submitting.current) throw new Error('正在保存')
    submitting.current = true
    setBusy(true)
    setError('')
    try {
      const result = await work()
      await Promise.all([
        client.invalidateQueries({ queryKey: ['model-admin'] }),
        client.invalidateQueries({ queryKey: ['published-models'] }),
        client.invalidateQueries({ queryKey: ['admin-credit-prices'] }),
        client.invalidateQueries({ queryKey: ['admin-gateway-catalog'] }),
        client.invalidateQueries({ queryKey: ['model-usage'] }),
      ])
      return result
    } catch (e) {
      if (!options?.editorHandlesError) setError(e instanceof Error ? e.message : '保存失败')
      throw e
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }
  return {
    query,
    mutate,
    busy,
    error,
    writable: !!query.data && !query.isError && !query.isFetching && !busy && query.data.configured,
  }
}
