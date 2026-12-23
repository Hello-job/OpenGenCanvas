import { useQuery, useQueryClient } from '@tanstack/react-query'
import { listImageTemplatesAdmin, getImageTemplateAdmin } from '../services/image-template-admin'

export function useImageTemplateAdmin(search: string, status: string, page: number) {
  const client = useQueryClient()
  const query = useQuery({
    queryKey: ['image-template-admin', search, status, page],
    queryFn: ({ signal }) => listImageTemplatesAdmin(search, status, page, signal),
    retry: false,
  })
  return {
    query,
    changed: () => {
      void client.invalidateQueries({ queryKey: ['image-template-admin'] })
      void client.invalidateQueries({ queryKey: ['image-templates'] })
    },
  }
}

export function useImageTemplateDetail(id: string) {
  return useQuery({
    queryKey: ['image-template-detail', id],
    queryFn: ({ signal }) => getImageTemplateAdmin(id, signal),
    enabled: id !== 'new',
    retry: false,
    staleTime: 0,
  })
}
